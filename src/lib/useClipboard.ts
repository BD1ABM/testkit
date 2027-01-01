import { ref } from 'vue'

export function useClipboard() {
  const message = ref('')
  const manualText = ref<string | null>(null)
  let request = 0

  function reset() {
    request += 1
    message.value = ''
    manualText.value = null
  }

  async function copy(text: string, successMessage = '已复制。') {
    reset()
    const currentRequest = request

    try {
      await navigator.clipboard.writeText(text)
      if (currentRequest === request) message.value = successMessage
    } catch {
      if (currentRequest !== request) return
      message.value = '无法访问剪贴板。已选中原文，请按 Ctrl+C 或 ⌘C 手动复制。'
      manualText.value = text
    }
  }

  return { copy, reset, message, manualText }
}
