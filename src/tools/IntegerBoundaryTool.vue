<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue'
import CopyFeedback from '../components/CopyFeedback.vue'
import { generateBoundaries, parseFieldName, parseRange, type BoundaryRow } from '../lib/integerBoundaries'
import { useClipboard } from '../lib/useClipboard'

const example = { fieldName: '年龄', min: '18', max: '60' }
const fields = [
  { key: 'fieldName', label: '字段名' },
  { key: 'min', label: '最小值' },
  { key: 'max', label: '最大值' },
] as const

type Field = typeof fields[number]['key']

const form = reactive({ ...example })
const errors = ref<Partial<Record<Field, string>>>({})
const result = ref<{ fieldName: string; rows: BoundaryRow[] }>()
const copiedValue = ref<number>()
const { copy, reset: resetClipboard, message, manualText } = useClipboard()
let blockedFieldNameError: string | undefined

const accepted = computed(() => result.value?.rows.filter(row => row.accepted).length ?? 0)
const needsTextPrefix = computed(() => /^[=+@-]/.test(result.value?.fieldName ?? ''))

function clearResults() {
  result.value = undefined
  errors.value = blockedFieldNameError ? { fieldName: blockedFieldNameError } : {}
  copiedValue.value = undefined
  resetClipboard()
}

function onInput(event: Event) {
  if ((event.target as HTMLInputElement).name === 'fieldName') blockedFieldNameError = undefined
  clearResults()
}

function preserveFieldName(event: ClipboardEvent | DragEvent) {
  const input = event.currentTarget as HTMLInputElement
  if (input.name !== 'fieldName') return

  const transfer = 'clipboardData' in event ? event.clipboardData : event.dataTransfer
  const text = transfer?.getData('text/plain') ?? ''
  if (!/[\r\n\t]/.test(text)) return

  // Validate before the single-line input can strip pasted line breaks.
  event.preventDefault()
  const start = input.selectionStart ?? input.value.length
  const end = input.selectionEnd ?? start
  const fieldName = parseFieldName(input.value.slice(0, start) + text + input.value.slice(end))
  blockedFieldNameError = fieldName.ok ? undefined : fieldName.message
  clearResults()

  if (fieldName.ok) {
    input.value = fieldName.value
    form.fieldName = fieldName.value
  }
}

function restoreExample() {
  blockedFieldNameError = undefined
  Object.assign(form, example)
  clearResults()
}

async function generate() {
  clearResults()
  const fieldName = blockedFieldNameError
    ? { ok: false as const, message: blockedFieldNameError }
    : parseFieldName(form.fieldName)
  const range = parseRange(form.min, form.max)

  if (!fieldName.ok) errors.value.fieldName = fieldName.message
  if (!range.ok) {
    for (const error of range.errors) errors.value[error.field] = error.message
  }
  if (!fieldName.ok || !range.ok) {
    const first = fields.find(({ key }) => errors.value[key])
    if (first) {
      await nextTick()
      document.getElementById(`integer-${first.key}`)?.focus()
    }
    return
  }

  result.value = {
    fieldName: fieldName.value,
    rows: generateBoundaries(range.min, range.max),
  }
}

function expectedText(row: BoundaryRow) {
  return row.accepted ? '应通过' : '应拒绝'
}

function copyValue(value: number) {
  copiedValue.value = value
  void copy(String(value), `已复制 ${value}。`)
}

function copyTable() {
  if (!result.value) return
  copiedValue.value = undefined
  const { fieldName, rows } = result.value
  const tsvField = needsTextPrefix.value ? `'${fieldName}` : fieldName
  const table = [
    ['字段', '测试值', '位置', '预期', '原因'],
    ...rows.map(row => [tsvField, row.value, row.positions.join('、'), expectedText(row), row.reason]),
  ].map(cells => cells.join('\t')).join('\n')
  const status = needsTextPrefix.value ? '已复制表格。字段名已加单引号作为文本前缀。' : '已复制表格。'
  void copy(table, status)
}
</script>

<template>
  <div class="tool-layout">
    <form class="panel" autocomplete="off" novalidate @submit.prevent="generate" @input="onInput">
      <h2>范围配置</h2>
      <div class="form-grid integer-fields">
        <div v-for="{ key, label } in fields" :key="key" class="field">
          <label :for="`integer-${key}`">{{ label }}</label>
          <input
            :id="`integer-${key}`"
            v-model="form[key]"
            :name="key"
            type="text"
            required
            spellcheck="false"
            :aria-invalid="errors[key] ? 'true' : undefined"
            :aria-describedby="errors[key] ? `integer-error-${key}` : undefined"
            @paste="preserveFieldName"
            @drop="preserveFieldName"
          />
          <span v-if="errors[key]" :id="`integer-error-${key}`" class="field-error">{{ errors[key] }}</span>
        </div>
      </div>
      <div class="actions">
        <button class="button" type="submit">生成用例</button>
        <button class="button button-secondary" type="button" @click="restoreExample">恢复示例</button>
      </div>
    </form>

    <section v-if="result" aria-labelledby="boundary-results" class="panel results-panel">
      <div class="section-heading">
        <div>
          <h2 id="boundary-results">{{ result.fieldName }}的边界用例</h2>
          <p role="status">{{ result.rows.length }} 条用例 · {{ accepted }} 条应通过 · {{ result.rows.length - accepted }} 条应拒绝</p>
        </div>
        <button class="button button-secondary" type="button" @click="copyTable">复制表格</button>
      </div>
      <p v-if="needsTextPrefix" class="muted panel-note">复制表格时会在字段名之前添加单引号，供表格软件按文本处理。</p>
      <CopyFeedback :message="message" :manual-text="manualText" />
      <div class="table-scroll integer-table" role="region" aria-label="整数边界用例表" tabindex="0">
        <table>
          <thead>
            <tr>
              <th scope="col">测试值</th>
              <th scope="col">位置</th>
              <th scope="col">预期</th>
              <th scope="col">原因</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in result.rows" :key="row.value">
              <th scope="row"><code>{{ row.value }}</code></th>
              <td>{{ row.positions.join('、') }}</td>
              <td><span class="expected" :class="row.accepted ? 'expected-pass' : 'expected-reject'">{{ expectedText(row) }}</span></td>
              <td>{{ row.reason }}</td>
              <td>
                <button
                  class="button button-secondary button-small"
                  type="button"
                  :aria-label="`复制 ${row.value}`"
                  @click="copyValue(row.value)"
                >复制</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <ul class="integer-list" role="list" aria-label="整数边界用例列表">
        <li v-for="row in result.rows" :key="row.value" class="integer-list-item">
          <div class="integer-list-content">
            <div class="integer-list-summary">
              <code>{{ row.value }}</code>
              <span class="expected" :class="row.accepted ? 'expected-pass' : 'expected-reject'">{{ expectedText(row) }}</span>
            </div>
            <dl class="integer-list-details">
              <dt>位置</dt>
              <dd>{{ row.positions.join('、') }}</dd>
              <dt>原因</dt>
              <dd>{{ row.reason }}</dd>
            </dl>
          </div>
          <div class="integer-list-actions">
            <button
              class="button button-secondary button-small integer-list-copy"
              type="button"
              :aria-label="`复制 ${row.value}`"
              @click="copyValue(row.value)"
            >复制</button>
            <span v-if="copiedValue === row.value && message && manualText === null" class="muted" aria-hidden="true">已复制</span>
          </div>
        </li>
      </ul>
      <p class="muted panel-note">预期根据当前范围计算，实际结果由你在被测系统中验证。</p>
    </section>
  </div>
</template>

<style scoped>
.integer-list {
  display: none;
}

@media (max-width: 42.5rem) {
  .integer-fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .integer-fields > :first-child {
    grid-column: 1 / -1;
  }

  .integer-table {
    display: none;
  }

  .integer-list {
    display: grid;
    gap: 0.45rem;
    margin: 0.75rem 0 0;
    padding: 0;
    list-style: none;
  }

  .integer-list-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    gap: 0.6rem;
    padding: 0.6rem 0.65rem;
    border: 1px solid var(--line);
    border-radius: 0.55rem;
    overflow-wrap: anywhere;
  }

  .integer-list-item:nth-child(even) {
    background: #f8fafd;
  }

  .integer-list-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
  }

  .integer-list-summary code {
    font-size: 1rem;
    font-weight: 700;
  }

  .integer-list-details {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.12rem 0.55rem;
    margin: 0.3rem 0 0;
    font-size: 0.875rem;
  }

  .integer-list-details dt {
    color: var(--muted);
  }

  .integer-list-details dd {
    margin: 0;
  }

  .integer-list-actions {
    display: grid;
    justify-items: center;
    gap: 0.15rem;
    font-size: 0.75rem;
  }

  .integer-list-copy {
    min-inline-size: 2.75rem;
    min-block-size: 2.75rem;
  }
}
</style>
