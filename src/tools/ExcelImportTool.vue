<script setup lang="ts">
import { Upload } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useTemplateRef } from 'vue'
import ExcelCasePreview from '../components/ExcelCasePreview.vue'
import ExcelValue from '../components/ExcelValue.vue'
import { excelImportExample } from '../data/excelImportExample'
import {
  createExcelExampleDraft, createExcelImportRules, previewExcelImport,
  type ExcelImportError, type ExcelImportPreview, type ExcelRuleDraft,
} from '../lib/excelImportRules'
import { ExcelTemplateError, type ExcelTemplatePreview } from '../lib/excelTemplate'
import { readExcelTemplate } from '../lib/excelWorkbook'
import { downloadBlob } from '../lib/fileDownloads'

type ImportState =
  | { status: 'idle' }
  | { status: 'reading'; source: string }
  | { status: 'ready'; source: string; kind: 'file' | 'example'; preview: ExcelTemplatePreview }
  | { status: 'failed'; message: string }

const kindLabels = { text: '文本', number: '数值', empty: '空单元格' } as const
type Control = ExcelImportError['control']
type ExampleControl = 'header' | 'value'
type RangeControl = 'min' | 'max'
type DownloadFeedback = { status: 'idle' | 'generating' } | { status: 'done' | 'failed'; message: string }
const bounds = [{ key: 'min', label: '下限' }, { key: 'max', label: '上限' }] as const
const repeatClickInterval = 400
const byteFormat = new Intl.NumberFormat('zh-CN')
const ruleOptions = [
  { value: 'keep', label: '仅保留' },
  { value: 'required-text', label: '文本必填' },
  { value: 'integer', label: '整数范围' },
] as const

const state = shallowRef<ImportState>({ status: 'idle' })
const example = ref(createExcelExampleDraft())
const fileRules = ref<Record<number, ExcelRuleDraft>>({})
const result = shallowRef<ExcelImportPreview>()
const errors = ref<ExcelImportError[]>([])
const rejectedPastes = ref<ExcelImportError[]>([])
const announcement = ref('')
const downloadFeedback = shallowRef<DownloadFeedback>({ status: 'idle' })
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const chooseButton = useTemplateRef<HTMLButtonElement>('chooseButton')
const ruleForm = useTemplateRef<HTMLFormElement>('ruleForm')
const dragging = ref(false)
let dragDepth = 0
let selection = 0
let activeDownload: AbortController | undefined
let lastDownloadAt = -Infinity

const isExample = computed(() => state.value.status === 'ready' && state.value.kind === 'example')
const rows = computed(() => {
  if (state.value.status !== 'ready') return []
  return state.value.preview.fields.map(field => ({
    field,
    rule: isExample.value ? exampleRule(field.column) : fileRules.value[field.column],
  }))
})
const messages = computed(() => new Map(
  [...errors.value, ...rejectedPastes.value].map(error => [controlId(error.column, error.control), error.message]),
))

onBeforeUnmount(() => {
  selection += 1
  activeDownload?.abort()
})

function invalidatePreview() {
  activeDownload?.abort()
  activeDownload = undefined
  lastDownloadAt = -Infinity
  downloadFeedback.value = { status: 'idle' }
  result.value = undefined
  errors.value = []
  announcement.value = ''
}

function resetWork() {
  invalidatePreview()
  rejectedPastes.value = []
  fileRules.value = {}
  example.value = createExcelExampleDraft()
}

function clearTemplate() {
  selection += 1
  resetWork()
  state.value = { status: 'idle' }
  chooseButton.value?.focus()
}

function useExample() {
  selection += 1
  resetWork()
  state.value = { status: 'ready', source: '内置虚构示例', kind: 'example', preview: excelImportExample }
}

async function loadFile(file: File) {
  const request = ++selection
  resetWork()
  state.value = { status: 'reading', source: file.name }

  try {
    const preview = await readExcelTemplate(file)
    if (request !== selection) return
    fileRules.value = createExcelImportRules(preview)
    state.value = { status: 'ready', source: file.name, kind: 'file', preview }
  } catch (error) {
    if (request !== selection) return
    const message = error instanceof ExcelTemplateError
      ? error.message
      : '无法读取文件。请用 Excel 另存为普通 .xlsx 后重试。'
    state.value = { status: 'failed', message }
  }
}

function onFileChange(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.item(0)
  if (!file) return
  input.value = ''
  void loadFile(file)
}

function onDragEnter(event: DragEvent) {
  if (!event.dataTransfer?.types.includes('Files')) return
  dragDepth += 1
  dragging.value = true
}

function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  dragging.value = dragDepth > 0
}

function onDrop(event: DragEvent) {
  dragDepth = 0
  dragging.value = false
  const files = event.dataTransfer?.files
  if (!files?.length) return
  if (files.length > 1) {
    selection += 1
    resetWork()
    state.value = { status: 'failed', message: '一次只能导入一个文件。请选择或拖入一份 XLSX 模板。' }
    return
  }
  const file = files.item(0)
  if (file) void loadFile(file)
}

function exampleRule(column: number): ExcelRuleDraft {
  return column === 1
    ? { kind: 'required-text' }
    : { kind: 'integer', required: true, min: example.value.min, max: example.value.max }
}

function textInputKey(column: number, control: ExampleControl) {
  if (control === 'header') return column === 1 ? 'textHeader' : 'integerHeader'
  return column === 1 ? 'textValue' : 'integerValue'
}

function controlId(column: number, control: Control) {
  return `excel-rule-${column}-${control}`
}

function errorId(column: number, control: Control) {
  return `${controlId(column, control)}-error`
}

function errorMessage(column: number, control: Control) {
  return messages.value.get(controlId(column, control))
}

function controlAttrs(column: number, control: Control) {
  const invalid = Boolean(errorMessage(column, control))
  return {
    id: controlId(column, control),
    'aria-invalid': invalid,
    'aria-describedby': invalid ? errorId(column, control) : undefined,
  }
}

function onEdit(column: number, control: Control) {
  invalidatePreview()
  rejectedPastes.value = rejectedPastes.value.filter(issue => issue.column !== column || issue.control !== control)
}

function onPaste(event: ClipboardEvent, column: number, control: Control) {
  const text = event.clipboardData?.getData('text/plain')
  if (text === undefined) return
  const input = event.currentTarget as HTMLInputElement
  const start = input.selectionStart ?? input.value.length
  const end = input.selectionEnd ?? start
  const pastedValue = input.value.slice(0, start) + text + input.value.slice(end)
  const isIdentifier = control === 'value' && column === 1 && isExample.value
  const forbidden = isIdentifier ? /\p{Cc}/u.test(pastedValue) : /[\t\r\n]/.test(pastedValue.trim())
  if (!forbidden) return

  // Text inputs may silently remove line breaks before an input event reaches Vue.
  event.preventDefault()
  onEdit(column, control)
  const message = control === 'header' ? '列名不能包含制表符或换行，请粘贴单行列名。'
    : isIdentifier ? '文本样例不能包含制表符、换行或其他控制字符。'
      : '请粘贴单行整数，不能包含制表符或换行。'
  rejectedPastes.value.push({ column, control, message })
  announcement.value = message
}

function changeRule(column: number, event: Event) {
  const kind = (event.currentTarget as HTMLSelectElement).value as ExcelRuleDraft['kind']
  fileRules.value[column] = kind === 'integer' ? { kind, required: false, min: '', max: '' } : { kind }
  invalidatePreview()
  rejectedPastes.value = rejectedPastes.value.filter(issue => issue.column !== column)
}

function changeBound(column: number, bound: RangeControl, event: Event) {
  const value = (event.currentTarget as HTMLInputElement).value
  if (isExample.value) example.value[bound] = value
  else {
    const rule = fileRules.value[column]
    if (rule.kind === 'integer') rule[bound] = value
  }
  onEdit(column, bound)
}

function changeRequired(column: number, event: Event) {
  const rule = fileRules.value[column]
  if (rule.kind === 'integer') rule.required = (event.currentTarget as HTMLInputElement).checked
  invalidatePreview()
}

async function submit() {
  const current = state.value
  if (current.status !== 'ready') return
  invalidatePreview()
  const outcome = current.kind === 'example'
    ? previewExcelImport({ source: 'example', draft: example.value })
    : previewExcelImport({ source: 'file', template: current.preview, rules: fileRules.value })
  if (!outcome.ok) errors.value = outcome.errors
  if (messages.value.size) {
    await nextTick()
    if (state.value !== current) return
    const controls = ruleForm.value?.querySelectorAll<HTMLElement>('[aria-invalid="true"]:not(:disabled)')
    const first = controls && Array.from(controls).find(control => control.getClientRects().length > 0)
    if (first) {
      announcement.value = messages.value.get(first.id) ?? ''
      first.focus()
    }
    return
  }
  if (outcome.ok) {
    result.value = outcome.preview
    announcement.value = `已预览 ${outcome.preview.cases.length} 条用例。`
    await nextTick()
    if (state.value === current && result.value) document.getElementById('excel-case-preview')?.focus()
  }
}

async function startDownload() {
  const preview = result.value
  if (!preview || activeDownload || performance.now() - lastDownloadAt < repeatClickInterval) return

  const controller = new AbortController()
  const hash = window.location.hash
  activeDownload = controller
  downloadFeedback.value = { status: 'generating' }

  // Edits and source changes cancel the task. The hash also changes before Vue unmounts the tool.
  const isCurrent = () => activeDownload === controller && !controller.signal.aborted &&
    result.value === preview && window.location.hash === hash

  let exporter: typeof import('../lib/excelImportExport') | undefined
  try {
    exporter = await import('../lib/excelImportExport')
    if (!isCurrent()) return
    const blob = await exporter.createExcelImportZip(preview, controller.signal)
    if (!isCurrent()) return

    downloadBlob(blob, exporter.excelImportZipName)
    lastDownloadAt = performance.now()
    downloadFeedback.value = {
      status: 'done', message: `已发起下载 ${exporter.excelImportZipName}。ZIP 共 ${byteFormat.format(blob.size)} 字节。`,
    }
  } catch (error) {
    if (!isCurrent()) return
    const message = exporter && error instanceof exporter.ExcelImportExportError
      ? error.message
      : '未能生成或发起下载。请点击「下载测试包 ZIP」重试。若仍失败，可刷新页面后重试。'
    downloadFeedback.value = { status: 'failed', message }
  } finally {
    if (activeDownload === controller) activeDownload = undefined
  }
}
</script>

<template>
  <div class="tool-layout">
    <section
      class="panel excel-source-panel"
      :class="{ 'excel-source-ready': state.status === 'ready' }"
      aria-labelledby="excel-template-input"
      @dragenter.prevent="onDragEnter"
      @dragover.prevent
      @dragleave="onDragLeave"
      @drop.prevent="onDrop"
    >
      <h2 id="excel-template-input" :class="{ 'excel-sr-only': state.status === 'ready' }">导入 Excel 模板</h2>
      <p v-if="state.status !== 'ready'" class="muted panel-note">使用单工作表的 XLSX 文件。第一行连续填写文本表头，第二行填写一条虚构样例。</p>

      <div class="excel-drop-area" :class="{ 'excel-drop-active': dragging }">
        <span class="excel-drop-icon" aria-hidden="true"><Upload :size="22" :stroke-width="1.8" /></span>
        <div class="excel-drop-content">
          <div v-if="state.status === 'ready'" class="excel-source-summary">
            <strong class="excel-source">{{ state.source }}</strong>
            <span class="muted excel-secondary">{{ dragging ? '松开以读取新模板' : '也可拖入新文件' }}</span>
          </div>
          <div v-else>
            <p><strong>{{ dragging ? '松开以读取模板' : '拖入 XLSX 文件' }}</strong></p>
            <p class="muted excel-secondary">文件在本机浏览器处理。</p>
          </div>
          <div class="actions excel-input-actions">
            <input ref="fileInput" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden @change="onFileChange" />
            <button ref="chooseButton" class="button" type="button" @click="fileInput?.click()">
              {{ state.status === 'idle' ? '选择 XLSX 文件' : '更换 XLSX 文件' }}
            </button>
            <button class="button button-secondary" type="button" @click="useExample">使用示例</button>
            <button v-if="state.status !== 'idle'" class="button button-secondary" type="button" @click="clearTemplate">清除文件</button>
          </div>
        </div>
      </div>

      <p class="muted excel-feedback" :class="{ 'excel-sr-only': state.status === 'ready' }" role="status">{{ state.status === 'reading' ? `正在读取 ${state.source}…` : state.status === 'ready' ? '模板已读取，可以核对下方字段。' : '' }}</p>
      <p v-if="state.status === 'failed'" class="excel-feedback excel-error" role="alert">{{ state.message }}</p>
    </section>

    <form v-if="state.status === 'ready'" ref="ruleForm" class="panel" aria-labelledby="excel-template-preview" novalidate @submit.prevent="submit">
      <div class="section-heading">
        <h2 id="excel-template-preview">模板预览</h2>
        <button v-if="isExample" class="button button-secondary button-small" type="button" @click="useExample">恢复示例</button>
      </div>
      <dl class="excel-meta">
        <div><dt>工作表</dt><dd>{{ state.preview.sheetName }}</dd></div>
        <div><dt>列数</dt><dd>{{ state.preview.fields.length }}</dd></div>
        <div><dt>样例行</dt><dd>第 {{ state.preview.sampleRow }} 行</dd></div>
      </dl>
      <p class="muted panel-note">{{ isExample ? '编辑两列的表头、样例值和整数范围。' : '给要测试的字段设置规则，其余字段将原样保留。' }}</p>

      <div class="excel-table" :class="{ 'excel-table-example': isExample }">
        <table aria-label="样例字段" role="table">
          <colgroup><col class="excel-address-column" /><col /><col class="excel-kind-column" /><col /><col class="excel-rule-column" /></colgroup>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">单元格</th><th scope="col" role="columnheader">表头</th>
              <th scope="col" role="columnheader">类型</th><th scope="col" role="columnheader">样例值</th><th scope="col" role="columnheader">规则</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr v-for="{ field, rule } in rows" :key="field.column" role="row">
              <th scope="row" role="rowheader"><code>{{ field.address }}</code></th>
              <td class="excel-header-cell" role="cell">
                <div v-if="isExample" class="field excel-input">
                  <label class="excel-sr-only" :for="controlId(field.column, 'header')">{{ field.headerAddress }} 列名</label>
                  <input v-bind="controlAttrs(field.column, 'header')" v-model="example[textInputKey(field.column, 'header')]"
                    type="text" autocomplete="off" @input="onEdit(field.column, 'header')" @paste="onPaste($event, field.column, 'header')" />
                  <span v-if="errorMessage(field.column, 'header')" :id="errorId(field.column, 'header')" class="field-error excel-field-error">{{ errorMessage(field.column, 'header') }}</span>
                </div>
                <span v-else class="excel-cell-text">{{ field.header }}</span>
              </td>
              <td class="excel-type-cell" role="cell"><span class="excel-kind" :data-kind="field.kind">{{ kindLabels[field.kind] }}</span></td>
              <td class="excel-sample-cell" role="cell">
                <div v-if="isExample" class="field excel-input">
                  <label class="excel-sr-only" :for="controlId(field.column, 'value')">{{ field.address }} 样例值</label>
                  <input v-bind="controlAttrs(field.column, 'value')" v-model="example[textInputKey(field.column, 'value')]"
                    type="text" autocomplete="off" autocapitalize="off" :spellcheck="false"
                    @input="onEdit(field.column, 'value')" @paste="onPaste($event, field.column, 'value')" />
                  <span v-if="errorMessage(field.column, 'value')" :id="errorId(field.column, 'value')" class="field-error excel-field-error">{{ errorMessage(field.column, 'value') }}</span>
                </div>
                <ExcelValue v-else :cell="field" />
              </td>
              <td class="excel-rule-cell" role="cell">
                <p v-if="isExample" class="excel-fixed-rule">{{ rule.kind === 'required-text' ? '文本必填' : '整数范围 · 必填' }}</p>
                <div v-else class="field excel-input">
                  <label class="excel-sr-only" :for="controlId(field.column, 'rule')">{{ field.address }} 字段规则</label>
                  <select v-bind="controlAttrs(field.column, 'rule')" :value="rule.kind" @change="changeRule(field.column, $event)">
                    <option v-for="option in ruleOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                  </select>
                  <span v-if="errorMessage(field.column, 'rule')" :id="errorId(field.column, 'rule')" class="field-error excel-field-error">{{ errorMessage(field.column, 'rule') }}</span>
                </div>

                <fieldset v-if="rule.kind === 'integer'" class="excel-range">
                  <legend class="excel-sr-only">{{ field.address }} 整数范围</legend>
                  <label v-if="!isExample" class="excel-required">
                    <input type="checkbox" :checked="rule.required" @change="changeRequired(field.column, $event)" />
                    <span class="excel-sr-only">{{ field.address }} </span><span>必填</span>
                  </label>
                  <p v-if="!isExample && !rule.min && !rule.max" class="muted excel-bound-help">填写业务范围，含上下限。</p>
                  <div class="excel-bounds">
                    <div v-for="bound in bounds" :key="bound.key" class="field excel-input">
                      <label :for="controlId(field.column, bound.key)"><span class="excel-sr-only">{{ field.address }} </span>{{ bound.label }}</label>
                      <input v-bind="controlAttrs(field.column, bound.key)" :value="rule[bound.key]"
                        type="text" autocomplete="off" :spellcheck="false"
                        @input="changeBound(field.column, bound.key, $event)" @paste="onPaste($event, field.column, bound.key)" />
                      <span v-if="errorMessage(field.column, bound.key)" :id="errorId(field.column, bound.key)" class="field-error excel-field-error">{{ errorMessage(field.column, bound.key) }}</span>
                    </div>
                  </div>
                </fieldset>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="actions excel-preview-actions"><button type="submit" class="button">预览用例</button></div>
    </form>
    <p role="status" class="excel-sr-only">{{ announcement }}</p>
    <ExcelCasePreview v-if="result" :preview="result" :generating="downloadFeedback.status === 'generating'"
      :download-message="downloadFeedback.status === 'done' ? downloadFeedback.message : ''"
      :download-error="downloadFeedback.status === 'failed' ? downloadFeedback.message : ''"
      @download="startDownload" />
  </div>
</template>

<style scoped>
.excel-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

.excel-drop-area {
  display: flex;
  align-items: flex-start;
  gap: 0.8rem;
  margin-top: 0.9rem;
  padding: 1rem;
  border: 1px dashed #8c9fc4;
  border-radius: 0.65rem;
  background: #f4f7fc;
}

.excel-drop-active {
  border-color: var(--accent);
  background: #eaf0ff;
}

.excel-drop-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  color: var(--accent);
  background: #eaf0ff;
  border-radius: 0.55rem;
}

.excel-drop-content {
  min-width: 0;
}

.excel-secondary, .excel-source, .excel-feedback {
  overflow-wrap: anywhere;
  font-size: var(--small-text);
}

.excel-input-actions {
  margin-top: 0.6rem;
}

.excel-feedback:not(:empty) {
  margin-top: 0.75rem;
}

.excel-source-ready {
  padding: 0.52rem 0.65rem;
}

.excel-source-ready .excel-drop-area {
  align-items: center;
  margin: 0;
  padding: 0.5rem 0.6rem;
}

.excel-source-ready .excel-drop-content {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.3rem 1rem;
}

.excel-source-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.1rem 0.6rem;
  min-width: 0;
}

.excel-source-ready .excel-input-actions {
  margin: 0;
  gap: 0.35rem;
}

.excel-source-ready .excel-input-actions .button {
  padding-inline: 0.62rem;
  font-size: 0.87rem;
}

.excel-source-ready .excel-drop-icon {
  width: 2rem;
  height: 2rem;
}

.excel-error {
  padding: 0.55rem 0.7rem;
  border: 1px solid #edc3cc;
  border-radius: 0.55rem;
  color: var(--danger);
  background: #fdf1f3;
}

.excel-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem 0.65rem;
  margin: 0.7rem 0 0;
  font-size: var(--small-text);
}

.excel-meta > div {
  display: flex;
  gap: 0.35rem;
  min-width: 0;
  padding: 0.23rem 0.48rem;
  border-radius: 0.35rem;
  background: #eef2fa;
}

.excel-meta dt {
  flex: none;
  color: var(--muted);
}

.excel-meta dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-weight: 650;
}

.excel-table {
  container-type: inline-size;
  margin-top: 0.65rem;
}

.excel-table table {
  table-layout: fixed;
  min-width: 0;
  outline: 1px solid var(--line);
  outline-offset: -1px;
  border-radius: 0.55rem;
  overflow: hidden;
}

.excel-address-column {
  width: 5rem;
}

.excel-kind-column {
  width: 6rem;
}

.excel-rule-column {
  width: 34%;
}

.excel-table :is(th, td) {
  vertical-align: top;
}

.excel-cell-text {
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.excel-header-cell {
  font-weight: 650;
}

.excel-table tbody th {
  color: var(--accent);
  overflow-wrap: anywhere;
}

.excel-table-example .excel-header-cell input {
  font-weight: 650;
}

.excel-fixed-rule,
.excel-bound-help {
  font-size: var(--small-text);
}

.excel-fixed-rule {
  font-weight: 650;
}

.excel-range {
  min-width: 0;
  margin: 0.25rem 0 0;
  padding: 0;
  border: 0;
}

.excel-required {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2rem;
  font-size: var(--small-text);
  font-weight: 650;
  cursor: pointer;
}

.excel-required input {
  width: 1.13rem;
  height: 1.13rem;
  accent-color: var(--accent);
}

.excel-bounds {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.4rem;
}

.excel-bounds label {
  font-size: var(--small-text);
  color: var(--muted);
}

.excel-bound-help {
  margin-bottom: 0.3rem;
}

.excel-kind {
  display: inline-block;
  padding: 0.08rem 0.4rem;
  border-radius: 0.3rem;
  color: #233c83;
  background: #eaf0ff;
  white-space: nowrap;
  font-size: 0.8rem;
  font-weight: 650;
}

.excel-kind[data-kind="number"] {
  color: #36586c;
  background: #e9f4f8;
}

.excel-kind[data-kind="empty"] {
  color: var(--muted);
  background: #eef2fa;
}

@media (max-width: 43rem) {
  .excel-drop-area {
    padding: 0.75rem;
    gap: 0.5rem;
  }

  .excel-drop-icon {
    width: 2rem;
    height: 2rem;
  }

  .excel-source-ready .excel-drop-icon {
    display: none;
  }

  .excel-source-ready .excel-input-actions .button {
    min-height: 2.6rem;
  }
}

@container (max-width: 41rem) {
  .excel-table table {
    display: block;
    border-radius: 0;
    outline: none;
    overflow: visible;
  }

  .excel-table :is(thead, colgroup) {
    display: none;
  }

  .excel-table tbody {
    display: grid;
    gap: 0.5rem;
  }

  .excel-table tbody tr {
    display: grid;
    grid-template-columns: minmax(2rem, auto) minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 0.32rem 0.55rem;
    min-width: 0;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--line);
    border-radius: 0.55rem;
    background: #f8fafd;
  }

  .excel-table :is(th, td) {
    display: block;
    min-width: 0;
    padding: 0;
    border: 0;
  }

  .excel-table :is(.excel-sample-cell, .excel-rule-cell) {
    grid-column: 1 / -1;
  }

  .excel-table .excel-sample-cell {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: baseline;
    gap: 0.45rem;
    font-size: var(--small-text);
  }

  .excel-sample-cell::before {
    content: '样例值';
    color: var(--muted);
  }

  .excel-table .excel-rule-cell {
    margin-top: 0.15rem;
  }

  .excel-required {
    min-height: 2.75rem;
  }
}
</style>
