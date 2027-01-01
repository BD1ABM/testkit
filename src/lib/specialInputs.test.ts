import { expect, test, vi } from 'vitest'
import { describeSpecialInput, filterSpecialInputs, specialInputEntries } from './specialInputs'

const fixtures = [
  { name: '普通空格', category: '空白', points: '0020', utf16: 1, graphemes: 1 },
  { name: '全角空格', category: '空白', points: '3000', utf16: 1, graphemes: 1 },
  { name: '零宽空格', category: '空白', points: '200B', utf16: 1, graphemes: 1 },
  { name: '不换行空格', category: '空白', points: '00A0', utf16: 1, graphemes: 1 },
  { name: '制表符', category: '空白', points: '0009', utf16: 1, graphemes: 1 },
  { name: '生僻字', category: '文本', points: '20BB7', utf16: 2, graphemes: 1 },
  { name: '家庭表情', category: '文本', points: '1F468 200D 1F469 200D 1F467 200D 1F466', utf16: 11, graphemes: 1 },
  { name: '组合音标', category: '文本', points: '0065 0301', utf16: 2, graphemes: 1 },
  { name: '阿拉伯语', category: '文本', points: '0645 0631 062D 0628 0627', utf16: 5, graphemes: 5 },
  { name: '前导零', category: '格式', points: '0030 0030 0030 0030 0030 0031', utf16: 6, graphemes: 6 },
  { name: '闰日', category: '格式', points: '0032 0030 0032 0034 002D 0030 0032 002D 0032 0039', utf16: 10, graphemes: 10 },
  {
    name: '大整数文本', category: '格式', utf16: 16, graphemes: 16,
    points: '0039 0030 0030 0037 0031 0039 0039 0032 0035 0034 0037 0034 0030 0039 0039 0033',
  },
]

test('只包含 PRD 规定的 12 项，每项拥有独立标识和测试说明', () => {
  expect(specialInputEntries.map(({ name }) => name)).toEqual(fixtures.map(({ name }) => name))
  expect(new Set(specialInputEntries.map(({ id }) => id)).size).toBe(12)
  for (const entry of specialInputEntries) {
    expect(entry.purpose).not.toBe('')
    expect(entry.observation).not.toBe('')
    if (entry.category === '空白') expect(entry.displayLabel).toBeTruthy()
  }
})

test.each(fixtures)('$name 的原文、分类和三种计数符合样例', (fixture) => {
  const entry = specialInputEntries.find(({ name }) => name === fixture.name)
  const points = fixture.points.split(' ')
  expect(entry).toMatchObject({
    category: fixture.category,
    raw: String.fromCodePoint(...points.map(point => Number.parseInt(point, 16))),
    codePoints: points.map(point => `U+${point}`),
    utf16Length: fixture.utf16,
    graphemeCount: fixture.graphemes,
  })
})

test('按名称、码点和测试目的搜索，忽略英文字母大小写和首尾空白', () => {
  const find = (query: string) => filterSpecialInputs(specialInputEntries, query, null).map(({ name }) => name)
  expect(find('  u+200b  ')).toEqual(['零宽空格'])
  expect(find('eMoJi')).toEqual(['家庭表情'])
  expect(find('不换行空格')).toEqual(['不换行空格'])
})

test('分类和关键词取交集，清空条件恢复原顺序', () => {
  expect(filterSpecialInputs(specialInputEntries, '空格', '格式')).toEqual([])
  expect(filterSpecialInputs(specialInputEntries, '   ', '格式').map(({ name }) => name))
    .toEqual(['前导零', '闰日', '大整数文本'])
  expect(filterSpecialInputs(specialInputEntries, '', null)).toEqual(specialInputEntries)
})

test('字符计数使用可见标签匹配关键词', () => {
  const entries = filterSpecialInputs(specialInputEntries, '11 个 utf-16 单元', '文本')
  expect(entries.map(({ name }) => name)).toEqual(['家庭表情'])
  expect(entries[0]?.metricLabels).toEqual(['7 个码点', '11 个 UTF-16 单元', '1 个感知字符'])
})

test('搜索阶段将预组合与分解写法视为等价，样本原文保留两个码点', () => {
  const precomposed = filterSpecialInputs(specialInputEntries, 'É', '文本')
  const decomposed = filterSpecialInputs(specialInputEntries, 'E\u0301', '文本')
  expect(precomposed).toEqual(decomposed)
  expect(precomposed.map(({ raw, codePoints }) => ({ raw, codePoints }))).toEqual([
    { raw: 'e\u0301', codePoints: ['U+0065', 'U+0301'] },
  ])
})

test('空字符串有零个码点、UTF-16 单元和字素簇', () => {
  expect(describeSpecialInput('')).toEqual({ codePoints: [], utf16Length: 0, graphemeCount: 0 })
})

test('浏览器缺少 Intl.Segmenter 时不猜测感知字符数量', async () => {
  vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: undefined } }))
  vi.resetModules()
  try {
    const { describeSpecialInput: describeWithoutSegmenter } = await import('./specialInputs')
    expect(describeWithoutSegmenter('e\u0301')).toEqual({
      codePoints: ['U+0065', 'U+0301'],
      utf16Length: 2,
      graphemeCount: null,
    })
  } finally {
    vi.unstubAllGlobals()
    vi.resetModules()
  }
})
