import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { expect, test, type Download, type Page, type TestInfo } from '@playwright/test'
import JSZip from 'jszip'

const route = '/#/file-size'
const sizeInput = (page: Page) => page.getByRole('textbox', { name: '文件大小', exact: true })
const unitInput = (page: Page) => page.getByRole('combobox', { name: '单位', exact: true })
const txtButton = (page: Page) => page.getByRole('button', { name: '下载单个 TXT', exact: true })
const zipButton = (page: Page) => page.getByRole('button', { name: '下载 ZIP（3 个文件）', exact: true })
const zipModule = /\/[^?#]*jszip[^?#]*(?:\?|$)/i

async function saveDownload(download: Download, filename: string, testInfo: TestInfo) {
  expect(download.suggestedFilename()).toBe(filename)
  const path = testInfo.outputPath(filename)
  await download.saveAs(path)
  return readFile(path)
}

function expectAsciiA(buffer: Buffer, byteLength: number) {
  expect(buffer.length).toBe(byteLength)
  expect(buffer.equals(Buffer.alloc(byteLength, 0x41))).toBe(true)
}

async function verifyBoundaryDownload(download: Download, limit: number, testInfo: TestInfo) {
  const buffer = await saveDownload(download, `testkit-boundaries-${limit}B.zip`, testInfo)
  await verifyBoundaryArchive(buffer, limit)
}

async function verifyBoundaryArchive(buffer: Buffer, limit: number) {
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true })
  const expected = [
    { name: `below-${limit - 1}B.txt`, bytes: limit - 1 },
    { name: `limit-${limit}B.txt`, bytes: limit },
    { name: `above-${limit + 1}B.txt`, bytes: limit + 1 },
  ]
  expect(Object.keys(zip.files)).toEqual(expected.map(({ name }) => name))
  for (const { name, bytes } of expected) {
    const file = zip.files[name]
    expect(file.dir).toBe(false)
    expectAsciiA(await file.async('nodebuffer'), bytes)
  }
}

async function clickDownload(page: Page, button: ReturnType<typeof zipButton>) {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  return download
}

async function holdZipModule(page: Page) {
  let release = () => {}
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route(zipModule, async route => {
    await pending
    await route.continue()
  })
  return release
}

type HeldEnter = { type: string; repeat: boolean; trusted: boolean; prevented: boolean; focused: boolean; ms: number }
type EnterObservations = { keys: HeldEnter[]; links: { name: string; ms: number }[] }
type FileSizeTestWindow = Window & { fileSizeEnter?: EnterObservations }

for (const scenario of [
  { entry: 'TXT button', locate: txtButton, filename: 'limit-1B.txt' },
  { entry: 'ZIP button', locate: zipButton, filename: 'testkit-boundaries-1B.zip' },
  { entry: 'size input', locate: sizeInput, filename: 'limit-1B.txt' },
]) {
  test(`D03 holding Enter on the ${scenario.entry} downloads once and allows a later Enter`, async ({ page }, testInfo) => {
    await page.goto(route)
    await sizeInput(page).fill('1')
    await unitInput(page).selectOption('B')
    const control = scenario.locate(page)
    await control.focus()
    await expect(control).toBeFocused()

    await control.evaluate(element => {
      const observations: EnterObservations = { keys: [], links: [] }
      const testWindow: FileSizeTestWindow = window
      testWindow.fileSizeEnter = observations
      const start = performance.now()
      const elapsed = () => Math.round(performance.now() - start)
      const record = (event: KeyboardEvent) => {
        if (event.key !== 'Enter') return
        observations.keys.push({
          type: event.type,
          repeat: event.repeat,
          trusted: event.isTrusted,
          prevented: event.defaultPrevented,
          focused: event.target === element && document.activeElement === element,
          ms: elapsed(),
        })
      }
      document.addEventListener('keydown', record)
      document.addEventListener('keyup', record)
      document.addEventListener('click', event => {
        if (event.target instanceof HTMLAnchorElement && event.target.download) {
          observations.links.push({ name: event.target.download, ms: elapsed() })
        }
      }, true)
    })
    const readObservations = () => page.evaluate(() => {
      const observations = (window as FileSizeTestWindow).fileSizeEnter
      if (!observations) throw new Error('File-size Enter observations were not installed')
      return observations
    })

    const downloads: Download[] = []
    page.on('download', download => downloads.push(download))
    // Match the reviewer cadence and issue one keyup for the entire hold.
    await page.keyboard.down('Enter')
    await page.waitForTimeout(530)
    for (let index = 0; index < 15; index += 1) {
      await page.keyboard.down('Enter')
      await page.waitForTimeout(50)
    }
    await page.keyboard.up('Enter')
    await page.waitForTimeout(650)
    const held = await readObservations()
    const countWhileHolding = downloads.length
    await expect(control).toBeFocused()

    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    const finished = await readObservations()
    await expect(control).toBeFocused()

    const directory = testInfo.outputPath('downloads')
    await mkdir(directory, { recursive: true })
    const saved = []
    for (const [index, download] of downloads.entries()) {
      const filename = download.suggestedFilename()
      const artifact = `${index + 1}-${filename}`
      const path = testInfo.outputPath('downloads', artifact)
      await download.saveAs(path)
      const bytes = await readFile(path)
      expect(filename).toBe(scenario.filename)
      if (filename.endsWith('.zip')) await verifyBoundaryArchive(bytes, 1)
      else expectAsciiA(bytes, 1)
      saved.push({ artifact, filename, bytes: bytes.length })
    }
    const filesOnDisk = (await readdir(directory)).sort()
    const evidence = testInfo.outputPath('d03-enter.json')
    await writeFile(evidence, JSON.stringify({ held, countWhileHolding, finished, saved, filesOnDisk }, null, 2))
    await testInfo.attach('d03-enter.json', { contentType: 'application/json', path: evidence })

    const initial = { type: 'keydown', repeat: false, trusted: true, prevented: false, focused: true }
    const repeat = { ...initial, repeat: true, prevented: true }
    const release = { ...initial, type: 'keyup' }
    const withoutTime = ({ ms: _ms, ...key }: HeldEnter) => key
    const holdingSequence = [initial, ...Array.from({ length: 15 }, () => repeat), release]
    expect.soft(held.keys.map(withoutTime)).toEqual(holdingSequence)
    expect.soft(finished.keys.map(withoutTime)).toEqual([...holdingSequence, initial, release])
    expect.soft(held.links.map(link => link.name)).toEqual([scenario.filename])
    expect.soft(finished.links.map(link => link.name)).toEqual([scenario.filename, scenario.filename])
    expect.soft(countWhileHolding).toBe(1)
    expect.soft(downloads).toHaveLength(2)
    expect(filesOnDisk).toEqual(saved.map(file => file.artifact).sort())
  })
}

test('limits the D03 key guard to non-composing repeat Enter on the three download entry points', async ({ page }) => {
  await page.goto(route)
  const repeatWasPrevented = (control: ReturnType<typeof txtButton>, isComposing: boolean) => (
    control.evaluate((element, composing) => {
      // This synthetic event checks scope only. Trusted repetition is tested above.
      const key = new KeyboardEvent('keydown', {
        key: 'Enter', repeat: true, isComposing: composing, cancelable: true, bubbles: true,
      })
      element.dispatchEvent(key)
      return key.defaultPrevented
    }, isComposing)
  )

  for (const control of [txtButton(page), zipButton(page), sizeInput(page)]) {
    expect(await repeatWasPrevented(control, false)).toBe(true)
    expect(await repeatWasPrevented(control, true)).toBe(false)
  }
  for (const control of [unitInput(page), page.getByRole('button', { name: '恢复示例' })]) {
    expect(await repeatWasPrevented(control, false)).toBe(false)
  }
})

test('opens from home and downloads the three exact default 5 MiB boundary files', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByRole('link', { name: /指定大小文件生成器/ }).click()
  await expect(page).toHaveURL(/#\/file-size$/)
  await expect(page.getByRole('heading', { name: '指定大小文件生成器' })).toBeVisible()
  await expect(sizeInput(page)).toHaveValue('5')
  await expect(unitInput(page)).toHaveValue('MiB')
  const preview = page.getByRole('region', { name: '边界文件预览' })
  await expect(preview.getByText('5 MiB', { exact: true })).toBeVisible()
  await expect(preview.getByText('（5,242,880 字节）', { exact: true })).toBeVisible()
  await expect(page.getByText('below-5242879B.txt', { exact: true })).toBeVisible()
  await expect(page.getByText('limit-5242880B.txt', { exact: true })).toBeVisible()
  await expect(page.getByText('above-5242881B.txt', { exact: true })).toBeVisible()
  await expect(page.getByText('应通过', { exact: true })).toHaveCount(2)
  await expect(page.getByText('应拒绝', { exact: true })).toHaveCount(1)

  const download = await clickDownload(page, zipButton(page))
  await verifyBoundaryDownload(download, 5_242_880, testInfo)
  await expect(page.getByText(/已发起下载/)).toBeVisible()
})

test('downloads 5 MB as exactly 5,000,000 bytes and replaces stale results on edit', async ({ page }, testInfo) => {
  await page.goto(route)
  await unitInput(page).selectOption('MB')
  const preview = page.getByRole('region', { name: '边界文件预览' })
  await expect(preview.getByText('5 MB', { exact: true })).toBeVisible()
  await expect(preview.getByText('（5,000,000 字节）', { exact: true })).toBeVisible()
  await expect(page.getByText('limit-5000000B.txt', { exact: true })).toBeVisible()
  await expect(page.getByText('limit-5242880B.txt', { exact: true })).toHaveCount(0)

  const download = await clickDownload(page, txtButton(page))
  expectAsciiA(await saveDownload(download, 'limit-5000000B.txt', testInfo), 5_000_000)
  await expect(page.getByText(/已发起下载/)).toBeVisible()

  await sizeInput(page).fill('2')
  await expect(page.getByText(/已发起下载/)).toHaveCount(0)
  await expect(page.getByText('limit-5000000B.txt', { exact: true })).toHaveCount(0)
  await expect(page.getByText('limit-2000000B.txt', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: '恢复示例' }).click()
  await expect(sizeInput(page)).toHaveValue('5')
  await expect(unitInput(page)).toHaveValue('MiB')
  await expect(page.getByText('limit-5242880B.txt', { exact: true })).toBeVisible()
})

test('downloads an extractable empty TXT inside the 1 B boundary ZIP', async ({ page }, testInfo) => {
  await page.goto(route)
  await sizeInput(page).fill('1')
  await unitInput(page).selectOption('B')
  await expect(page.getByText('below-0B.txt', { exact: true })).toBeVisible()
  await expect(page.getByText(/空文件另有校验规则/)).toBeVisible()
  await verifyBoundaryDownload(await clickDownload(page, zipButton(page)), 1, testInfo)
})

test('downloads 10 MiB boundary files and rejects an 11 MiB configuration', async ({ page }, testInfo) => {
  await page.goto(route)
  await sizeInput(page).fill('10')
  await expect(page.getByText('above-10485761B.txt', { exact: true })).toBeVisible()
  await verifyBoundaryDownload(await clickDownload(page, zipButton(page)), 10_485_760, testInfo)
  await expect(sizeInput(page)).toBeEnabled()

  await sizeInput(page).fill('11')
  await expect(sizeInput(page)).toHaveAttribute('aria-invalid', 'true')
  await zipButton(page).click()
  await expect(sizeInput(page)).toBeFocused()
  await expect(page.getByText('above-10485761B.txt', { exact: true })).toHaveCount(0)
  await expect(page.getByText(/已发起下载/)).toHaveCount(0)
})

test('rejects blanks, nonpositive numbers, fractions and invalid notation before any download', async ({ page }, testInfo) => {
  const downloads: Download[] = []
  page.on('download', download => downloads.push(download))
  await page.goto(route)
  await expect(page.getByText('limit-5242880B.txt', { exact: true })).toBeVisible()
  for (const value of ['', '0', '-1', '1.5', 'abc', '1e2', '１']) {
    await sizeInput(page).fill(value)
    await expect(sizeInput(page)).toHaveAttribute('aria-invalid', 'true')
    await txtButton(page).click()
    await expect(sizeInput(page)).toBeFocused()
    await expect(page.getByText('limit-5242880B.txt', { exact: true })).toHaveCount(0)
  }
  expect(downloads).toHaveLength(0)
  await sizeInput(page).fill('1')
  await unitInput(page).selectOption('B')
  await expect(txtButton(page)).toBeEnabled()
  await expect(zipButton(page)).toBeEnabled()
  const recovered = await clickDownload(page, txtButton(page))
  expectAsciiA(await saveDownload(recovered, 'limit-1B.txt', testInfo), 1)
  expect(downloads).toHaveLength(1)
})

test('locks the form while creating a ZIP and ignores repeated download clicks', async ({ page }, testInfo) => {
  const seen: Download[] = []
  page.on('download', download => seen.push(download))
  const resumeZipModule = await holdZipModule(page)
  await page.goto(route)
  await sizeInput(page).fill('1')
  await unitInput(page).selectOption('B')

  const download = page.waitForEvent('download')
  try {
    await zipButton(page).evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await expect(sizeInput(page)).toBeDisabled()
    await expect(unitInput(page)).toBeDisabled()
    await expect(txtButton(page)).toBeDisabled()
    expect(seen).toHaveLength(0)
  } finally {
    resumeZipModule()
  }

  await verifyBoundaryDownload(await download, 1, testInfo)
  await expect(sizeInput(page)).toBeEnabled()
  expect(seen).toHaveLength(1)

  const txtDownload = page.waitForEvent('download')
  await txtButton(page).dblclick()
  expectAsciiA(await saveDownload(await txtDownload, 'limit-1B.txt', testInfo), 1)
  expect(seen.map(item => item.suggestedFilename())).toEqual(['testkit-boundaries-1B.zip', 'limit-1B.txt'])
})

test('downloads ZIP and TXT with Space while preserving focus and Tab order', async ({ page }) => {
  const resumeZipModule = await holdZipModule(page)
  await page.goto(route)
  const button = zipButton(page)
  await button.focus()

  const download = page.waitForEvent('download')
  try {
    await page.keyboard.press('Space')
    await expect(button).toBeDisabled()
    await expect(button).toBeFocused()
  } finally {
    resumeZipModule()
  }

  expect((await download).suggestedFilename()).toBe('testkit-boundaries-5242880B.zip')
  await expect(button).toBeEnabled()
  await expect(button).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(txtButton(page)).toBeFocused()
  const [txtDownload] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Space')])
  expect(txtDownload.suggestedFilename()).toBe('limit-5242880B.txt')
  await expect(txtButton(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(button).toBeFocused()
})

test('keeps keyboard focus on ZIP when the async download fails', async ({ page }) => {
  await page.addInitScript(() => {
    const click = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () {
      if (this.download.endsWith('.zip')) throw new Error('Simulated download error')
      click.call(this)
    }
  })
  const resumeZipModule = await holdZipModule(page)
  await page.goto(route)
  const button = zipButton(page)
  await button.focus()

  try {
    await page.keyboard.press('Enter')
    await expect(button).toBeDisabled()
    await expect(button).toBeFocused()
  } finally {
    resumeZipModule()
  }

  await expect(page.getByRole('alert')).toContainText('ZIP 生成或下载失败')
  await expect(button).toBeEnabled()
  await expect(button).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(txtButton(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(button).toBeFocused()
})

test('lets the user move keyboard focus before a ZIP finishes', async ({ page }) => {
  const resumeZipModule = await holdZipModule(page)
  await page.goto(route)
  const button = zipButton(page)
  const backLink = page.getByRole('link', { name: /返回工具箱/ })
  await button.focus()

  const download = page.waitForEvent('download')
  try {
    await page.keyboard.press('Enter')
    await expect(button).toBeDisabled()
    await page.keyboard.press('Shift+Tab')
    await expect(txtButton(page)).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(backLink).toBeFocused()
  } finally {
    resumeZipModule()
  }

  expect((await download).suggestedFilename()).toBe('testkit-boundaries-5242880B.zip')
  await expect(button).toBeEnabled()
  await expect(backLink).toBeFocused()
})

test('discards a pending ZIP on route exit and downloads only the new size after returning', async ({ page }, testInfo) => {
  const downloads: string[] = []
  page.on('download', download => downloads.push(download.suggestedFilename()))
  const resumeZipModule = await holdZipModule(page)
  await page.goto(route)
  await sizeInput(page).fill('1')
  await unitInput(page).selectOption('B')
  const moduleResponse = page.waitForResponse(zipModule)
  try {
    await Promise.all([page.waitForRequest(zipModule), zipButton(page).click()])
    await expect(page.getByRole('status')).toContainText('正在生成 ZIP')
    await page.getByRole('link', { name: '返回工具箱' }).click()
    await expect(page.getByRole('heading', { name: '软件测试工具箱' })).toBeVisible()
    expect(downloads).toEqual([])
  } finally {
    resumeZipModule()
  }
  await (await moduleResponse).finished()

  await page.getByRole('link', { name: /指定大小文件生成器/ }).click()
  await sizeInput(page).fill('2')
  await unitInput(page).selectOption('B')
  await verifyBoundaryDownload(await clickDownload(page, zipButton(page)), 2, testInfo)
  expect(downloads).toEqual(['testkit-boundaries-2B.zip'])
})

test('recovers after one generation failure and downloads a complete ZIP on retry', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const fill = Uint8Array.prototype.fill
    let failOnce = true
    Uint8Array.prototype.fill = function (value: number, start?: number, end?: number) {
      if (failOnce && value === 0x41 && this.byteLength === 32) {
        failOnce = false
        throw new RangeError('Injected file generation failure')
      }
      return fill.call(this, value, start, end)
    }
  })
  const downloads: Download[] = []
  page.on('download', download => downloads.push(download))
  await page.goto(route)
  await sizeInput(page).fill('31')
  await unitInput(page).selectOption('B')

  const failure = page.getByText('ZIP 生成或下载失败，请点击「下载 ZIP（3 个文件）」重试。', { exact: true })
  await zipButton(page).click()
  await expect(failure).toBeVisible()
  await expect(sizeInput(page)).toBeEnabled()
  await expect(unitInput(page)).toBeEnabled()
  await expect(zipButton(page)).toBeEnabled()
  expect(downloads).toHaveLength(0)

  await verifyBoundaryDownload(await clickDownload(page, zipButton(page)), 31, testInfo)
  await expect(page.getByText(/已发起下载/)).toBeVisible()
  await expect(failure).toHaveCount(0)
  expect(downloads).toHaveLength(1)
})

test('keeps the form and file preview usable at all five viewport widths', async ({ page }) => {
  await page.goto(route)
  for (const width of [1440, 1280, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 850 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    for (const target of [sizeInput(page), unitInput(page), txtButton(page), zipButton(page)]) {
      await target.scrollIntoViewIfNeeded()
      await expect(target).toBeInViewport()
      const bounds = await target.boundingBox()
      expect(bounds?.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
    }
    await expect(page.getByText('above-5242881B.txt', { exact: true })).toBeVisible()
  }
})
