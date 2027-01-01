<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'

const props = defineProps<{
  message: string
  manualText: string | null
}>()
const manualField = useTemplateRef<HTMLTextAreaElement>('manualField')

watch(() => [props.message, props.manualText], () => {
  manualField.value?.focus()
  manualField.value?.select()
}, { flush: 'post' })
</script>

<template>
  <div class="copy-feedback">
    <p role="status" :class="{ 'feedback-text': message }">{{ message }}</p>
    <label v-if="manualText !== null" class="field">
      <span>手动复制原文</span>
      <textarea ref="manualField" :value="manualText" rows="3" readonly spellcheck="false"></textarea>
    </label>
  </div>
</template>
