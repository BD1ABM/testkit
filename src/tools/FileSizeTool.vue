<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { createZip, downloadBlob } from '../lib/fileDownloads'
import {
  createAsciiTextBytes,
  fileSizeUnits,
  getBoundaryFiles,
  maxFileSizeBytes,
  parseFileSize,
  type FileSizeUnit,
} from '../lib/fileSize'

type DownloadKind = 'TXT' | 'ZIP'

const example = { amount: '5', unit: 'MiB' } as const
const downloadLabels = { TXT: '下载单个 TXT', ZIP: '下载 ZIP（3 个文件）' } as const
const repeatClickInterval = 400
const formatNumber = new Intl.NumberFormat('zh-CN')
const amount = ref<string>(example.amount)
const unit = ref<FileSizeUnit>(example.unit)
const amountField = useTemplateRef<HTMLInputElement>('amountField')
const busy = ref<DownloadKind | null>(null)
const downloadMessage = ref('')
const downloadError = ref('')
let lastDownloadAt: Partial<Record<DownloadKind, number>> = {}
let active = true

const size = computed(() => parseFileSize(amount.value, unit.value))
const boundaryFiles = computed(() => size.value.ok ? getBoundaryFiles(size.value.bytes) : [])
const statusMessage = computed(() => busy.value ? `正在生成 ${busy.value}…` : downloadMessage.value)

function formatBytes(bytes: number) {
  return `${formatNumber.format(bytes)}\u00a0字节`
}

function clearDownloadFeedback() {
  downloadMessage.value = ''
  downloadError.value = ''
  lastDownloadAt = {}
}

watch([amount, unit], clearDownloadFeedback, { flush: 'sync' })
onBeforeUnmount(() => { active = false })

function restoreExample() {
  amount.value = example.amount
  unit.value = example.unit
  clearDownloadFeedback()
}

function preventRepeatEnter(event: KeyboardEvent) {
  if (event.repeat && !event.isComposing) event.preventDefault()
}

async function startDownload(kind: DownloadKind) {
  // Block repeat actions without removing the download controls from the tab order.
  if (busy.value) return

  const currentSize = size.value
  if (!currentSize.ok) {
    amountField.value?.focus()
    return
  }

  const previousDownloadAt = lastDownloadAt[kind]
  if (previousDownloadAt !== undefined && performance.now() - previousDownloadAt < repeatClickInterval) return

  const limit = currentSize.bytes
  busy.value = kind
  downloadMessage.value = ''
  downloadError.value = ''

  try {
    if (kind === 'TXT') {
      const name = `limit-${limit}B.txt`
      const blob = new Blob([createAsciiTextBytes(limit)], { type: 'text/plain;charset=us-ascii' })
      downloadBlob(blob, name)
      downloadMessage.value = `已发起下载 ${name}。`
    } else {
      const name = `testkit-boundaries-${limit}B.zip`
      // The files share one backing array with different lengths.
      const content = createAsciiTextBytes(limit + 1)
      const entries = boundaryFiles.value.map(file => ({ name: file.name, data: content.subarray(0, file.bytes) }))
      const blob = await createZip(entries)
      if (!active) return
      downloadBlob(blob, name)
      downloadMessage.value = `已发起下载 ${name}。ZIP 大小 ${formatBytes(blob.size)}。`
    }
    lastDownloadAt[kind] = performance.now()
  } catch {
    if (active) downloadError.value = `${kind} 生成或下载失败，请点击「${downloadLabels[kind]}」重试。`
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <form class="tool-layout" autocomplete="off" novalidate @submit.prevent="startDownload('TXT')">
    <section class="panel" aria-labelledby="file-size-config">
      <div class="section-heading">
        <h2 id="file-size-config">大小配置</h2>
        <button class="button button-secondary" type="button" :disabled="busy !== null" @click="restoreExample">恢复示例</button>
      </div>
      <div class="form-grid">
        <div class="field">
          <label for="file-size-amount">文件大小</label>
          <input
            id="file-size-amount"
            ref="amountField"
            v-model="amount"
            name="file-size"
            type="text"
            inputmode="numeric"
            required
            spellcheck="false"
            :disabled="busy !== null"
            :aria-invalid="size.ok ? undefined : 'true'"
            :aria-describedby="size.ok ? 'file-size-cap' : 'file-size-error file-size-cap'"
            @keydown.enter="preventRepeatEnter"
          />
          <span v-if="!size.ok" id="file-size-error" class="field-error">{{ size.message }}</span>
        </div>
        <div class="field">
          <label for="file-size-unit">单位</label>
          <select id="file-size-unit" v-model="unit" name="unit" :disabled="busy !== null" aria-describedby="file-size-units-help">
            <option v-for="option in fileSizeUnits" :key="option" :value="option">{{ option }}</option>
          </select>
        </div>
      </div>
      <p id="file-size-cap" class="muted panel-note">上限 {{ formatBytes(maxFileSizeBytes) }}。</p>
      <p id="file-size-units-help" class="muted file-size-units">
        <span>1 MB = {{ formatBytes(1_000_000) }}</span>
        <span>1 MiB = {{ formatBytes(1_048_576) }}</span>
      </p>
    </section>

    <section class="panel" aria-labelledby="file-boundaries-heading">
      <div class="section-heading">
        <div>
          <h2 id="file-boundaries-heading">边界文件预览</h2>
          <p v-if="size.ok">
            上传上限 <strong class="quantity">{{ formatNumber.format(Number(amount)) }}&nbsp;{{ unit }}</strong>
            <span class="quantity">（{{ formatBytes(size.bytes) }}）</span>
          </p>
          <p v-else>输入有效大小后可预览文件。</p>
        </div>
        <div class="actions preview-actions">
          <button class="button button-secondary" type="submit" :aria-disabled="busy ? 'true' : undefined"
            @keydown.enter="preventRepeatEnter">{{ downloadLabels.TXT }}</button>
          <button class="button" type="button" :aria-disabled="busy ? 'true' : undefined"
            @keydown.enter="preventRepeatEnter" @click="startDownload('ZIP')">{{ downloadLabels.ZIP }}</button>
        </div>
      </div>

      <p class="muted download-status" role="status">{{ statusMessage }}</p>
      <p v-if="downloadError" class="field-error download-status" role="alert">{{ downloadError }}</p>

      <template v-if="size.ok">
        <ul class="file-preview" aria-label="三个边界文件">
          <li v-for="file in boundaryFiles" :key="file.id" class="file-preview-card">
            <h3><code>{{ file.name }}</code></h3>
            <p class="file-preview-size">
              <strong>{{ formatBytes(file.bytes) }}</strong>
              <span class="expected" :class="file.accepted ? 'expected-pass' : 'expected-reject'">
                {{ file.accepted ? '应通过' : '应拒绝' }}
              </span>
            </p>
            <p class="muted">{{ file.purpose }}</p>
            <p v-if="file.bytes === 0" class="muted">空文件另有校验规则的系统需单独确认。</p>
          </li>
        </ul>
        <p class="muted panel-note">预览为解压后大小。预期仅按字节数判断。有格式限制时，请用允许的格式验证。</p>
      </template>
    </section>
  </form>
</template>

<style scoped>
.file-size-units {
  display: flex;
  flex-wrap: wrap;
  gap: 0.15rem 0.75rem;
  margin-top: 0.2rem;
  font-size: var(--small-text);
}

.file-size-units span,
.quantity {
  white-space: nowrap;
}

.preview-actions {
  margin-top: 0;
}

.preview-actions .button {
  padding-inline: 0.75rem;
  white-space: nowrap;
}

.download-status:not(:empty) {
  margin-top: 0.7rem;
  overflow-wrap: anywhere;
}

.file-preview {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr));
  gap: 0.75rem;
  margin: 1rem 0 0;
  padding: 0;
  list-style: none;
}

.file-preview-card {
  min-width: 0;
  padding: 0.85rem;
  border: 1px solid var(--line);
  border-radius: 0.65rem;
  background: #f4f7fc;
  overflow-wrap: anywhere;
}

.file-preview-card h3 {
  color: #233c83;
  font-size: 0.94rem;
}

.file-preview-card p + p {
  margin-top: 0.35rem;
}

.file-preview-size {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem 0.6rem;
  margin-top: 0.45rem;
  font-variant-numeric: tabular-nums;
}

.file-preview-card .muted {
  font-size: var(--small-text);
}
</style>
