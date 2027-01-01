import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { expect, test, type Download, type Page, type TestInfo } from '@playwright/test'
import JSZip from 'jszip'
import { SaxesParser } from 'saxes'
import {
  bound, chooseWorkbook, files, previewButton, previewCases, ruleChoice, samplePath, setIntegerRule, toolUrl, xlsxType,
} from './excel-import-helpers.ts'

const zipName = 'testkit-import.zip'
const exportDependencies = /\/[^?#]*(?:excelImportExport|exceljs|jszip|excelWorksheetXml)[^?#]*(?:[?#].*)?$/i
const excelJsModule = /\/[^?#]*exceljs[^?#]*(?:[?#].*)?$/i
const sampleChoice = (page: Page) => page.getByRole('button', { name: '使用示例', exact: true })
const downloadButton = (page: Page) => page.getByRole('button', { name: '下载测试包 ZIP', exact: true })
const resultStatus = (page: Page) => page.getByRole('region', { name: '用例预览', exact: true }).getByRole('status')
const sampleInput = (page: Page, address: string) => page.getByRole('textbox', { name: address + ' 样例值', exact: true })

type ExpectedScenario = {
  key: string
  headers: string[]
  base: (string | number | null)[]
  rules: Record<string, '文本必填' | [number, number, boolean]>
  cases: { id: string }[]
}
const expectations: ExpectedScenario[] = JSON.parse(
  await readFile(new URL('../examples/excel-import/export/manual-expected.json', import.meta.url), 'utf8'),
)

const sourceFiles: Partial<Record<string, string>> = {
  department: files.department,
  zero: 'rule-preview/TwoZeros.xlsx',
  optional: 'rule-preview/MissingAge.xlsx',
  combined: 'rule-preview/Combined0.xlsx',
  mixed: 'rule-preview/Mixed.xlsx',
}

async function oneColumnSource() {
  // Independently package a tiny source worksheet without using the export path.
  const zip = new JSZip()
  const base = 'http://schemas.openxmlformats.org/'
  const documentRelationships = base + 'officeDocument/2006/relationships'
  const packageRelationships = base + 'package/2006/relationships'
  const spreadsheet = base + 'spreadsheetml/2006/main'
  zip.file('[Content_Types].xml', '<Types xmlns="' + base + 'package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
    + '</Types>')
  zip.file('_rels/.rels', '<Relationships xmlns="' + packageRelationships + '">'
    + '<Relationship Id="rId1" Type="' + documentRelationships + '/officeDocument" Target="xl/workbook.xml"/></Relationships>')
  zip.file('xl/workbook.xml', '<workbook xmlns="' + spreadsheet + '" xmlns:r="' + documentRelationships + '">'
    + '<sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>')
  zip.file('xl/_rels/workbook.xml.rels', '<Relationships xmlns="' + packageRelationships + '">'
    + '<Relationship Id="rId1" Type="' + documentRelationships + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
  zip.file('xl/worksheets/sheet1.xml', '<worksheet xmlns="' + spreadsheet + '"><sheetData>'
    + '<row r="1"><c r="A1" t="inlineStr"><is><t>编号</t></is></c></row>'
    + '<row r="2"><c r="A2" t="inlineStr"><is><t>00123</t></is></c></row>'
    + '</sheetData></worksheet>')
  return zip.generateAsync({ type: 'nodebuffer' })
}

async function startExample(page: Page) {
  await page.goto(toolUrl)
  await expect(downloadButton(page)).toBeHidden()
  await sampleChoice(page).click()
  await expect(downloadButton(page)).toBeHidden()
}

async function configureScenario(page: Page, scenario: ExpectedScenario, basicFile = false) {
  const file = basicFile ? files.basic : sourceFiles[scenario.key]
  if (file || scenario.key === 'one') {
    await page.goto(toolUrl)
    const source = file ? samplePath(file) : { name: 'one-column.xlsx', mimeType: xlsxType, buffer: await oneColumnSource() }
    await chooseWorkbook(page, source)
    const rules = Object.entries(scenario.rules)
    if (scenario.key === 'zero') rules.reverse()
    for (const [address, rule] of rules) {
      if (rule === '文本必填') await ruleChoice(page, address).selectOption({ label: '文本必填' })
      else await setIntegerRule(page, address, String(rule[0]), String(rule[1]), rule[2])
    }
  } else {
    await startExample(page)
    if (scenario.key === 'lower' || scenario.key === 'single') await sampleInput(page, 'B2').fill('18')
    if (scenario.key === 'single') await bound(page, 'B2', '上限').fill('18')
    if (scenario.key === 'formulaText') await sampleInput(page, 'A2').fill('=1+1')
  }
  await previewButton(page).press('Enter')
  await expect(previewCases(page).locator(':scope > li[data-case-id]')).toHaveCount(scenario.cases.length)
}

async function saveAndCheckPackage(download: Download, ids: string[], testInfo: TestInfo, label: string) {
  expect(download.suggestedFilename()).toBe(zipName)
  const path = testInfo.outputPath(label, zipName)
  await mkdir(dirname(path), { recursive: true })
  await download.saveAs(path)
  const data = await readFile(path)
  const zip = await JSZip.loadAsync(data, { checkCRC32: true })
  expect(Object.values(zip.files).filter(file => !file.dir).map(file => file.name).sort()).toEqual([
    'checklist.xlsx', ...ids.map(id => 'cases/' + id + '.xlsx'),
  ].sort())
  for (const name of ['checklist.xlsx', 'cases/' + ids[0] + '.xlsx']) {
    const book = zip.file(name)
    expect(book).not.toBeNull()
    const workbook = await JSZip.loadAsync(await book!.async('nodebuffer'), { checkCRC32: true })
    expect(workbook.file('xl/workbook.xml')).not.toBeNull()
    expect(workbook.file('xl/worksheets/sheet1.xml')).not.toBeNull()
  }
  return data.byteLength
}

function ids(count: number) {
  return Array.from({ length: count }, (_, index) => 'X' + String(index + 1).padStart(2, '0'))
}

async function packageWorkbook(archive: JSZip, path: string) {
  const workbook = archive.file(path)
  if (!workbook) throw new Error('Missing workbook: ' + path)
  return JSZip.loadAsync(await workbook.async('nodebuffer'), { checkCRC32: true })
}

async function xmlAt(workbook: JSZip, path: string) {
  const part = workbook.file(path)
  if (!part) throw new Error('Missing workbook XML: ' + path)
  return part.async('string')
}

async function decodeSharedStringCell(workbook: JSZip, address: string) {
  let selected = false
  let inValue = false
  let cellType: string | undefined
  let value = ''
  const cells = new SaxesParser()
  cells.on('opentag', tag => {
    if (tag.name === 'c') {
      selected = tag.attributes.r === address
      if (selected) cellType = tag.attributes.t
    }
    if (selected && tag.name === 'v') inValue = true
  })
  cells.on('text', text => { if (inValue) value += text })
  cells.on('closetag', tag => { if (tag.name === 'v') inValue = false })
  cells.write(await xmlAt(workbook, 'xl/worksheets/sheet1.xml')).close()
  // The exporter omits genuinely empty cells altogether.
  if (cellType === undefined && value === '') return null
  expect(cellType).toBe('s')
  expect(value).toMatch(/^\d+$/)

  const strings = new SaxesParser()
  let current = -1
  let inText = false
  let raw = ''
  strings.on('opentag', tag => {
    if (tag.name === 'si') current += 1
    if (tag.name === 't') inText = true
  })
  strings.on('closetag', tag => { if (tag.name === 't') inText = false })
  strings.on('text', text => { if (current === Number(value) && inText) raw += text })
  strings.write(await xmlAt(workbook, 'xl/sharedStrings.xml')).close()
  expect(current).toBeGreaterThanOrEqual(Number(value))
  // Independent XLSX read-back applies the ST_Xstring decoding once.
  return raw.replace(/_x([0-9a-fA-F]{4})_/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
}

for (const [name, lineEnding] of [['crlf', '\r\n'], ['lf', '\n']] as const) {
  test('D01 preserves the literal Excel-like prefix when exporting ' + name, async ({ page }, testInfo) => {
    const expected = 'REF_x0041' + lineEnding + 'Next'
    await page.goto(toolUrl)
    await chooseWorkbook(page, samplePath('export/line-endings/' + name + '.xlsx'))
    await expect.poll(() => page.locator('.excel-sample-cell .excel-cell-value').nth(1).textContent()).toBe(expected)
    await ruleChoice(page, 'A2').selectOption({ label: '文本必填' })
    await previewButton(page).press('Enter')
    await expect(downloadButton(page)).toHaveAccessibleDescription('2 份测试文件 + 1 份执行清单')
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).press('Enter')])
    await saveAndCheckPackage(download, ['X01', 'X02'], testInfo, name)
    const archive = await JSZip.loadAsync(await readFile(testInfo.outputPath(name, zipName)), { checkCRC32: true })
    const rows = []
    for (const id of ['X01', 'X02']) {
      const book = await packageWorkbook(archive, 'cases/' + id + '.xlsx')
      rows.push([await decodeSharedStringCell(book, 'A2'), await decodeSharedStringCell(book, 'B2')])
    }
    expect(rows).toEqual([['00123', expected], [null, expected]])
  })
}

type HeldKey = { type: string; key: string; repeat: boolean; isTrusted: boolean; prevented: boolean; ms: number }
type HoldObservations = { keys: HeldKey[]; links: { name: string; ms: number }[] }
type HoldWindow = Window & { excelKeyHold?: HoldObservations }

test('D02 holding Enter downloads once, and later intentional Enter and Space download separately', async ({ page }, testInfo) => {
  await startExample(page)
  await previewButton(page).click()
  const button = downloadButton(page)
  await button.focus()
  const captures: Promise<number>[] = []
  page.on('download', download => {
    captures.push(saveAndCheckPackage(download, ids(10), testInfo, 'press-' + (captures.length + 1)))
  })
  await button.evaluate(control => {
    const events: HoldObservations = { keys: [], links: [] }
    const start = performance.now()
    const elapsed = () => Math.round(performance.now() - start)
    const holdWindow = window as HoldWindow
    holdWindow.excelKeyHold = events
    const record = (event: KeyboardEvent) => {
      if (event.target !== control) return
      events.keys.push({
        type: event.type, key: event.key, repeat: event.repeat, isTrusted: event.isTrusted,
        prevented: event.defaultPrevented, ms: elapsed(),
      })
    }
    document.addEventListener('keydown', record)
    document.addEventListener('keyup', record)
    document.addEventListener('click', event => {
      if (event.target instanceof HTMLAnchorElement && event.target.download) {
        events.links.push({ name: event.target.download, ms: elapsed() })
      }
    }, true)
  })
  const observations = async () => page.evaluate(() => {
    const captured = (window as HoldWindow).excelKeyHold
    if (!captured) throw new Error('Keyboard hold observations not installed')
    return captured
  })

  // Reproduce the controller's exact pause and OS-repeat cadence around a single keyup.
  await page.keyboard.down('Enter')
  await page.waitForTimeout(530)
  for (let index = 0; index < 15; index += 1) {
    await page.keyboard.down('Enter')
    await page.waitForTimeout(50)
  }
  await page.keyboard.up('Enter')
  await page.waitForTimeout(620)
  const held = await observations()
  const heldSizes = await Promise.all(captures)
  await expect(button).toBeFocused()

  await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')])
  const afterEnter = await observations()
  const enterSizes = await Promise.all(captures)
  await page.waitForTimeout(620)
  await Promise.all([page.waitForEvent('download'), page.keyboard.press('Space')])
  const afterSpace = await observations()
  const spaceSizes = await Promise.all(captures)
  const eventEvidence = testInfo.outputPath('keyboard-hold-observations.json')
  await writeFile(eventEvidence, JSON.stringify({ held, heldSizes, afterEnter, enterSizes, afterSpace, spaceSizes }, null, 2))
  await testInfo.attach('keyboard-hold-observations.json', { contentType: 'application/json', path: eventEvidence })

  const expectedDowns = [{ type: 'keydown', repeat: false },
    ...Array.from({ length: 15 }, () => ({ type: 'keydown', repeat: true })),
    { type: 'keyup', repeat: false }]
  expect(held.keys.map(({ type, repeat }) => ({ type, repeat }))).toEqual(expectedDowns)
  expect(held.keys.every(key => key.isTrusted && key.key === 'Enter')).toBe(true)
  expect(heldSizes).toHaveLength(1)
  expect(held.links).toHaveLength(1)
  expect(held.keys.filter(key => key.repeat).every(key => key.prevented)).toBe(true)
  expect(held.keys[0].prevented).toBe(false)
  expect(enterSizes).toHaveLength(2)
  expect(afterEnter.links).toHaveLength(2)
  expect(spaceSizes).toHaveLength(3)
  expect(afterSpace.links).toHaveLength(3)
})

type DownloadTracking = { created: string[]; revoked: string[]; anchors: string[]; generatorFailures: number }
type DownloadWindow = Window & { excelDownloadTracking?: DownloadTracking }

async function trackDownloadResources(page: Page, failOnce: 'none' | 'anchor' | 'generator' = 'none') {
  await page.addInitScript(failure => {
    const tracking: DownloadTracking = { created: [], revoked: [], anchors: [], generatorFailures: 0 }
    const trackedWindow = window as DownloadWindow
    trackedWindow.excelDownloadTracking = tracking
    const create = URL.createObjectURL
    const revoke = URL.revokeObjectURL
    URL.createObjectURL = blob => {
      const url = create.call(URL, blob)
      tracking.created.push(url)
      return url
    }
    URL.revokeObjectURL = url => {
      tracking.revoked.push(url)
      revoke.call(URL, url)
    }
    const click = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () {
      if (this.download === 'testkit-import.zip') {
        tracking.anchors.push(this.href)
        if (failure === 'anchor' && tracking.anchors.length === 1) throw new Error('Injected download initiation error')
      }
      click.call(this)
    }
    if (failure === 'generator') {
      const throwIfAborted = AbortSignal.prototype.throwIfAborted
      AbortSignal.prototype.throwIfAborted = function () {
        if (!tracking.generatorFailures && !this.aborted && new Error().stack?.includes('excelImportExport')) {
          tracking.generatorFailures += 1
          throw new Error('Injected workbook generation error')
        }
        return throwIfAborted.call(this)
      }
    }
  }, failOnce)
}

function resources(page: Page) {
  return page.evaluate(() => {
    const tracking = (window as DownloadWindow).excelDownloadTracking
    if (!tracking) throw new Error('Excel download resource tracking was not installed')
    return tracking
  })
}

async function holdExcelJs(page: Page) {
  let release = () => {}
  const pending = new Promise<void>(resolve => { release = resolve })
  const requested = page.waitForRequest(excelJsModule)
  await page.route(excelJsModule, async route => {
    await pending
    await route.continue()
  })
  return { release, requested }
}

for (const scenario of expectations) {
  test('downloads the expected workbook package for ' + scenario.key, async ({ page }, testInfo) => {
    await configureScenario(page, scenario)
    const count = scenario.cases.length
    await expect(downloadButton(page)).toHaveAccessibleDescription(count + ' 份测试文件 + 1 份执行清单')
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).press('Enter')])
    const bytes = await saveAndCheckPackage(download, scenario.cases.map(item => item.id), testInfo, scenario.key)
    await expect(resultStatus(page)).toContainText('已发起下载 testkit-import.zip')
    await expect(resultStatus(page)).toContainText(new Intl.NumberFormat('zh-CN').format(bytes))
  })
}

test('downloads the same accepted baseline matrix using 01 as a file source', async ({ page }, testInfo) => {
  const scenario = expectations.find(group => group.key === 'default')!
  await configureScenario(page, scenario, true)
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()])
  await saveAndCheckPackage(download, scenario.cases.map(item => item.id), testInfo, 'default')
})

test('loads the writer only on download and keeps the reading correction module out of sample export', async ({ page }, testInfo) => {
  const requests: {url: string; method: string; data: string | null}[] = []
  const warnings: string[] = []
  page.on('request', request => requests.push({ url: request.url(), method: request.method(), data: request.postData() }))
  page.on('console', message => { if (message.type() !== 'debug') warnings.push(message.text()) })
  await trackDownloadResources(page)
  await page.goto('/')
  await page.getByRole('link', { name: /Excel 导入测试/ }).click()
  expect(requests.some(request => exportDependencies.test(request.url))).toBe(false)
  await sampleChoice(page).click()
  await sampleInput(page, 'A2').fill('tk-export-private-94307')
  await previewButton(page).press('Enter')
  await expect(previewCases(page).locator(':scope > li[data-case-id]')).toHaveCount(10)
  expect(requests.some(request => exportDependencies.test(request.url))).toBe(false)
  expect((await resources(page)).created).toHaveLength(0)

  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).click()])
  await saveAndCheckPackage(download, ids(10), testInfo, 'local-only')
  const origin = new URL(page.url()).origin
  expect(requests.every(request => new URL(request.url).origin === origin && request.method === 'GET' && !request.data)).toBe(true)
  expect(requests.some(request => /excelImportExport/.test(request.url))).toBe(true)
  expect(requests.some(request => /exceljs/i.test(request.url))).toBe(true)
  expect(requests.some(request => /excelWorksheetXml/.test(request.url))).toBe(false)
  expect(JSON.stringify({ requests, warnings, address: page.url() })).not.toContain('tk-export-private-94307')
  expect(await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length])).toEqual([0, 0, 0])
  const tracking = await resources(page)
  expect(tracking.created).toEqual(tracking.anchors)
  expect(tracking.created).toHaveLength(1)
  await expect.poll(async () => (await resources(page)).revoked).toEqual(tracking.created)
})

test('blocks rapid repeated clicks, keeps an active preview on cancel, and allows a later user download', async ({ page }, testInfo) => {
  await trackDownloadResources(page)
  const gate = await holdExcelJs(page)
  await startExample(page)
  await previewButton(page).click()
  const button = downloadButton(page)
  await button.focus()
  const download = page.waitForEvent('download')
  try {
    await button.evaluate((control: HTMLButtonElement) => {
      control.click()
      control.click()
    })
    await gate.requested
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await expect(button).toBeFocused()
    await expect(resultStatus(page)).toContainText('正在生成测试包')
    await chooseWorkbook(page, [])
    await expect(previewCases(page).locator(':scope > li[data-case-id]')).toHaveCount(10)
    await expect(resultStatus(page)).toContainText('正在生成测试包')
    expect((await resources(page)).anchors).toHaveLength(0)
  } finally {
    gate.release()
  }
  await saveAndCheckPackage(await download, ids(10), testInfo, 'first')
  expect((await resources(page)).anchors).toHaveLength(1)
  await expect.poll(async () => (await resources(page)).revoked.length).toBe(1)

  const [again] = await Promise.all([page.waitForEvent('download'), button.click()])
  await saveAndCheckPackage(again, ids(10), testInfo, 'again')
  expect((await resources(page)).anchors).toHaveLength(2)
})

for (const fault of ['generator', 'anchor'] as const) {
  test('retains the current preview and retries a failed ' + fault + ' immediately', async ({ page }, testInfo) => {
    await trackDownloadResources(page, fault)
    await startExample(page)
    await previewButton(page).click()
    await downloadButton(page).press('Enter')
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('重试')
    await expect(downloadButton(page)).toBeFocused()
    await expect(previewCases(page).locator(':scope > li[data-case-id]')).toHaveCount(10)
    const failed = await resources(page)
    expect(failed.created).toEqual(failed.revoked)
    if (fault === 'generator') {
      expect(failed.generatorFailures).toBe(1)
      expect(failed.anchors).toHaveLength(0)
    } else {
      expect(failed.anchors).toHaveLength(1)
    }
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).press('Enter')])
    await saveAndCheckPackage(download, ids(10), testInfo, fault + '-retry')
    await expect(alert).toBeHidden()
    await expect(resultStatus(page)).toContainText('已发起下载')
  })
}

test('invalidates a generating snapshot when editing and issues only the explicitly re-previewed result', async ({ page }, testInfo) => {
  await trackDownloadResources(page)
  const gate = await holdExcelJs(page)
  await startExample(page)
  await previewButton(page).click()
  try {
    await downloadButton(page).click()
    await gate.requested
    await expect(resultStatus(page)).toContainText('正在生成测试包')
    await sampleInput(page, 'B2').fill('18')
    await expect(downloadButton(page)).toBeHidden()
    await expect(previewCases(page)).toBeHidden()
    await expect(resultStatus(page)).toBeHidden()
    await previewButton(page).click()
    await expect(downloadButton(page)).toHaveAccessibleDescription('9 份测试文件 + 1 份执行清单')
    expect((await resources(page)).anchors).toHaveLength(0)
  } finally {
    gate.release()
  }
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton(page).press('Enter')])
  await saveAndCheckPackage(download, ids(9), testInfo, 'lower')
  expect((await resources(page)).anchors).toHaveLength(1)
  await bound(page, 'B2', '上限').fill('17')
  await previewButton(page).click()
  await expect(downloadButton(page)).toBeHidden()
  await expect(resultStatus(page)).toBeHidden()
})

for (const sourceChange of ['route', 'file'] as const) {
  test('suppresses a late download after changing ' + sourceChange, async ({ page }) => {
    await trackDownloadResources(page)
    const gate = await holdExcelJs(page)
    await startExample(page)
    await previewButton(page).click()
    const response = page.waitForResponse(excelJsModule)
    try {
      await downloadButton(page).click()
      await gate.requested
      if (sourceChange === 'route') {
        await page.getByRole('link', { name: '返回工具箱' }).click()
        await expect(page.getByRole('heading', { name: '软件测试工具箱' })).toBeVisible()
      } else {
        await chooseWorkbook(page, samplePath(files.duplicate))
        // File reading uses the same dynamically loaded ExcelJS dependency.
        await expect(page.getByText(/正在读取/)).toBeVisible()
      }
      await expect(downloadButton(page)).toBeHidden()
    } finally {
      gate.release()
    }
    await (await response).finished()
    if (sourceChange === 'file') await expect(page.getByRole('alert')).toContainText('表头重复')
    await expect(downloadButton(page)).toBeHidden()
    await expect(resultStatus(page)).toBeHidden()
    expect((await resources(page)).anchors).toHaveLength(0)
    expect((await resources(page)).created).toHaveLength(0)
  })
}
