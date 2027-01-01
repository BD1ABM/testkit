import { expect, test } from '@playwright/test'

test('opens from home, generates six cases and invalidates changed results', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '软件测试工具箱' })).toBeVisible()
  await page.getByRole('link', { name: /整数边界值/ }).click()
  await expect(page).toHaveURL(/#\/integer-boundaries$/)
  await page.getByRole('button', { name: '生成用例' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(6)
  await expect(page.getByRole('columnheader', { name: '操作' })).toBeVisible()
  await expect(page.getByText('6 条用例 · 4 条应通过 · 2 条应拒绝')).toBeVisible()
  expect(await page.getByRole('rowheader').allTextContents()).toEqual(['17', '18', '19', '59', '60', '61'])

  const min = page.getByLabel('最小值')
  await min.fill('61')
  await expect(page.getByRole('button', { name: '复制表格' })).toHaveCount(0)
  await expect(page.getByRole('table')).toHaveCount(0)
  await page.getByRole('button', { name: '生成用例' }).click()
  await expect(page.getByText('最小值不能大于最大值，请检查 61 和 60。')).toBeVisible()
  await expect(min).toBeFocused()
  await expect(min).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('table')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: '整数边界值' })).toBeVisible()
  await expect(min).toHaveValue('18')
})

test('handles identical bounds and restores the example without generating', async ({ page }) => {
  await page.goto('/#/integer-boundaries')
  await page.getByLabel('最大值').fill('18')
  await page.getByLabel('最小值').press('Enter')
  await expect(page.locator('tbody tr')).toHaveCount(3)
  await expect(page.getByText('3 条用例 · 1 条应通过 · 2 条应拒绝')).toBeVisible()
  await expect(page.getByRole('row', { name: /18 下限、上限 应通过/ })).toBeVisible()
  await page.getByRole('button', { name: '恢复示例' }).click()
  await expect(page.getByLabel('最大值')).toHaveValue('60')
  await expect(page.getByRole('table')).toHaveCount(0)
})

test('copies exact integer and TSV with a safe text field prefix', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#/integer-boundaries')
  await page.getByLabel('字段名').fill('=计数')
  await page.getByLabel('最小值').fill('-3')
  await page.getByLabel('最大值').fill('-1')
  await page.getByRole('button', { name: '生成用例' }).click()

  await page.getByRole('button', { name: '复制 -4', exact: true }).click()
  await expect(page.getByText('已复制 -4。')).toBeVisible()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('-4')

  await page.getByRole('button', { name: '复制表格', exact: true }).click()
  await expect(page.getByText('已复制表格。字段名已加单引号作为文本前缀。')).toBeVisible()
  const lines = (await page.evaluate(() => navigator.clipboard.readText())).split('\n')
  expect(lines[0]).toBe('字段\t测试值\t位置\t预期\t原因')
  expect(lines[1]).toBe("'=计数\t-4\t下限前一位\t应拒绝\t-4 小于下限 -3")
  expect(lines).toHaveLength(6)
})

test('provides selected raw text on clipboard failure from the mobile result list', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')),
    })
  })
  await page.goto('/#/integer-boundaries')
  await page.getByRole('button', { name: '生成用例' }).press('Enter')
  const list = page.getByRole('list', { name: '整数边界用例列表' })
  await expect(list.getByRole('listitem')).toHaveCount(6)
  await expect(page.getByRole('table')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByRole('button', { name: '复制表格' }).press('Enter')
  const fallback = page.getByRole('textbox', { name: '手动复制原文' })
  await expect(fallback).toBeFocused()
  await expect(fallback).toHaveValue(/^字段\t测试值/)
  expect(await fallback.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBeGreaterThan(100)
})

test.describe('mobile results', () => {
  test.use({ hasTouch: true, isMobile: true })

  test('keeps the bounds and all row actions usable at 360px and 390px', async ({ context, page }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.setViewportSize({ width: 360, height: 844 })
    await page.goto('/#/integer-boundaries')
    await page.getByRole('button', { name: '生成用例' }).tap()

    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 })
      const min = await page.getByLabel('最小值').boundingBox()
      const max = await page.getByLabel('最大值').boundingBox()
      expect(min?.y).toBe(max?.y)
      expect(max!.x).toBeGreaterThanOrEqual(min!.x + min!.width)

      const list = page.getByRole('list', { name: '整数边界用例列表' })
      const rows = list.getByRole('listitem')
      await expect(rows).toHaveCount(6)
      await expect(rows.first()).toContainText('下限前一位')
      await expect(rows.first()).toContainText('应拒绝')
      await expect(rows.first()).toContainText('17 小于下限 18')
      await expect(page.getByRole('table')).toHaveCount(0)
      expect(await list.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(Math.ceil((await list.boundingBox())!.width))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)

      for (const [index, value] of ['17', '18', '19', '59', '60', '61'].entries()) {
        const row = rows.nth(index)
        const copy = row.getByRole('button', { name: `复制 ${value}`, exact: true })
        const hitTarget = await copy.boundingBox()
        expect(hitTarget?.height).toBeGreaterThanOrEqual(44)
        expect(hitTarget?.x).toBeGreaterThanOrEqual(0)
        expect(hitTarget!.x + hitTarget!.width).toBeLessThanOrEqual(width)
        await copy.tap()
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(value)
        await expect(row.getByText('已复制', { exact: true })).toBeVisible()
      }
    }
  })
})

test('validates pasted tabs and line breaks before the single-line input can sanitize them', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#/integer-boundaries')
  const field = page.getByLabel('字段名')
  const generate = page.getByRole('button', { name: '生成用例' })
  await expect(field).toHaveAttribute('type', 'text')

  for (const invalid of ['工\n号', '工\t号']) {
    await generate.click()
    await expect(page.getByRole('table')).toBeVisible()
    await page.evaluate(text => navigator.clipboard.writeText(text), invalid)
    await field.selectText()
    await field.press('ControlOrMeta+V')
    await expect(field).toHaveAccessibleDescription('字段名不能包含制表符或换行。')
    await expect(page.getByRole('table')).toHaveCount(0)
    await generate.click()
    await expect(field).toBeFocused()
    await expect(page.getByRole('button', { name: '复制表格' })).toHaveCount(0)

    await field.fill('岗位')
    await generate.click()
    await expect(page.getByRole('heading', { name: '岗位的边界用例' })).toBeVisible()
  }

  await page.evaluate(() => navigator.clipboard.writeText('\n 工号 \n'))
  await field.selectText()
  await field.press('ControlOrMeta+V')
  await generate.click()
  await expect(page.getByRole('heading', { name: '工号的边界用例' })).toBeVisible()
})

test('marks invalid and reversed bounds without exposing copy actions', async ({ page }) => {
  await page.goto('/#/integer-boundaries')
  const min = page.getByLabel('最小值')
  const max = page.getByLabel('最大值')
  const generate = page.getByRole('button', { name: '生成用例' })

  for (const example of [
    { min: '', max: '60', message: '请输入整数。' },
    { min: '18.5', max: '60', message: '请输入整数，例如 18 或 -3。' },
    { min: '1e2', max: '60', message: '请输入整数，例如 18 或 -3。' },
    { min: '60', max: '18', message: '最小值不能大于最大值，请检查 60 和 18。' },
  ]) {
    await min.fill(example.min)
    await max.fill(example.max)
    await generate.click()
    await expect(min).toBeFocused()
    await expect(min).toHaveAccessibleDescription(example.message)
    await expect(max).toHaveValue(example.max)
    await expect(page.getByRole('table')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '复制表格' })).toHaveCount(0)
  }
})
