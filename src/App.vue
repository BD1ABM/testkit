<script setup lang="ts">
import { ArrowLeft, ArrowRight, Braces, CircleCheck, FileSpreadsheet, FileText, ListChecks, ShieldCheck, UserRound } from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef } from 'vue'
import ExcelImportTool from './tools/ExcelImportTool.vue'
import FileSizeTool from './tools/FileSizeTool.vue'
import IntegerBoundaryTool from './tools/IntegerBoundaryTool.vue'
import SpecialInputTool from './tools/SpecialInputTool.vue'

const iconUrl = `${import.meta.env.BASE_URL}testkit-icon.png`
const homeTitle = '软件测试工具箱'
const homeTabTitle = `TestKit · ${homeTitle}`

const tools = [
  {
    id: 'integer-boundaries',
    title: '整数边界值',
    description: '生成闭区间的边界用例和预期结果。',
    example: '18～60 → 6 条用例',
    icon: ListChecks,
    tone: 'blue',
    component: IntegerBoundaryTool,
  },
  {
    id: 'special-input',
    title: '特殊测试数据',
    description: '查找并复制空白字符、特殊文本和格式样本。',
    example: '零宽空格 U+200B',
    icon: Braces,
    tone: 'purple',
    component: SpecialInputTool,
  },
  {
    id: 'file-size',
    title: '指定大小文件生成器',
    description: '下载精确大小的 TXT 或三个上传边界文件。',
    example: '5\u00a0MiB → 5,242,880\u00a0字节',
    icon: FileText,
    tone: 'orange',
    component: FileSizeTool,
  },
  {
    id: 'excel-import',
    title: 'Excel 导入测试',
    description: '按字段规则预览用例，下载 Excel 测试包。',
    example: '示例 1 行 → 10 条用例',
    icon: FileSpreadsheet,
    tone: 'green',
    component: ExcelImportTool,
  },
]

const hash = ref(window.location.hash)
const tool = computed(() => tools.find(entry => hash.value === `#/${entry.id}`))
const pageHeading = useTemplateRef<HTMLHeadingElement>('pageHeading')

async function syncRoute() {
  hash.value = window.location.hash
  document.title = tool.value ? `${tool.value.title} · TestKit` : homeTabTitle
  await nextTick()
  window.scrollTo(0, 0)
  pageHeading.value?.focus({ preventScroll: true })
}

onMounted(() => {
  if (tool.value) document.title = `${tool.value.title} · TestKit`
  window.addEventListener('hashchange', syncRoute)
})
onUnmounted(() => window.removeEventListener('hashchange', syncRoute))
</script>

<template>
  <header class="site-header">
    <div class="site-container header-inner">
      <a class="wordmark" href="#/" aria-label="TestKit 首页">
        <img class="wordmark-icon" :src="iconUrl" alt="" />
        <span>TestKit</span>
      </a>
      <a v-if="tool" class="back-link" href="#/">
        <ArrowLeft :size="16" aria-hidden="true" /> 返回工具箱
      </a>
    </div>
  </header>

  <main class="site-container page">
    <template v-if="tool">
      <div class="page-heading">
        <h1 ref="pageHeading" tabindex="-1">{{ tool.title }}</h1>
        <p>{{ tool.description }}</p>
      </div>
      <component :is="tool.component" :key="tool.id" />
    </template>
    <template v-else>
      <div class="hero">
        <h1 ref="pageHeading" tabindex="-1">{{ homeTitle }}</h1>
        <p>快速生成测试用例、特殊数据和边界测试文件。</p>
        <ul class="hero-features" aria-label="使用特点">
          <li><CircleCheck :size="16" aria-hidden="true" /> 免费使用</li>
          <li><UserRound :size="16" aria-hidden="true" /> 无需登录</li>
          <li><ShieldCheck :size="16" aria-hidden="true" /> 数据本地处理</li>
        </ul>
      </div>
      <nav aria-label="测试工具" class="tool-grid" :class="{ 'tool-grid-three': tools.length === 3 }">
        <a v-for="entry in tools" :key="entry.id" class="tool-card" :data-tone="entry.tone" :href="`#/${entry.id}`">
          <span class="tool-icon" aria-hidden="true"><component :is="entry.icon" :size="22" :stroke-width="1.8" /></span>
          <span class="tool-card-content">
            <strong>{{ entry.title }}</strong>
            <span>{{ entry.description }}</span>
            <code>{{ entry.example }}</code>
          </span>
          <ArrowRight class="tool-arrow" :size="17" aria-hidden="true" />
        </a>
      </nav>
      <p class="privacy-note">刷新页面会清除临时输入。</p>
    </template>
  </main>
</template>
