<script setup lang="ts">
import type { ExcelTemplateCellValue } from '../lib/excelTemplate'

defineProps<{ cell: ExcelTemplateCellValue; showType?: boolean }>()

const kindLabels = { text: '文本', number: '数值', empty: '空单元格' } as const
</script>

<template>
  <span class="excel-typed-value">
    <span v-if="showType" class="excel-value-kind" :data-kind="cell.kind">{{ kindLabels[cell.kind] }}</span>
    <code class="excel-cell-value">{{ cell.kind === 'empty' ? '（空单元格）' : cell.value }}</code>
    <span v-if="cell.kind === 'text' && !cell.value.trim()" class="excel-value-note muted">
      {{ cell.value.length ? '（仅空白文本）' : '（空文本）' }}
    </span>
  </span>
</template>

<style scoped>
.excel-typed-value {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.15rem 0.35rem;
  min-width: 0;
  max-width: 100%;
}

.excel-cell-value {
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.excel-value-kind {
  flex-shrink: 0;
  border-radius: 0.3rem;
  padding: 0.06rem 0.4rem;
  color: #233c83;
  background: #eaf0ff;
  white-space: nowrap;
  font-size: 0.8rem;
  font-weight: 650;
}

.excel-value-kind[data-kind='number'] {
  color: #36586c;
  background: #e9f4f8;
}

.excel-value-kind[data-kind='empty'] {
  color: var(--muted);
  background: #eef2fa;
}

.excel-value-note {
  font-size: var(--small-text);
}
</style>
