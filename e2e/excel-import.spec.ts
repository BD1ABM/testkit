import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import {
  basicFields, chooseWorkbook, departmentFields, expectFields, files, pickerButton, previewButton, previewCases,
  previewTable, ruleChoice, samplePath, setIntegerRule, toolUrl, trackWorkbookReads, xlsxType, type TestWindow,
} from './excel-import-helpers.ts'

test('opens Excel import from the toolbox and previews the virtual sample with the keyboard', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: /Excel 导入测试/ }).press('Enter')
  await expect(page).toHaveURL(/#\/excel-import$/)
  await expect(page.getByRole('heading', { name: 'Excel 导入测试' })).toBeFocused()
  await expect(previewTable(page)).toBeHidden()

  await page.getByRole('button', { name: '使用示例', exact: true }).press('Enter')
  await expectFields(page, basicFields, 'example')
  await page.getByRole('button', { name: '清除文件', exact: true }).click()
  await expect(previewTable(page)).toBeHidden()
  await expect(page.getByRole('button', { name: '选择 XLSX 文件', exact: true })).toBeVisible()
})

test('selects all five supplied workbooks and recovers from an invalid replacement', async ({ page }) => {
  await page.goto(toolUrl)

  await chooseWorkbook(page, samplePath(files.basic), true)
  await expectFields(page, basicFields)
  await chooseWorkbook(page, samplePath(files.department))
  await expectFields(page, departmentFields)

  const error = page.getByRole('alert')
  await chooseWorkbook(page, samplePath(files.duplicate))
  await expect(error).toContainText('年龄')
  await expect(error).toContainText('B1')
  await expect(error).toContainText('C1')
  await expect(previewTable(page)).toBeHidden()

  await chooseWorkbook(page, samplePath(files.department), true)
  await expect(error).toBeHidden()
  await expectFields(page, departmentFields)

  await chooseWorkbook(page, samplePath(files.emptyHeader))
  await expect(error).toContainText('B1')
  await expect(error).toContainText(/表头|列名/)
  await expect(previewTable(page)).toBeHidden()

  await chooseWorkbook(page, samplePath(files.extraRow))
  await expect(error).toContainText(/第\s*3\s*行/)
  await expect(error).toContainText('A3')
  await expect(previewTable(page)).toBeHidden()
})

test('distinguishes a numeric zero from an empty cell in the preview', async ({ page }) => {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Data')
  sheet.addRow(['工号', '年龄', '部门'])
  sheet.addRow(['00123', 0])
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer())

  await page.goto(toolUrl)
  await chooseWorkbook(page, { name: 'zero-and-empty.xlsx', mimeType: xlsxType, buffer })
  const rows = previewTable(page).locator('tbody tr')
  await expectFields(page, [
    ['A2', '工号', '文本', '00123'],
    ['B2', '年龄', '数值', '0'],
    ['C2', '部门', '空单元格', '（空单元格）'],
  ])
  await expect(rows.nth(2)).toContainText('空单元格')
  await expect(rows.nth(2).getByText('0', { exact: true })).toHaveCount(0)
})

test('rejects a raw date after a valid preview and restores the same workbook on reselect', async ({ page }) => {
  await page.goto(toolUrl)
  await chooseWorkbook(page, samplePath(files.department), true)
  await expectFields(page, departmentFields)

  await chooseWorkbook(page, samplePath('read-fix/DateISOGeneral.xlsx'), true)
  const error = page.getByRole('alert')
  await expect(error).toHaveText(/Data.*A2.*日期.*普通文本/)
  await expect(previewTable(page)).toBeHidden()
  await expect(page.getByRole('heading', { name: '模板预览' })).toBeHidden()

  await chooseWorkbook(page, samplePath(files.department), true)
  await expect(error).toBeHidden()
  await expectFields(page, departmentFields)

  await chooseWorkbook(page, samplePath('read-fix/LiteralAmp.xlsx'))
  await expectFields(page, [['A2', '工号', '文本', 'ID&amp;01'], ['B2', '年龄', '数值', '30']])
})

for (const [name, address] of [['Fmt31.xlsx', 'A2'], ['ImplicitDate.xlsx', 'B2']]) {
  test(`withdraws a valid preview on ${name} and recovers when 02 is selected again`, async ({ page }) => {
    await page.goto(toolUrl)
    await chooseWorkbook(page, samplePath(files.department), true)
    await expectFields(page, departmentFields)

    await chooseWorkbook(page, samplePath(`read-gaps/${name}`), true)
    const error = page.getByRole('alert')
    await expect(error).toHaveText(new RegExp(`Data.*${address}.*日期.*普通文本`))
    await expect(previewTable(page)).toBeHidden()
    await expect(page.getByRole('heading', { name: '模板预览' })).toBeHidden()

    await chooseWorkbook(page, samplePath(files.department), true)
    await expect(error).toBeHidden()
    await expectFields(page, departmentFields)
  })
}

test('keeps preview when the picker is cancelled and rereads the same file when reselected', async ({ page }) => {
  await trackWorkbookReads(page)
  await page.goto(toolUrl)
  await chooseWorkbook(page, samplePath(files.department))
  await expectFields(page, departmentFields)
  const reads = () => page.evaluate(name => (window as unknown as TestWindow).workbookReads.reads[name], files.department)
  expect(await reads()).toBe(1)
  await ruleChoice(page, 'A2').selectOption({ label: '文本必填' })
  await setIntegerRule(page, 'C2', '18', '60', true)
  await previewButton(page).click()
  await expect(previewCases(page).getByRole('listitem')).toHaveCount(10)

  await chooseWorkbook(page, [])
  await expectFields(page, departmentFields)
  expect(await reads()).toBe(1)
  await expect(ruleChoice(page, 'A2')).toHaveValue('required-text')
  await expect(ruleChoice(page, 'C2')).toHaveValue('integer')
  await expect(page.getByRole('textbox', { name: 'C2 下限', exact: true })).toHaveValue('18')
  await expect(page.getByRole('textbox', { name: 'C2 上限', exact: true })).toHaveValue('60')
  await expect(page.getByRole('checkbox', { name: 'C2 必填', exact: true })).toBeChecked()
  await expect(previewCases(page).getByRole('listitem')).toHaveCount(10)

  await chooseWorkbook(page, samplePath(files.department))
  await expect.poll(reads).toBe(2)
  await expectFields(page, departmentFields)
  for (const address of ['A2', 'B2', 'C2']) await expect(ruleChoice(page, address)).toHaveValue('keep')
  await expect(page.getByRole('textbox', { name: 'C2 上限', exact: true })).toHaveCount(0)
  await expect(previewCases(page)).toBeHidden()
})

test('recovers from a damaged XLSX and rejects a file with the wrong extension', async ({ page }) => {
  await page.goto(toolUrl)
  await chooseWorkbook(page, samplePath(files.basic))
  await expectFields(page, basicFields)

  const error = page.getByRole('alert')
  await chooseWorkbook(page, { name: 'damaged.xlsx', mimeType: xlsxType, buffer: Buffer.from('This is not a workbook.') })
  await expect(error).toContainText(/另存为.*\.xlsx/)
  await expect(previewTable(page)).toBeHidden()
  await chooseWorkbook(page, { name: 'renamed.xls', mimeType: xlsxType, buffer: await readFile(samplePath(files.basic)) })
  await expect(error).toContainText(/\.xlsx/i)
  await expect(previewTable(page)).toBeHidden()

  await page.getByRole('button', { name: '使用示例', exact: true }).click()
  await expect(error).toBeHidden()
  await expectFields(page, basicFields, 'example')
})

test('retains the newest preview when an earlier valid workbook finishes reading later', async ({ page }) => {
  await trackWorkbookReads(page, files.basic)
  await page.goto(toolUrl)
  await page.getByRole('button', { name: '使用示例', exact: true }).click()
  await expectFields(page, basicFields, 'example')
  await chooseWorkbook(page, samplePath(files.basic))
  await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).workbookReads.pending)).toBe(true)
  await expect(page.getByText(/正在读取/)).toBeVisible()
  await expect(previewTable(page)).toBeHidden()

  await chooseWorkbook(page, samplePath(files.department))
  await expectFields(page, departmentFields)
  await setIntegerRule(page, 'C2', '18', '60', true)
  await previewButton(page).click()
  await expect(previewCases(page).getByRole('listitem')).toHaveCount(9)
  // Watch for any transient regression to the older two-column preview after releasing its read.
  const showedOlderPreview = await page.evaluate(async () => {
    const testWindow = window as unknown as TestWindow
    let stalePreview = false
    const observer = new MutationObserver(() => {
      if (document.querySelectorAll('table[aria-label="样例字段"] tbody tr').length === 2) stalePreview = true
    })
    observer.observe(document.body, { childList: true, subtree: true })
    testWindow.workbookReads.release()
    await new Promise(resolve => setTimeout(resolve, 400))
    observer.disconnect()
    return stalePreview
  })
  expect(showedOlderPreview).toBe(false)
  await expectFields(page, departmentFields)
  await expect(ruleChoice(page, 'C2')).toHaveValue('integer')
  await expect(previewCases(page).getByRole('listitem')).toHaveCount(9)
})

test('clears a pending file without allowing its late error to restore import state', async ({ page }) => {
  await trackWorkbookReads(page, files.department)
  await page.goto(toolUrl)
  await chooseWorkbook(page, samplePath(files.department))
  await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).workbookReads.pending)).toBe(true)
  await page.getByRole('button', { name: '清除文件', exact: true }).click()
  await page.evaluate(async () => {
    const testWindow = window as unknown as TestWindow
    testWindow.workbookReads.release(true)
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  await expect(page.getByRole('alert')).toBeHidden()
  await expect(page.getByText(/正在读取/)).toBeHidden()
  await expect(previewTable(page)).toBeHidden()
  await expect(page.getByRole('button', { name: '选择 XLSX 文件', exact: true })).toBeVisible()
})

test('drops a real workbook, lays out all fields on small screens and keeps data local', async ({ page }) => {
  const requests: { url: string; method: string; body: string }[] = []
  const errors: string[] = []
  page.on('request', request => requests.push({ url: request.url(), method: request.method(), body: request.postData() ?? '' }))
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(toolUrl)

  const bytes = Array.from(await readFile(samplePath(files.department)))
  const dataTransfer = await page.evaluateHandle(({ data, type }) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([new Uint8Array(data)], 'testkit-private-template.xlsx', { type }))
    return transfer
  }, { data: bytes, type: xlsxType })
  await page.getByRole('region', { name: '导入 Excel 模板', exact: true }).dispatchEvent('drop', { dataTransfer })
  await dataTransfer.dispose()
  await expectFields(page, departmentFields)

  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await expectFields(page, departmentFields)
    const mobileFields = previewTable(page).locator('tbody tr')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const fieldTops = await mobileFields.evaluateAll(rows => rows.map(row => row.getBoundingClientRect().top))
    expect(fieldTops).toEqual([...fieldTops].sort((first, second) => first - second))
    expect(new Set(fieldTops).size).toBe(departmentFields.length)
    await expect(ruleChoice(page, 'A2')).toBeInViewport()
  }

  await expect(page).toHaveURL(/\/#\/excel-import$/)
  const origin = new URL(page.url()).origin
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.every(request => new URL(request.url).origin === origin && request.method === 'GET' && !request.body)).toBe(true)
  for (const marker of ['testkit-private-template.xlsx', '研发']) {
    expect(requests.some(request => decodeURIComponent(request.url).includes(marker))).toBe(false)
  }
  expect(await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length])).toEqual([0, 0, 0])
  expect(errors).toEqual([])

  await page.reload()
  await expect(previewTable(page)).toBeHidden()
  await expect(pickerButton(page)).toHaveText('选择 XLSX 文件')
})
