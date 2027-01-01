import { expect, test } from '@playwright/test'

const samples = [
  ['普通空格', '\u0020'],
  ['全角空格', '\u3000'],
  ['零宽空格', '\u200b'],
  ['不换行空格', '\u00a0'],
  ['制表符', '\u0009'],
  ['生僻字', '\u{20bb7}'],
  ['家庭表情', String.fromCodePoint(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467, 0x200d, 0x1f466)],
  ['组合音标', String.fromCodePoint(0x0065, 0x0301)],
  ['阿拉伯语', '\u0645\u0631\u062d\u0628\u0627'],
  ['前导零', '000001'],
  ['闰日', '2024-02-29'],
  ['大整数文本', '9007199254740993'],
] as const

const combiningMarkNotice = '原文是 U+0065 U+0301。粘贴到 Safari 时可能变成 U+00E9。测长度前，请核对目标收到的码点。'

test('opens from home and finds the exact zero-width space by its lowercase code point', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await page.getByRole('link', { name: /特殊测试数据/ }).click()
  await expect(page).toHaveURL(/#\/special-input$/)
  await expect(page.getByRole('heading', { name: '特殊测试数据', exact: true })).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(12)

  await page.getByRole('searchbox', { name: '搜索样本' }).fill('u+200b')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByText('显示 1 / 12 条', { exact: true })).toBeVisible()
  const sample = page.getByRole('article', { name: '零宽空格', exact: true })
  await expect(sample.locator('.sample-placeholder')).toHaveText(/\p{L}/u)
  await expect(sample.locator('.sample-value').getByText('U+200B', { exact: true })).toBeVisible()
  await sample.getByRole('button', { name: '复制 零宽空格' }).press('Enter')
  await expect(sample.getByRole('status')).toHaveText('已复制「零宽空格」。')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(String.fromCodePoint(0x200b))
})

test('copies all 12 original strings, including whitespace, combining marks and joined emoji', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#/special-input')

  for (const [name, codePoints, utf16] of [['组合音标', 2, 2], ['家庭表情', 7, 11]] as const) {
    const sample = page.getByRole('article', { name, exact: true })
    await sample.locator('summary').click()
    await expect(sample.getByText(`${codePoints} 个码点`, { exact: true })).toBeVisible()
    await expect(sample.getByText(`${utf16} 个 UTF-16 单元`, { exact: true })).toBeVisible()
    await expect(sample.getByText('1 个感知字符', { exact: true })).toBeVisible()
    await sample.locator('summary').click()
  }

  for (const [name, raw] of samples) {
    const sample = page.getByRole('article', { name, exact: true })
    await sample.getByRole('button', { name: `复制 ${name}`, exact: true }).click()
    await expect(sample.getByRole('status')).toHaveText(`已复制「${name}」。`)
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()), { message: name }).toBe(raw)
  }
})

test('shows the combining-mark paste warning even when details are collapsed', async ({ page }) => {
  await page.goto('/#/special-input')
  const cards = page.getByRole('article')
  const sample = page.getByRole('article', { name: '组合音标', exact: true })
  const search = page.getByRole('searchbox', { name: '搜索样本' })
  const notice = page.getByText(combiningMarkNotice, { exact: true })
  await expect(sample.getByRole('button', { name: '复制 组合音标', exact: true })).toBeVisible()
  await expect(sample.getByText('观察建议', { exact: true })).toBeHidden()
  await expect(sample.getByText(combiningMarkNotice, { exact: true })).toBeVisible()
  await expect(sample.getByRole('button', { name: '复制 组合音标', exact: true })).toHaveAccessibleDescription(combiningMarkNotice)
  await expect(notice).toHaveCount(1)

  for (const query of ['u+0301', 'é']) {
    await search.fill(query)
    await expect(cards).toHaveCount(1)
    await expect(sample.getByText(combiningMarkNotice, { exact: true })).toBeVisible()
  }

  await sample.locator('summary').press('Enter')
  await expect(sample.locator('details').getByText('U+0065 U+0301', { exact: true })).toBeVisible()
  await expect(sample.getByText(/String\.fromCodePoint\(0x0065,\s*0x0301\)/)).toBeVisible()
  await sample.locator('summary').press('Space')
  await expect(sample.getByText('观察建议', { exact: true })).toBeHidden()
  await expect(notice).toBeVisible()

  for (const query of ['u+00e9', 'Safari']) {
    await search.fill(query)
    await expect(cards).toHaveCount(0)
  }
  await search.fill('前导零')
  await expect(cards).toHaveCount(1)
  await expect(page.getByRole('article', { name: '前导零', exact: true })).toBeVisible()
  await expect(notice).toHaveCount(0)
})

test('keeps the original combining mark and the warning through denied copy and retry', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.addInitScript(() => {
    const writeText = navigator.clipboard.writeText.bind(navigator.clipboard)
    const attempts: string[] = []
    Object.defineProperty(window, 'combiningMarkCopyAttempts', { value: attempts })
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: (text: string) => {
        attempts.push(text)
        return attempts.length === 1
          ? Promise.reject(new DOMException('Denied', 'NotAllowedError'))
          : writeText(text)
      },
    })
  })

  await page.goto('/#/special-input')
  const sample = page.getByRole('article', { name: '组合音标', exact: true })
  const copy = sample.getByRole('button', { name: '复制 组合音标', exact: true })
  const notice = sample.getByText(combiningMarkNotice, { exact: true })
  const fallback = sample.getByRole('textbox', { name: '手动复制原文' })
  const raw = String.fromCodePoint(0x0065, 0x0301)
  const copyAttempts = () => page.evaluate(() => Reflect.get(window, 'combiningMarkCopyAttempts'))
  await expect(notice).toBeVisible()

  await sample.locator('summary').focus()
  await page.keyboard.press('Shift+Tab')
  await expect(copy).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sample.getByRole('status')).toContainText('无法访问剪贴板')
  await expect(fallback).toBeFocused()
  await expect(fallback).toHaveValue(raw)
  expect(await fallback.evaluate((element: HTMLTextAreaElement) => [element.selectionStart, element.selectionEnd])).toEqual([0, 2])
  expect(await copyAttempts()).toEqual([raw])
  await expect(notice).toBeVisible()

  await copy.click()
  await expect(fallback).toHaveCount(0)
  await expect(sample.getByRole('status')).toHaveText('已复制「组合音标」。')
  await expect(copy).toBeFocused()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(raw)
  expect(await copyAttempts()).toEqual([raw, raw])
  await expect(notice).toBeVisible()

  await page.keyboard.press('Space')
  await expect.poll(copyAttempts).toEqual([raw, raw, raw])
  await expect(sample.getByRole('status')).toHaveText('已复制「组合音标」。')
  await expect(copy).toBeFocused()
  await expect(notice).toBeVisible()
})

test('opens and closes sample details with the keyboard and copies the expanded sample unchanged', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#/special-input')
  const sample = page.getByRole('article', { name: '组合音标', exact: true })
  const details = sample.locator('details')
  const summary = details.locator('summary')
  const copy = sample.getByRole('button', { name: '复制 组合音标', exact: true })

  await expect(summary).toHaveAccessibleName('查看详情 组合音标')
  await expect(details.getByText('U+0065 U+0301', { exact: true })).toBeHidden()
  await expect(details.getByText('观察建议', { exact: true })).toBeHidden()
  await copy.focus()
  await page.keyboard.press('Tab')
  await expect(summary).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(summary).toHaveAccessibleName('收起详情 组合音标')
  await expect(summary).toBeFocused()
  await expect(details.getByText('U+0065 U+0301', { exact: true })).toBeVisible()
  await expect(details.getByText('观察建议', { exact: true })).toBeVisible()

  await page.keyboard.press('Shift+Tab')
  await expect(copy).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sample.getByRole('status')).toHaveText('已复制「组合音标」。')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('e\u0301')

  await page.keyboard.press('Tab')
  await expect(summary).toBeFocused()
  await page.keyboard.press('Space')
  await expect(summary).toHaveAccessibleName('查看详情 组合音标')
  await expect(details.getByText('观察建议', { exact: true })).toBeHidden()
})

test('combines category and search, clears both controls and keeps the query local', async ({ page }) => {
  const visitedUrls: string[] = []
  const browserIssues: string[] = []
  page.on('request', request => visitedUrls.push(request.url()))
  page.on('console', message => {
    if (message.type() === 'warning' || message.type() === 'error') browserIssues.push(message.text())
  })
  page.on('pageerror', error => browserIssues.push(error.message))
  await page.goto('/#/special-input')
  const search = page.getByRole('searchbox', { name: '搜索样本' })
  const format = page.getByRole('radio', { name: '格式', exact: true })

  await format.press('Space')
  await expect(format).toBeChecked()
  await expect(page.getByRole('article')).toHaveCount(3)
  await search.fill('空格')
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect(page.getByText('没有匹配样本', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '清空筛选' }).click()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('radio', { name: '全部' })).toBeChecked()
  await expect(page.getByRole('article')).toHaveCount(12)

  await search.fill('光标')
  await expect(page.getByRole('article')).toHaveCount(1)
  const arabic = page.getByRole('article', { name: '阿拉伯语' })
  await expect(arabic).toBeVisible()
  await expect(arabic.getByText(/观察文字顺序和光标位置/)).toBeHidden()
  await search.fill('u+1f468')
  await expect(page.getByRole('article')).toHaveCount(1)
  const family = page.getByRole('article', { name: '家庭表情' })
  await expect(family).toBeVisible()
  await expect(family.getByText(/U\+1F468 U\+200D/)).toBeHidden()
  await search.fill('11 个 UTF-16 单元')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(family).toBeVisible()
  await expect(family.getByText('11 个 UTF-16 单元', { exact: true })).toBeHidden()
  await search.fill('é')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article', { name: '组合音标' })).toBeVisible()

  await search.fill('testkit-private-filter-marker')
  await expect(page).toHaveURL(/#\/special-input$/)
  await page.reload()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('article')).toHaveCount(12)
  const origin = new URL(page.url()).origin
  expect(visitedUrls.length).toBeGreaterThan(0)
  expect(visitedUrls.every(url => new URL(url).origin === origin)).toBe(true)
  expect(visitedUrls.some(url => url.includes('testkit-private-filter-marker'))).toBe(false)
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
  expect(browserIssues).toEqual([])
})

test('focuses and selects the exact original when clipboard access is denied, then allows retry', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.addInitScript(() => {
    const writeText = navigator.clipboard.writeText.bind(navigator.clipboard)
    let denyNextWrite = true
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: (text: string) => {
        if (denyNextWrite) {
          denyNextWrite = false
          return Promise.reject(new DOMException('Denied', 'NotAllowedError'))
        }
        return writeText(text)
      },
    })
  })
  await page.goto('/#/special-input')
  const sample = page.getByRole('article', { name: '零宽空格', exact: true })
  const copy = sample.getByRole('button', { name: '复制 零宽空格' })
  await copy.click()
  await expect(sample.getByRole('status')).toContainText('无法访问剪贴板')
  const fallback = sample.getByRole('textbox', { name: '手动复制原文' })
  await expect(fallback).toBeFocused()
  await expect(fallback).toHaveValue('\u200b')
  expect(await fallback.evaluate((element: HTMLTextAreaElement) => [element.selectionStart, element.selectionEnd])).toEqual([0, 1])

  await copy.click()
  await expect(fallback).toHaveCount(0)
  await expect(sample.getByRole('status')).toHaveText('已复制「零宽空格」。')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('\u200b')
})

test('shows multiple columns on desktop and readable cards without horizontal overflow at 360px', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#/special-input')
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(12)
  const firstCards = () => cards.evaluateAll(elements => elements.slice(0, 2).map(element => {
    const { x, y } = element.getBoundingClientRect()
    return { x, y }
  }))

  const desktop = await firstCards()
  expect(desktop[1].x).toBeGreaterThan(desktop[0].x)
  expect(desktop[1].y).toBe(desktop[0].y)

  await page.setViewportSize({ width: 360, height: 800 })
  const mobile = await firstCards()
  expect(mobile[1].x).toBe(mobile[0].x)
  expect(mobile[1].y).toBeGreaterThan(mobile[0].y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)

  const first = page.getByRole('article', { name: '普通空格', exact: true })
  await first.getByRole('button', { name: '复制 普通空格' }).click()
  await expect(first.getByRole('status')).toHaveText('已复制「普通空格」。')
  await expect(first.getByRole('status')).toBeInViewport()

  const family = page.getByRole('article', { name: '家庭表情', exact: true })
  await family.scrollIntoViewIfNeeded()
  await expect(family.getByRole('button', { name: '复制 家庭表情' })).toBeInViewport()
  expect(await family.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(await family.evaluate(element => element.clientWidth))
})
