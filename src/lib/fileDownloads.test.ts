import JSZip from 'jszip'
import { afterEach, expect, test, vi } from 'vitest'
import { createZip, downloadBlob } from './fileDownloads'

test('生成 ZIP，保留零字节文件、共享数组中的切片及文件夹内的数据', async () => {
  const sharedBytes = Uint8Array.of(0x00, 0x41, 0x42, 0xff)
  const blob = await createZip([
    { name: 'empty.txt', data: new Uint8Array(0) },
    { name: 'slice.txt', data: sharedBytes.subarray(1, 3) },
    { name: 'cases/sample.bin', data: new Blob([Uint8Array.of(0xff)]) },
  ])

  expect(blob.type).toBe('application/zip')
  const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true })
  expect(Object.values(zip.files).filter(file => !file.dir).map(file => file.name))
    .toEqual(['empty.txt', 'slice.txt', 'cases/sample.bin'])
  expect(await zip.file('empty.txt')?.async('uint8array')).toEqual(new Uint8Array(0))
  expect(await zip.file('slice.txt')?.async('uint8array')).toEqual(Uint8Array.of(0x41, 0x42))
  expect(await zip.file('cases/sample.bin')?.async('uint8array')).toEqual(Uint8Array.of(0xff))
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function stubDownload() {
  const link = { href: '', download: '', hidden: false, click: vi.fn(), remove: vi.fn() }
  const append = vi.fn()
  vi.stubGlobal('document', { createElement: () => link, body: { append } })
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:testkit/download')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.useFakeTimers()
  return { link, append, create, revoke }
}

test('发起下载后移除临时链接，延迟释放对象 URL', () => {
  const { link, append, create, revoke } = stubDownload()
  const blob = new Blob(['A'])

  downloadBlob(blob, 'limit-1B.txt')

  expect(create).toHaveBeenCalledWith(blob)
  expect(link).toMatchObject({ href: 'blob:testkit/download', download: 'limit-1B.txt', hidden: true })
  expect(append).toHaveBeenCalledWith(link)
  expect(append).toHaveBeenCalledBefore(link.click)
  expect(link.click).toHaveBeenCalledBefore(link.remove)
  expect(revoke).not.toHaveBeenCalled()
  vi.runOnlyPendingTimers()
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:testkit/download')
})

test('发起下载抛出错误时仍移除链接并直接释放对象 URL', () => {
  const { link, revoke } = stubDownload()
  const failure = new Error('download failed')
  link.click.mockImplementationOnce(() => { throw failure })

  expect(() => downloadBlob(new Blob(['A']), 'limit-1B.txt')).toThrow(failure)

  expect(link.remove).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:testkit/download')
  expect(vi.getTimerCount()).toBe(0)
})
