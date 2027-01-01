<script setup lang="ts">
import { Download } from '@lucide/vue'
import type { ExcelImportPreview } from '../lib/excelImportRules'
import ExcelValue from './ExcelValue.vue'

defineProps<{ preview: ExcelImportPreview; generating: boolean; downloadMessage: string; downloadError: string }>()
defineEmits<{ download: [] }>()

function preventRepeatEnter(event: KeyboardEvent) {
  if (event.repeat) event.preventDefault()
}
</script>

<template>
  <section class="panel" aria-labelledby="excel-case-preview">
    <div class="section-heading excel-results-heading">
      <h2 id="excel-case-preview" tabindex="-1">用例预览</h2>
      <dl class="excel-case-stats" aria-label="用例统计">
        <div><dt>总数</dt><dd>{{ preview.cases.length }}</dd></div>
        <div><dt>应通过</dt><dd>{{ preview.acceptedCount }}</dd></div>
        <div><dt>应拒绝</dt><dd>{{ preview.rejectedCount }}</dd></div>
      </dl>
    </div>
    <p class="muted panel-note">预期只依据你设置的规则。逐条导入前请恢复相同初始数据，避免同一工号触发查重。</p>
    <div class="excel-export">
      <div class="excel-export-actions">
        <button type="button" class="button" :aria-disabled="generating" aria-describedby="excel-export-contents"
          @keydown.enter="preventRepeatEnter" @click="$emit('download')">
          <Download :size="17" aria-hidden="true" /> 下载测试包 ZIP
        </button>
        <p id="excel-export-contents">{{ preview.cases.length }} 份测试文件 + 1 份执行清单</p>
      </div>
      <p class="muted excel-export-status" role="status">{{ generating ? '正在生成测试包…' : downloadMessage }}</p>
      <p v-if="downloadError" class="excel-export-error" role="alert">{{ downloadError }}</p>
      <p class="muted panel-note">测试文件保留单表、表头和一行数据。请先用虚构数据在测试环境核对兼容性。</p>
    </div>
    <p v-if="preview.singlePointFields.length" class="excel-point-note">
      <span v-for="field in preview.singlePointFields" :key="field.column">
        {{ field.address }} {{ field.header }} 的上下限相同，区间内没有可选小数。
      </span>
    </p>

    <ol class="excel-cases" aria-label="预览用例" role="list">
      <li v-for="item in preview.cases" :key="item.id" :data-case-id="item.id" class="excel-case">
        <div class="excel-case-title">
          <code class="excel-case-id">{{ item.id }}</code>
          <span v-if="item.change" class="excel-case-target">
            <code class="excel-case-address">{{ item.change.address }}</code>
            <strong class="excel-case-field">{{ item.change.header }}</strong>
          </span>
          <span class="excel-case-scenario">{{ item.scenario }}</span>
          <span class="expected excel-case-outcome" :class="item.accepted ? 'expected-pass' : 'expected-reject'">
            {{ item.accepted ? '应通过' : '应拒绝' }}
          </span>
        </div>

        <div v-if="item.change" class="excel-case-diff">
          <div class="excel-case-before">
            <span class="muted">原值</span><ExcelValue :cell="item.change.original" show-type />
          </div>
          <span class="excel-case-arrow" aria-hidden="true">→</span>
          <div class="excel-case-after">
            <span class="muted">新值</span><ExcelValue :cell="item.change.newValue" show-type />
          </div>
        </div>

        <p class="excel-case-reason">{{ item.reason }}</p>
        <p v-if="item.positions.length" class="excel-case-positions muted">位置 {{ item.positions.join('、') }}</p>
        <template v-if="item.kind === 'baseline'">
          <ul v-if="preview.baselineMatches.length" class="excel-baseline-matches" aria-label="基准命中的位置">
            <li v-for="match in preview.baselineMatches" :key="match.column" class="excel-case-positions">
              <code>{{ match.address }}</code> {{ match.header }} · {{ match.positions.join('、') }}
            </li>
          </ul>
          <details class="excel-baseline">
            <summary>核对完整基准行</summary>
            <ul class="excel-baseline-fields" aria-label="基准行字段" role="list">
              <li v-for="field in preview.baseline.fields" :key="field.column">
                <code class="excel-case-address">{{ field.address }}</code>
                <strong class="excel-case-field">{{ field.header }}</strong>
                <ExcelValue :cell="field" show-type />
              </li>
            </ul>
          </details>
        </template>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.excel-results-heading {
  align-items: center;
}

.excel-export {
  margin-top: 0.65rem;
  padding: 0.65rem 0.78rem;
  border: 1px solid var(--line);
  border-radius: 0.55rem;
  background: #f4f7fc;
  overflow-wrap: anywhere;
}

.excel-export-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem 0.7rem;
  font-size: var(--small-text);
  font-weight: 650;
}

.excel-export-actions .button {
  gap: 0.43rem;
}

.excel-export-status,
.excel-export-error {
  font-size: var(--small-text);
}

.excel-export-status:not(:empty),
.excel-export-error {
  margin-top: 0.45rem;
}

.excel-export-error {
  color: var(--danger);
}

.excel-case-stats,
.excel-case-stats > div,
.excel-case-title,
.excel-case-target,
.excel-case-diff,
.excel-case-before,
.excel-case-after {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  min-width: 0;
  gap: 0.25rem 0.55rem;
}

.excel-case-stats {
  margin: 0;
  font-size: var(--small-text);
}

.excel-case-stats > div {
  padding: 0.2rem 0.55rem;
  border-radius: 0.35rem;
  background: #eef2fa;
}

.excel-case-stats dd {
  margin: 0;
  font-weight: 700;
}

.excel-point-note {
  margin-top: 0.65rem;
  font-size: var(--small-text);
  color: var(--accent);
  overflow-wrap: anywhere;
}

.excel-point-note span {
  display: block;
}

.excel-cases {
  display: grid;
  gap: 0.55rem;
  list-style: none;
  margin: 0.85rem 0 0;
  padding: 0;
}

.excel-case {
  min-width: 0;
  padding: 0.67rem 0.8rem;
  border: 1px solid var(--line);
  border-radius: 0.55rem;
  background: #f8fafd;
  overflow-wrap: anywhere;
}

.excel-case-id,
.excel-case-address {
  color: var(--accent);
  font-weight: 700;
}

.excel-case-field {
  white-space: pre-wrap;
}

.excel-case-outcome {
  margin-inline-start: auto;
}

.excel-case-scenario,
.excel-case-diff,
.excel-case-reason,
.excel-case-positions,
.excel-baseline {
  font-size: var(--small-text);
}

.excel-case-diff,
.excel-case-reason,
.excel-case-positions,
.excel-baseline {
  margin-top: 0.27rem;
}

.excel-case-scenario,
.excel-case-arrow {
  color: var(--muted);
}

.excel-baseline-matches {
  padding-inline-start: 1.15rem;
  margin: 0.35rem 0;
}

.excel-baseline summary {
  width: fit-content;
  padding: 0.37rem 0;
  color: var(--accent);
  font-weight: 650;
  cursor: pointer;
}

.excel-baseline-fields {
  display: grid;
  gap: 0.35rem;
  list-style: none;
  margin: 0.25rem 0 0;
  padding: 0;
}

.excel-baseline-fields li {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 0.55rem;
  align-items: baseline;
}
</style>
