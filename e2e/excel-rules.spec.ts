import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  basicFields, bound, chooseWorkbook, departmentFields, expectFields, files, pickerButton, previewButton,
  previewCases, previewTable, requiredChoice, ruleChoice, samplePath, setIntegerRule, templateRow, toolUrl,
  trackWorkbookReads, xlsxType, type TestWindow,
} from './excel-import-helpers.ts'

const empty = '（空单元格）'

function fixture(name: string) {
  return samplePath(`rule-preview/${name}.xlsx`)
}

function caseItems(page: Page) {
  return previewCases(page).locator(':scope > li[data-case-id]')
}

function previewCase(page: Page, id: string) {
  return previewCases(page).locator(`[data-case-id="${id}"]`)
}

function input(page: Page, label: string) {
  return page.getByRole('textbox', { name: label, exact: true })
}

function exampleButton(page: Page) {
  return page.getByRole('button', { name: '使用示例', exact: true })
}

function restoreButton(page: Page) {
  return page.getByRole('button', { name: '恢复示例', exact: true })
}

async function expectStats(page: Page, total: number, passed: number, rejected: number) {
  const stats = page.locator('dl[aria-label="用例统计"]')
  await expect(page.getByRole('heading', { name: '用例预览', exact: true })).toBeVisible()
  await expect(stats.locator('dt')).toHaveText(['总数', '应通过', '应拒绝'])
  await expect(stats.locator('dd')).toHaveText([String(total), String(passed), String(rejected)])
  await expect(caseItems(page)).toHaveCount(total)
  const ids = Array.from({ length: total }, (_, index) => `X${String(index + 1).padStart(2, '0')}`)
  await expect(caseItems(page).locator('.excel-case-id')).toHaveText(ids)
}

async function expectNoCases(page: Page) {
  await expect(previewCases(page)).toBeHidden()
  await expect(page.locator('dl[aria-label="用例统计"]')).toBeHidden()
}

async function expectValue(cell: Locator, value: string, kind: string) {
  await expect(cell).toContainText(kind)
  await expect.poll(() => cell.locator('.excel-cell-value').textContent()).toBe(value)
}

async function expectDefaultCases(page: Page, ageAddress: 'B2' | 'C2') {
  await expectStats(page, 10, 5, 5)
  const first = previewCase(page, 'X01')
  await expect(first).toContainText('基准')
  await expect(first.locator('.excel-case-outcome')).toHaveText('应通过')
  await expect(first.locator('.excel-case-reason')).not.toBeEmpty()
  await expect(first.locator('.excel-case-target .excel-case-address, .excel-case-before, .excel-case-after')).toHaveCount(0)

  const checks = [
    ['X02', 'A2', '工号', '00123', '文本', empty, '空单元格', '应拒绝', /工号.*必填/],
    ['X03', ageAddress, '年龄', '30', '数值', empty, '空单元格', '应拒绝', /年龄.*必填/],
    ['X04', ageAddress, '年龄', '30', '数值', '17', '数值', '应拒绝', /小于下限 18/],
    ['X05', ageAddress, '年龄', '30', '数值', '18', '数值', '应通过', /等于下限/],
    ['X06', ageAddress, '年龄', '30', '数值', '19', '数值', '应通过', /位于 18～60 之间/],
    ['X07', ageAddress, '年龄', '30', '数值', '59', '数值', '应通过', /位于 18～60 之间/],
    ['X08', ageAddress, '年龄', '30', '数值', '60', '数值', '应通过', /等于上限/],
    ['X09', ageAddress, '年龄', '30', '数值', '61', '数值', '应拒绝', /大于上限 60/],
    ['X10', ageAddress, '年龄', '30', '数值', '18.5', '数值', '应拒绝', /范围内.*整数/],
  ] as const

  for (const [id, address, label, before, beforeKind, after, afterKind, outcome, reason] of checks) {
    const row = previewCase(page, id)
    await expect(row.locator('.excel-case-address')).toHaveText(address)
    await expect(row.locator('.excel-case-field')).toHaveText(label)
    await expectValue(row.locator('.excel-case-before'), before, beforeKind)
    await expectValue(row.locator('.excel-case-after'), after, afterKind)
    await expect(row.locator('.excel-case-outcome')).toHaveText(outcome)
    await expect(row.locator('.excel-case-reason')).toContainText(reason)
  }
  await expect(previewCase(page, 'X06').locator('.excel-case-positions')).toContainText('下限后一位')
  await expect(previewCase(page, 'X07').locator('.excel-case-positions')).toContainText('上限前一位')
}

async function expectBaseline(page: Page, fields: string[][]) {
  const baseline = page.getByRole('list', { name: '基准行字段', exact: true })
  if (!(await baseline.isVisible())) await page.getByText('核对完整基准行', { exact: true }).click()
  const rows = baseline.locator(':scope > li')
  await expect(rows).toHaveCount(fields.length)
  for (const [index, [address, label, kind, value]] of fields.entries()) {
    const row = rows.nth(index)
    await expect(row).toContainText(address)
    await expect(row).toContainText(label)
    await expectValue(row, value, kind)
  }
}

async function configureDefaultFile(page: Page, ageAddress: 'B2' | 'C2') {
  await ruleChoice(page, 'A2').selectOption({ label: '文本必填' })
  await setIntegerRule(page, ageAddress, '18', '60', true)
}

test('previews the ten default built-in cases with the keyboard and normalizes a typed 030', async ({ page }) => {
  await page.goto(toolUrl)
  await exampleButton(page).press('Enter')
  await expectFields(page, basicFields, 'example')
  await expect(page.getByRole('combobox')).toHaveCount(0)
  await expect(requiredChoice(page, 'B2')).toHaveCount(0)
  await previewButton(page).press('Enter')
  await expectDefaultCases(page, 'B2')
  await expectBaseline(page, basicFields)

  await input(page, 'B2 样例值').fill('030')
  await expectNoCases(page)
  await previewButton(page).press('Enter')
  await expectStats(page, 10, 5, 5)
  await expectBaseline(page, basicFields)
  await expectValue(previewCase(page, 'X04').locator('.excel-case-before'), '30', '数值')
})

test('previews exact 02 and 01 changes and binds age to its physical column', async ({ page }) => {
  await page.goto(toolUrl)
  await chooseWorkbook(page, samplePath(files.department), true)
  await expectFields(page, departmentFields)
  for (const address of ['A2', 'B2', 'C2']) await expect(ruleChoice(page, address)).toHaveValue('keep')
  await configureDefaultFile(page, 'C2')
  await previewButton(page).press('Enter')
  await expectDefaultCases(page, 'C2')
  await expectBaseline(page, departmentFields)

  await chooseWorkbook(page, samplePath(files.basic), true)
  await expectFields(page, basicFields)
  await expectNoCases(page)
  for (const address of ['A2', 'B2']) await expect(ruleChoice(page, address)).toHaveValue('keep')
  await expect(ruleChoice(page, 'C2')).toHaveCount(0)
  await configureDefaultFile(page, 'B2')
  await previewButton(page).press('Enter')
  await expectDefaultCases(page, 'B2')
  await expectBaseline(page, basicFields)
})

test('merges equal candidates into X01 and omits a fractional case for a single point', async ({ page }) => {
  await page.goto(toolUrl)
  await exampleButton(page).click()
  const age = input(page, 'B2 样例值')
  await age.fill('18')
  await previewButton(page).click()
  await expectStats(page, 9, 4, 5)
  await expect(previewCase(page, 'X01')).toContainText(/B2.*下限/)
  const changes = caseItems(page).locator('.excel-case-after .excel-cell-value')
  await expect(changes).toHaveText([empty, empty, '17', '19', '59', '60', '61', '18.5'])

  await bound(page, 'B2', '上限').fill('18')
  await expectNoCases(page)
  await previewButton(page).click()
  await expectStats(page, 5, 1, 4)
  await expect(previewCase(page, 'X01')).toContainText(/B2.*下限.*上限/)
  await expect(changes).toHaveText([empty, empty, '17', '19'])
  await expect(page.getByText(/没有可选小数/)).toBeVisible()
})

test('validates configuration before baseline data and keeps errors on the edited field', async ({ page }) => {
  await page.goto(toolUrl)
  await exampleButton(page).click()
  const aHeader = input(page, 'A1 列名')
  const bHeader = input(page, 'B1 列名')
  const age = input(page, 'B2 样例值')
  const min = bound(page, 'B2', '下限')
  const max = bound(page, 'B2', '上限')

  await aHeader.fill('')
  await previewButton(page).click()
  await expect(aHeader).toBeFocused()
  await expect(aHeader).toHaveAccessibleDescription(/字段名|列名/)
  await expectNoCases(page)

  await aHeader.fill(' 工号 ')
  await bHeader.fill('工号')
  await previewButton(page).click()
  await expect(aHeader).toBeFocused()
  await expect(aHeader).toHaveAccessibleDescription(/A1.*B1.*重复/)
  await expect(bHeader).toHaveAccessibleDescription(/A1.*B1.*重复/)
  await expectNoCases(page)

  await bHeader.fill('年限')
  await age.fill('61')
  await min.fill('61')
  await previewButton(page).click()
  await expect(min).toBeFocused()
  await expect(min).toHaveAccessibleDescription(/最小值不能大于最大值|下限不能大于上限/)
  await expect(age).toHaveValue('61')
  await expectNoCases(page)

  await min.fill('18')
  for (const invalid of ['', '60.5', '６０', '+60', '6e1', '1,000']) {
    await max.fill(invalid)
    await previewButton(page).click()
    await expect(max).toBeFocused()
    await expect(max).toHaveAccessibleDescription(/请输入整数/)
    await expectNoCases(page)
  }

  await max.fill('60')
  await previewButton(page).click()
  await expect(age).toBeFocused()
  await expect(age).toHaveAccessibleDescription(/B2.*年限.*61.*上限 60/)
  await expectNoCases(page)
  await age.fill('18.5')
  await previewButton(page).click()
  await expect(age).toBeFocused()
  await expect(age).toHaveAccessibleDescription(/整数/)
  await age.fill('30')
  await previewButton(page).click()
  await expectStats(page, 10, 5, 5)
  await expect(previewCase(page, 'X04').locator('.excel-case-address')).toHaveText('B2')
  await expect(previewCase(page, 'X04').locator('.excel-case-field')).toHaveText('年限')
})

async function pasteInvalidLimit(control: Locator) {
  const prevented = await control.evaluate(input => {
    input.focus()
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '12\n34')
    return !input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  expect(prevented).toBe(true)
}

test.describe('F01 error order', () => {
  test('announces and focuses a single configuration or paste error', async ({ page }) => {
    await page.goto(toolUrl)
    await exampleButton(page).click()
    const header = input(page, 'A1 列名')
    const upper = bound(page, 'B2', '上限')
    const announcement = page.locator('[role="status"].excel-sr-only:not(.excel-feedback)').first()

    await header.fill('')
    await previewButton(page).press('Enter')
    await expect(header).toBeFocused()
    await expect(announcement).toHaveText(/A1/)
    await expectNoCases(page)

    await header.fill('工号')
    await pasteInvalidLimit(upper)
    await previewButton(page).press('Enter')
    await expect(upper).toBeFocused()
    await expect(upper).toHaveValue('60')
    await expect(announcement).toHaveText(/制表符或换行/)
    await expectNoCases(page)
  })

  for (const pasteFirst of [false, true]) {
    test(`focuses A1 before B2 and restores the preview (${pasteFirst ? 'paste before edit' : 'edit before paste'})`, async ({ page }) => {
      await page.goto(toolUrl)
      await exampleButton(page).click()
      await previewButton(page).click()
      await expectStats(page, 10, 5, 5)
      const header = input(page, 'A1 列名')
      const upper = bound(page, 'B2', '上限')
      const announcement = page.locator('[role="status"].excel-sr-only:not(.excel-feedback)').first()

      if (pasteFirst) await pasteInvalidLimit(upper)
      await header.fill('')
      if (!pasteFirst) await pasteInvalidLimit(upper)
      await expectNoCases(page)
      await previewButton(page).press('Enter')

      await expect(header).toHaveAccessibleDescription(/A1/)
      await expect(upper).toHaveAccessibleDescription(/制表符或换行/)
      await expect(header).toHaveAttribute('aria-invalid', 'true')
      await expect(upper).toHaveAttribute('aria-invalid', 'true')
      await expect(header).toHaveValue('')
      await expect(upper).toHaveValue('60')
      await expect(header).toBeFocused({ timeout: 1000 })
      await expect(announcement).toHaveText(/A1/)
      await expectNoCases(page)
      await expect(page.getByRole('button', { name: '下载测试包 ZIP', exact: true })).toBeHidden()

      await header.fill('员工编号')
      await previewButton(page).press('Enter')
      await expect(upper).toBeFocused()
      await expect(announcement).toHaveText(/制表符或换行/)
      await expectNoCases(page)
      await expect(page.getByRole('button', { name: '下载测试包 ZIP', exact: true })).toBeHidden()

      await upper.fill('59')
      await expectNoCases(page)
      await previewButton(page).press('Enter')
      await expectStats(page, 10, 5, 5)
      await expect(previewCase(page, 'X02').locator('.excel-case-field')).toHaveText('员工编号')
    })
  }
})

test('rejects pasted tabs and line breaks and preserves literal and spaced employee numbers', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(toolUrl)
  await exampleButton(page).click()
  const header = input(page, 'A1 列名')
  const employee = input(page, 'A2 样例值')
  for (const [control, content, cause] of [
    [header, '工\t号', /制表符|换行/],
    [header, '工\n号', /制表符|换行/],
    [employee, '00\t123', /控制字符|制表符/],
    [employee, '00\n123', /控制字符|换行/],
  ] as const) {
    await restoreButton(page).click()
    await previewButton(page).click()
    await expectStats(page, 10, 5, 5)
    await page.evaluate(text => navigator.clipboard.writeText(text), content)
    await control.selectText()
    await control.press('ControlOrMeta+V')
    await expectNoCases(page)
    await previewButton(page).press('Enter')
    await expect(control).toBeFocused()
    await expect(control).toHaveAccessibleDescription(cause)
    await expectNoCases(page)
  }

  for (const literal of ['=1+1', ' 00123 ']) {
    await restoreButton(page).click()
    await employee.fill(literal)
    await previewButton(page).click()
    await expectStats(page, 10, 5, 5)
    await expectValue(previewCase(page, 'X02').locator('.excel-case-before'), literal, '文本')
  }
  await exampleButton(page).click()
  await expectFields(page, basicFields, 'example')
  await expectNoCases(page)
})

test('rejects all-preserve, withdraws stale statistics on edits and focuses the C2 limit', async ({ page }) => {
  await page.goto(toolUrl)
  await chooseWorkbook(page, samplePath(files.department))
  await previewButton(page).press('Enter')
  await expect(ruleChoice(page, 'A2')).toBeFocused()
  await expect(page.getByText('请至少选择一个要测试的字段并设置规则', { exact: false }).first()).toBeVisible()
  await expectNoCases(page)

  await ruleChoice(page, 'A2').selectOption({ label: '文本必填' })
  await previewButton(page).click()
  await expectStats(page, 2, 1, 1)
  await expect(previewCase(page, 'X02').locator('.excel-case-address')).toHaveText('A2')

  await setIntegerRule(page, 'C2', '18', '60', true)
  await expectNoCases(page)
  await previewButton(page).click()
  await expectStats(page, 10, 5, 5)
  const upper = bound(page, 'C2', '上限')
  await upper.fill('25')
  await expectNoCases(page)
  await previewButton(page).press('Enter')
  await expect(upper).toBeFocused()
  await expect(upper).toHaveAccessibleDescription(/C2 年龄为 30，超过上限 25.*副本/)
  await expect(bound(page, 'C2', '下限')).toHaveValue('18')
  await expectNoCases(page)
  await upper.fill('60')
  await expectNoCases(page)
  await previewButton(page).click()
  await expectStats(page, 10, 5, 5)

  await requiredChoice(page, 'C2').uncheck()
  await expectNoCases(page)
  await requiredChoice(page, 'C2').check()
  await expectNoCases(page)
  await upper.fill('25')
  await previewButton(page).click()
  await expect(upper).toHaveAttribute('aria-invalid', 'true')
  await ruleChoice(page, 'C2').selectOption({ label: '仅保留' })
  await expect(upper).toHaveCount(0)
  await previewButton(page).click()
  await expectStats(page, 2, 1, 1)
  await ruleChoice(page, 'C2').selectOption({ label: '整数范围' })
  await expect(upper).toHaveValue('')
  await expect(bound(page, 'C2', '下限')).toHaveValue('')
  await expect(requiredChoice(page, 'C2')).not.toBeChecked()
  await expect(upper).not.toHaveAttribute('aria-invalid', 'true')
  await expectNoCases(page)
})

test('rejects an imported textual age and distinguishes a true optional empty cell', async ({ page }) => {
  await page.goto(toolUrl)
  await chooseWorkbook(page, fixture('WrongType'))
  await expectFields(page, [['A2', '工号', '文本', '00123'], ['B2', '年龄', '文本', '30']])
  await setIntegerRule(page, 'B2', '18', '60')
  await previewButton(page).click()
  const bRule = ruleChoice(page, 'B2')
  await expect(bRule).toBeFocused()
  await expect(bRule).toHaveAccessibleDescription(/B2.*年龄.*文本.*30.*数值.*副本/)
  await expectNoCases(page)

  await chooseWorkbook(page, fixture('MissingAge'))
  await expectFields(page, [['A2', '工号', '文本', '00123'], ['B2', '年龄', '空单元格', empty]])
  await setIntegerRule(page, 'B2', '18', '60', true)
  await previewButton(page).click()
  await expect(bRule).toBeFocused()
  await expect(bRule).toHaveAccessibleDescription(/B2.*年龄.*必填/)
  await expectNoCases(page)

  await requiredChoice(page, 'B2').uncheck()
  await previewButton(page).click()
  await expectStats(page, 8, 5, 3)
  await expect(caseItems(page).locator('.excel-case-after .excel-cell-value')).toHaveText(['17', '18', '19', '59', '60', '61', '18.5'])
  await expectBaseline(page, [['A2', '工号', '文本', '00123'], ['B2', '年龄', '空单元格', empty]])
})

test('keeps same candidates separate across columns and sorts by physical order', async ({ page }) => {
  await page.goto(toolUrl)
  await chooseWorkbook(page, fixture('TwoZeros'))
  await expectFields(page, [['A2', '数量', '数值', '0'], ['B2', '年龄', '数值', '0']])
  await setIntegerRule(page, 'B2', '0', '1', true)
  await setIntegerRule(page, 'A2', '0', '1', true)
  await previewButton(page).click()
  await expectStats(page, 11, 3, 8)
  const baseline = previewCase(page, 'X01')
  await expect(baseline).toContainText(/A2.*下限.*上限前一位/)
  await expect(baseline).toContainText(/B2.*下限.*上限前一位/)
  await expect(caseItems(page).locator('.excel-case-target .excel-case-address')).toHaveText(['A2', 'B2', 'A2', 'A2', 'A2', 'A2', 'B2', 'B2', 'B2', 'B2'])
  await expect(caseItems(page).locator('.excel-case-before .excel-cell-value')).toHaveText(Array.from({ length: 10 }, () => '0'))
  await expect(caseItems(page).locator('.excel-case-after .excel-cell-value')).toHaveText([empty, empty, '-1', '1', '2', '0.5', '-1', '1', '2', '0.5'])
  await expect(caseItems(page).locator('.excel-case-outcome')).toHaveText([
    '应通过', '应拒绝', '应拒绝', '应拒绝', '应通过', '应拒绝', '应拒绝', '应拒绝', '应通过', '应拒绝', '应拒绝',
  ])
})

test('keeps neighboring types from Combined0 and distinguishes all-space text from empty', async ({ page }) => {
  await page.goto(toolUrl)
  await chooseWorkbook(page, fixture('Combined0'))
  const combined = [
    ['A2', '工号', '文本', '00123'], ['B2', '部门', '空单元格', empty], ['C2', '入职日期', '数值', '46081'],
    ['D2', '编号', '文本', 'ID&amp;01'], ['E2', '年龄', '数值', '0'],
  ]
  await expectFields(page, combined)
  await setIntegerRule(page, 'E2', '0', '1', true)
  await previewButton(page).click()
  await expectStats(page, 6, 2, 4)
  await expect(caseItems(page).locator('.excel-case-target .excel-case-address')).toHaveText(['E2', 'E2', 'E2', 'E2', 'E2'])
  await expect(caseItems(page).locator('.excel-case-after .excel-cell-value')).toHaveText([empty, '-1', '1', '2', '0.5'])
  await expectBaseline(page, combined)

  await chooseWorkbook(page, fixture('Mixed'))
  const mixed = [
    ['A2', ' 工号 ', '文本', '00123'], ['B2', '年龄', '数值', '0'], ['C2', '部门', '空单元格', empty],
    ['D2', '字面文本', '文本', '=1+1'], ['E2', '标记', '文本', 'tk-M6-private-8624'], ['F2', '空格', '文本', '   '],
  ]
  await expectFields(page, mixed)
  await expect(templateRow(page, 'F2').locator('.excel-value-note')).toBeVisible()
  await ruleChoice(page, 'A2').selectOption({ label: '文本必填' })
  await previewButton(page).click()
  await expectBaseline(page, mixed)
  await ruleChoice(page, 'F2').selectOption({ label: '文本必填' })
  await expectNoCases(page)
  await previewButton(page).click()
  await expect(ruleChoice(page, 'F2')).toBeFocused()
  await expect(ruleChoice(page, 'F2')).toHaveAccessibleDescription(/F2.*空格.*空白/)
  await expectNoCases(page)
})

test('keeps the current error when an earlier read fails and resets drafts on clearing, refreshing and leaving', async ({ page }) => {
  await trackWorkbookReads(page, files.basic)
  await page.goto(toolUrl)
  await exampleButton(page).click()
  await previewButton(page).click()
  await expectStats(page, 10, 5, 5)

  await chooseWorkbook(page, samplePath(files.basic))
  await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).workbookReads.pending)).toBe(true)
  await expectNoCases(page)
  await chooseWorkbook(page, samplePath(files.emptyHeader))
  const alert = page.getByRole('alert')
  await expect(alert).toContainText(/B1.*表头/)
  await page.evaluate(async () => {
    (window as unknown as TestWindow).workbookReads.release(true)
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  await expect(alert).toContainText(/B1.*表头/)
  await expect(previewTable(page)).toBeHidden()
  await expectNoCases(page)

  await exampleButton(page).click()
  await expectFields(page, basicFields, 'example')
  await expectNoCases(page)
  await previewButton(page).click()
  await expectStats(page, 10, 5, 5)
  await page.getByRole('button', { name: '清除文件', exact: true }).click()
  await expect(pickerButton(page)).toBeFocused()
  await expectNoCases(page)

  await exampleButton(page).click()
  await input(page, 'A2 样例值').fill('00099')
  await previewButton(page).click()
  await expectStats(page, 10, 5, 5)
  await page.getByRole('link', { name: '返回工具箱' }).click()
  await page.getByRole('link', { name: /Excel 导入测试/ }).click()
  await expect(previewTable(page)).toBeHidden()
  await expectNoCases(page)
  await exampleButton(page).click()
  await expectFields(page, basicFields, 'example')

  await previewButton(page).click()
  await expectStats(page, 10, 5, 5)
  await page.reload()
  await expect(previewTable(page)).toBeHidden()
  await expectNoCases(page)
})

test('supports narrow preview and uses no network or storage for rule edits and outputs', async ({ page }) => {
  const requests: { method: string; url: string; body: string | null }[] = []
  const reported: string[] = []
  page.on('request', request => requests.push({ method: request.method(), url: request.url(), body: request.postData() }))
  page.on('console', message => reported.push(message.text()))
  await page.goto(toolUrl)
  await page.setViewportSize({ width: 360, height: 844 })
  await chooseWorkbook(page, fixture('Mixed'))
  await setIntegerRule(page, 'B2', '-1', '1')
  await previewButton(page).press('Enter')
  await expectStats(page, 6, 3, 3)
  await expect(caseItems(page).locator('.excel-case-after .excel-cell-value')).toHaveText(['-2', '-1', '1', '2', '-0.5'])
  await expectBaseline(page, [
    ['A2', ' 工号 ', '文本', '00123'], ['B2', '年龄', '数值', '0'], ['C2', '部门', '空单元格', empty],
    ['D2', '字面文本', '文本', '=1+1'], ['E2', '标记', '文本', 'tk-M6-private-8624'], ['F2', '空格', '文本', '   '],
  ])

  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await expect(ruleChoice(page, 'B2')).toHaveCount(1)
    await expect(previewCase(page, 'X02').locator('.excel-case-address')).toBeVisible()
    await expect(previewCase(page, 'X02').locator('.excel-case-reason')).toBeVisible()
    expect(await page.locator('[id]').evaluateAll(nodes => new Set(nodes.map(node => node.id)).size === nodes.length)).toBe(true)
  }

  const marker = 'tk-M6-private-8624'
  const origin = new URL(page.url()).origin
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.every(request => new URL(request.url).origin === origin && request.method === 'GET' && request.body === null)).toBe(true)
  expect(requests.some(request => decodeURIComponent(request.url).includes(marker))).toBe(false)
  expect(reported.some(line => line.includes(marker))).toBe(false)
  await expect(page).toHaveURL(/\/#\/excel-import$/)
  expect(await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length])).toEqual([0, 0, 0])

  await chooseWorkbook(page, { name: 'damaged.xlsx', mimeType: xlsxType, buffer: Buffer.from('no workbook') })
  await expect(page.getByRole('alert')).toContainText('另存为普通 .xlsx')
  await expectNoCases(page)
})
