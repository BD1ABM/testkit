export type ZipEntry = {
  name: string
  data: Uint8Array | ArrayBuffer | Blob | string
}

export async function createZip(entries: readonly ZipEntry[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()

  for (const { name, data } of entries) {
    zip.file(name, data instanceof Blob ? await data.arrayBuffer() : data)
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 1 },
  })
}

export function downloadBlob(blob: Blob, name: string): void {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)

  try {
    link.href = url
    link.download = name
    link.hidden = true
    document.body.append(link)
    link.click()
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  } finally {
    link.remove()
  }

  // The browser may start reading the URL after the click handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}
