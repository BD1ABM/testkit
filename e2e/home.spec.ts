import { expect, test } from '@playwright/test'

test('shows the four available tools and their examples from the home page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '软件测试工具箱' })).toBeVisible()
  await expect(page.getByText('快速生成测试用例、特殊数据和边界测试文件。')).toBeVisible()
  const features = page.getByRole('list', { name: '使用特点' })
  await expect(features.getByRole('listitem')).toHaveText(['免费使用', '无需登录', '数据本地处理'])

  const tools = page.getByRole('navigation', { name: '测试工具' })
  await expect(tools.getByRole('link')).toHaveCount(4)
  for (const { title, example, hash } of [
    { title: '整数边界值', example: '18～60 → 6 条用例', hash: '#/integer-boundaries' },
    { title: '特殊测试数据', example: '零宽空格 U+200B', hash: '#/special-input' },
    { title: '指定大小文件生成器', example: '5 MiB → 5,242,880 字节', hash: '#/file-size' },
    { title: 'Excel 导入测试', example: '示例 1 行 → 10 条用例', hash: '#/excel-import' },
  ]) {
    const card = tools.getByRole('link', { name: new RegExp(title) })
    await expect(card.getByText(example)).toBeVisible()
    await expect(card.locator('.tool-icon svg')).toHaveCount(1)
    await card.press('Enter')
    await expect(page).toHaveURL(new URL(hash, page.url()).href)
    const heading = page.getByRole('heading', { name: title, exact: true })
    await expect(heading).toBeFocused()
    await page.getByRole('link', { name: '返回工具箱' }).click()
    await expect(page.getByRole('heading', { name: '软件测试工具箱' })).toBeVisible()
  }
})

test('arranges four cards in two desktop rows and stacks them on phones', async ({ page }) => {
  await page.goto('/')
  const cards = page.getByRole('navigation', { name: '测试工具' }).getByRole('link')
  await expect(cards).toHaveCount(4)
  for (const [width, columns] of [[1440, 2], [1280, 2], [768, 2], [390, 1], [360, 1]]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const rows = await cards.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top))
    expect(rows.filter(top => top === rows[0])).toHaveLength(columns)
    expect(new Set(rows).size).toBe(4 / columns)
  }
})
