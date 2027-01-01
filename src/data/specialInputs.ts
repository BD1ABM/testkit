export const specialInputCategories = ['空白', '文本', '格式'] as const

export type SpecialInputCategory = typeof specialInputCategories[number]

export type SpecialInputSample = {
  id: string
  name: string
  category: SpecialInputCategory
  raw: string
  displayLabel?: string
  purpose: string
  observation: string
}

export const specialInputSamples: readonly SpecialInputSample[] = [
  {
    id: 'space',
    name: '普通空格',
    category: '空白',
    raw: '\u0020',
    displayLabel: '一个半角空格',
    purpose: '验证必填校验是否去除空白。',
    observation: '在必填字段中只粘贴一个空格，提交后查看校验提示和保存结果。',
  },
  {
    id: 'ideographic-space',
    name: '全角空格',
    category: '空白',
    raw: '\u3000',
    displayLabel: '一个全角空格',
    purpose: '比较半角空格与全角空格的处理规则。',
    observation: '在同一字段分别提交两种空格，对比校验提示和回显。',
  },
  {
    id: 'zero-width-space',
    name: '零宽空格',
    category: '空白',
    raw: '\u200B',
    displayLabel: '一个零宽空格，不占显示宽度',
    purpose: '检查看似为空的字段能否保存。',
    observation: '只粘贴零宽空格并尝试保存，重新打开后检查字段是否保留该字符。',
  },
  {
    id: 'no-break-space',
    name: '不换行空格',
    category: '空白',
    raw: '\u00A0',
    displayLabel: '一个不换行空格',
    purpose: '检查网页粘贴的空格能否参与匹配。',
    observation: '把不换行空格放在两个词之间，与使用普通空格时的查询结果比对。',
  },
  {
    id: 'tab',
    name: '制表符',
    category: '空白',
    raw: '\t',
    displayLabel: '一个制表符（Tab）',
    purpose: '检查粘贴制表符时是否串列。',
    observation: '把制表符夹在两段文字之间粘贴到表格，观察文字落在哪些列。',
  },
  {
    id: 'rare-ideograph',
    name: '生僻字',
    category: '文本',
    raw: '𠮷',
    purpose: '检查生僻字保存后能否完整读回。',
    observation: '保存并重新打开字段，比较字符是否变成替代符号或乱码。',
  },
  {
    id: 'family-emoji',
    name: '家庭表情',
    category: '文本',
    raw: '👨\u200D👩\u200D👧\u200D👦',
    purpose: '检查组合 Emoji 的长度计算和截断。',
    observation: '粘贴到有长度上限的字段，观察计数变化和表情是否被拆开。',
  },
  {
    id: 'combining-accent',
    name: '组合音标',
    category: '文本',
    raw: 'e\u0301',
    purpose: '检查组合音标与预组合字母 é 的匹配。',
    observation: '保存带组合音标的文本，再分别使用两种写法搜索，对比命中结果。',
  },
  {
    id: 'arabic',
    name: '阿拉伯语',
    category: '文本',
    raw: 'مرحبا',
    purpose: '检查从右向左的文字显示和编辑行为。',
    observation: '把阿拉伯语与中文或数字混排，观察文字顺序和光标位置。',
  },
  {
    id: 'leading-zeroes',
    name: '前导零',
    category: '格式',
    raw: '000001',
    purpose: '检查编号的前导零能否保留。',
    observation: '录入或导入后，再查看详情或导出结果中的编号是否仍为六位。',
  },
  {
    id: 'leap-day',
    name: '闰日',
    category: '格式',
    raw: '2024-02-29',
    purpose: '检查有效的闰日能否正确回显。',
    observation: '保存后重新打开日期字段，确认显示的是 2 月 29 日。',
  },
  {
    id: 'large-integer-text',
    name: '大整数文本',
    category: '格式',
    raw: '9007199254740993',
    purpose: '检查长编号的末位是否因数值转换而失真。',
    observation: '保存或导出后逐位对比编号，留意末位是否由 3 变成 2。',
  },
]
