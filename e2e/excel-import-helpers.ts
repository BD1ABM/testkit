import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'

export const toolUrl = '/#/excel-import'
export const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const files = {
  basic: '01-basic.xlsx',
  department: '02-department.xlsx',
  duplicate: '03-duplicate.xlsx',
  emptyHeader: '04-empty-header.xlsx',
  extraRow: '05-extra-row.xlsx',
} as const

export const basicFields = [
  ['A2', '工号', '文本', '00123'],
  ['B2', '年龄', '数值', '30'],
]

export const departmentFields = [
  ['A2', '工号', '文本', '00123'],
  ['B2', '部门', '文本', '研发'],
  ['C2', '年龄', '数值', '30'],
]

type WorkbookInput = string | { name: string; mimeType: string; buffer: Buffer }

export function samplePath(name: string) {
  return fileURLToPath(new URL(`../examples/excel-import/${name}`, import.meta.url))
}

export function pickerButton(page: Page) {
  return page.getByRole('button', { name: /^(选择|更换) XLSX 文件$/ })
}

export function previewTable(page: Page) {
  return page.getByRole('table', { name: '样例字段' })
}

export function templateRow(page: Page, address: string) {
  return previewTable(page).locator('tbody tr').filter({ has: page.getByRole('rowheader', { name: address, exact: true }) })
}

export function ruleChoice(page: Page, address: string) {
  return page.getByRole('combobox', { name: `${address} 字段规则`, exact: true })
}

export function bound(page: Page, address: string, which: '下限' | '上限') {
  return page.getByRole('textbox', { name: `${address} ${which}`, exact: true })
}

export function requiredChoice(page: Page, address: string) {
  return page.getByRole('checkbox', { name: `${address} 必填`, exact: true })
}

export function previewButton(page: Page) {
  return page.getByRole('button', { name: '预览用例', exact: true })
}

export function previewCases(page: Page) {
  return page.getByRole('list', { name: '预览用例', exact: true })
}

export async function setIntegerRule(page: Page, address: string, min: string, max: string, required = false) {
  await ruleChoice(page, address).selectOption({ label: '整数范围' })
  await bound(page, address, '下限').fill(min)
  await bound(page, address, '上限').fill(max)
  await requiredChoice(page, address).setChecked(required)
}

export async function chooseWorkbook(page: Page, input: WorkbookInput | [], withKeyboard = false) {
  const button = pickerButton(page)
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    withKeyboard ? button.press('Enter') : button.click(),
  ])
  await chooser.setFiles(input)
}

export async function expectFields(page: Page, fields: string[][], source: 'file' | 'example' = 'file') {
  const table = previewTable(page)
  await expect(page.getByRole('heading', { name: '模板预览', exact: true })).toBeVisible()
  await expect(table).toBeVisible()
  await expect(table.locator('thead th')).toHaveText(['单元格', '表头', '类型', '样例值', '规则'])
  const section = page.getByRole('form', { name: '模板预览', exact: true })
  await expect(section.getByText('Data', { exact: true })).toBeVisible()
  const columnMetadata = section.locator('dl > div').filter({ has: page.getByText('列数', { exact: true }) })
  await expect(columnMetadata.getByText(String(fields.length), { exact: true })).toBeVisible()
  await expect(section.getByText('第 2 行', { exact: true })).toBeVisible()
  const rows = table.locator('tbody tr')
  await expect(rows).toHaveCount(fields.length)
  for (const [index, [address, header, kind, value]] of fields.entries()) {
    const row = rows.nth(index)
    await expect(row.getByRole('rowheader')).toHaveText(address)
    await expect(row.locator('td').nth(1)).toHaveText(kind)
    if (source === 'example') {
      await expect(row.getByRole('textbox', { name: `${address.replace(/2$/, '1')} 列名` })).toHaveValue(header)
      await expect(row.getByRole('textbox', { name: `${address} 样例值` })).toHaveValue(value)
    } else {
      await expect.poll(() => row.locator('td').first().textContent()).toBe(header)
      await expect.poll(() => row.locator('.excel-cell-value').textContent()).toBe(value)
    }
  }
}

export type TestWindow = Window & {
  workbookReads: {
    reads: Record<string, number>
    pending: boolean
    release: (fail?: boolean) => void
  }
}

export async function trackWorkbookReads(page: Page, pausedName?: string) {
  await page.addInitScript(nameToPause => {
    const arrayBuffer = File.prototype.arrayBuffer
    const reads: Record<string, number> = {}
    const tracking: TestWindow['workbookReads'] = { reads, pending: false, release: () => {} }
    const testWindow = window as unknown as TestWindow
    testWindow.workbookReads = tracking

    File.prototype.arrayBuffer = async function (this: File) {
      reads[this.name] = (reads[this.name] ?? 0) + 1
      if (this.name === nameToPause && reads[this.name] === 1) {
        await new Promise<void>((resolve, reject) => {
          tracking.pending = true
          tracking.release = fail => {
            tracking.pending = false
            if (fail) reject(new DOMException('Test file temporarily unavailable', 'NotReadableError'))
            else resolve()
          }
        })
      }
      return arrayBuffer.call(this)
    }
  }, pausedName)
}
