<script setup lang="ts">
import { computed, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import CopyFeedback from '../components/CopyFeedback.vue'
import { specialInputCategories, type SpecialInputCategory } from '../data/specialInputs'
import { filterSpecialInputs, specialInputEntries, type SpecialInputEntry } from '../lib/specialInputs'
import { useClipboard } from '../lib/useClipboard'

const combiningAccentId = 'combining-accent'
const categoryOptions = [{ label: '全部', value: null }, ...specialInputCategories.map(category => ({
  label: category,
  value: category,
}))]
const query = ref('')
const category = ref<SpecialInputCategory | null>(null)
const searchField = useTemplateRef<HTMLInputElement>('searchField')
const activeSampleId = ref<string | null>(null)
const { copy, reset: resetClipboard, message, manualText } = useClipboard()

const results = computed(() => filterSpecialInputs(specialInputEntries, query.value, category.value))

watch([query, category], () => {
  activeSampleId.value = null
  resetClipboard()
}, { flush: 'sync' })
onUnmounted(resetClipboard)

function clearFilters() {
  query.value = ''
  category.value = null
  searchField.value?.focus()
}

function copySample(entry: SpecialInputEntry) {
  activeSampleId.value = entry.id
  void copy(entry.raw, `已复制「${entry.name}」。`)
}
</script>

<template>
  <div class="tool-layout">
    <div class="panel sample-filters" role="search" aria-label="筛选特殊测试数据">
      <label class="field">
        <span>搜索样本</span>
        <input
          ref="searchField"
          v-model="query"
          type="search"
          name="sample-query"
          placeholder="例如 U+200B、前导零"
          autocomplete="off"
          spellcheck="false"
        />
      </label>
      <fieldset class="category-filter">
        <legend>分类</legend>
        <div class="category-options">
          <label v-for="option in categoryOptions" :key="option.label" class="category-option">
            <input v-model="category" type="radio" name="sample-category" :value="option.value" />
            {{ option.label }}
          </label>
        </div>
      </fieldset>
      <button
        class="button button-secondary clear-filters"
        type="button"
        :disabled="query === '' && category === null"
        @click="clearFilters"
      >清空筛选</button>
    </div>

    <section aria-labelledby="sample-results-heading">
      <div class="sample-results-heading">
        <h2 id="sample-results-heading">测试样本</h2>
        <p class="muted" role="status">显示 {{ results.length }} / {{ specialInputEntries.length }} 条</p>
      </div>
      <p v-if="results.length === 0" class="panel muted empty-samples">没有匹配样本</p>
      <div v-else class="sample-grid">
        <article
          v-for="entry in results"
          :key="entry.id"
          :aria-labelledby="`sample-${entry.id}`"
          class="panel sample-card"
        >
          <header class="sample-card-header">
            <div class="sample-name">
              <h3 :id="`sample-${entry.id}`">{{ entry.name }}</h3>
              <span class="sample-category">{{ entry.category }}</span>
            </div>
            <button
              class="button button-secondary"
              type="button"
              :aria-label="`复制 ${entry.name}`"
              :aria-describedby="entry.id === combiningAccentId ? 'combining-accent-paste-note' : undefined"
              @click="copySample(entry)"
            >复制</button>
          </header>

          <CopyFeedback
            :message="activeSampleId === entry.id ? message : ''"
            :manual-text="activeSampleId === entry.id ? manualText : null"
          />

          <div class="sample-value">
            <template v-if="entry.displayLabel">
              <span class="sample-placeholder">{{ entry.displayLabel }}</span>
              <code>{{ entry.codePoints.join(' ') }}</code>
            </template>
            <code v-else><bdi>{{ entry.raw }}</bdi></code>
          </div>
          <p v-if="entry.id === combiningAccentId" id="combining-accent-paste-note" class="sample-compatibility">
            原文是 <code>U+0065 U+0301</code>。粘贴到 Safari 时可能变成 <code>U+00E9</code>。测长度前，请核对目标收到的码点。
          </p>
          <p class="sample-purpose muted">{{ entry.purpose }}</p>

          <details class="sample-details">
            <summary>
              <span class="sample-details-show">查看详情</span>
              <span class="sample-details-hide">收起详情</span>
              <span class="visually-hidden">{{ entry.name }}</span>
            </summary>
            <dl class="sample-notes">
              <div>
                <dt>Unicode 码点</dt>
                <dd class="sample-codepoints"><code>{{ entry.codePoints.join(' ') }}</code></dd>
                <dd class="sample-metrics muted">
                  <span v-for="label in entry.metricLabels" :key="label">{{ label }}</span>
                </dd>
              </div>
              <div>
                <dt>观察建议</dt>
                <dd>{{ entry.observation }}</dd>
                <dd v-if="entry.id === combiningAccentId">
                  两个码点与一个码点可能看起来一样。测试粘贴时，记录目标实际收到的码点。测试输入长度时，
                  可在自动化中用 <code>String.fromCodePoint(0x0065, 0x0301)</code> 构造输入，再读取目标实际值核对码点。
                </dd>
              </div>
            </dl>
          </details>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.sample-filters {
  display: grid;
  grid-template-columns: minmax(12rem, 1fr) max-content auto;
  align-items: end;
  gap: 0.65rem 0.9rem;
}

.category-filter {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.category-filter legend {
  margin-bottom: 0.3rem;
  padding: 0;
  font-weight: 650;
}

.category-options, .sample-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.category-option {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 2.75rem;
  padding-inline: 0.65rem;
  border: 1px solid #aab9d1;
  border-radius: 0.55rem;
  background: var(--surface);
  font-size: 0.9rem;
  cursor: pointer;
}

.category-option input {
  margin: 0;
  accent-color: var(--accent);
}

.category-option:has(input:checked) {
  border-color: #7592ec;
  color: var(--accent);
  background: #eef2ff;
}

.category-option:has(input:focus-visible) {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
}

.sample-results-heading {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.4rem 1rem;
  margin-bottom: 0.6rem;
}

.sample-results-heading p {
  font-size: 0.9rem;
  font-variant-numeric: tabular-nums;
}

.sample-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(17rem, 100%), 1fr));
  align-items: start;
  gap: 0.75rem;
}

.sample-card {
  position: relative;
  padding: 0.75rem 0.9rem 0.35rem;
  overflow-wrap: anywhere;
}

.sample-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.sample-name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.45rem;
  min-width: 0;
}

.sample-name h3 {
  font-size: 1rem;
}

.sample-card-header .button {
  flex: none;
  padding-inline: 0.75rem;
}

.sample-category {
  display: inline-block;
  padding: 0.04rem 0.4rem;
  border-radius: 0.3rem;
  color: #233c83;
  background: #eef2fa;
  font-size: 0.75rem;
  font-weight: 650;
  white-space: nowrap;
}

.sample-value {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.15rem 0.55rem;
  margin-top: 0.45rem;
  padding: 0.38rem 0.55rem;
  border: 1px solid var(--line);
  border-radius: 0.6rem;
  background: var(--surface-subtle, #f4f7fc);
}

.sample-purpose {
  margin-top: 0.38rem;
  font-size: 0.875rem;
  text-wrap: pretty;
}

.sample-compatibility {
  margin-top: 0.38rem;
  color: #233c83;
  font-size: 0.875rem;
}

.sample-compatibility code {
  white-space: nowrap;
}

.sample-details {
  margin-top: 0.45rem;
  border-top: 1px solid var(--line);
}

.sample-details summary {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.25rem;
  padding: 0.15rem 0.2rem;
  border-radius: 0.3rem;
  color: var(--accent);
  font-size: 0.875rem;
  font-weight: 650;
  list-style: none;
  cursor: pointer;
}

.sample-details summary::-webkit-details-marker {
  display: none;
}

.sample-details summary::before {
  content: '';
  width: 0.42rem;
  height: 0.42rem;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(-45deg);
}

.sample-details[open] summary::before {
  transform: translateY(-0.08rem) rotate(45deg);
}

.sample-details:not([open]) .sample-details-hide,
.sample-details[open] .sample-details-show {
  display: none;
}

.sample-details summary:hover {
  color: var(--accent-hover);
  text-decoration: underline;
}

.sample-notes {
  display: grid;
  gap: 0.45rem;
  margin: 0;
  padding-bottom: 0.4rem;
  font-size: 0.875rem;
  text-wrap: pretty;
}

.sample-card dt {
  color: var(--muted);
  font-size: 0.82rem;
  font-weight: 650;
}

.sample-card dd {
  margin: 0;
}

.sample-value code, .sample-codepoints code {
  color: #233c83;
  font-size: 0.875rem;
  white-space: pre-wrap;
}

.sample-placeholder {
  color: #233c83;
  font-size: 0.875rem;
}

.sample-value .sample-placeholder + code {
  white-space: nowrap;
}

.sample-card .sample-metrics {
  gap: 0.2rem 0.65rem;
  margin-top: 0.25rem;
  font-size: 0.79rem;
}

.sample-metrics span {
  white-space: nowrap;
}

.empty-samples {
  text-align: center;
}

@media (max-width: 43rem) {
  .sample-filters {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.65rem;
  }

  .clear-filters {
    justify-self: start;
  }

  .category-option {
    padding-inline: 0.5rem;
  }

  .sample-details summary {
    min-height: 2.75rem;
  }
}
</style>
