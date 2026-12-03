import { lstat, open } from 'node:fs/promises'
import { basename, extname, isAbsolute } from 'node:path'

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Only call with a completed preview / preview_source result from SlidesService. */
export async function attachSlidePreview(ctx, exec, result) {
  const withoutImage = next => ({ ...result, imageAttached: false, next })
  const signal = exec?.signal
  signal?.throwIfAborted()
  const path = result?.file_path
  if (typeof path !== 'string' || !isAbsolute(path) || extname(path).toLowerCase() !== '.png') {
    return withoutImage('本次工具结果未提供可附加的 PNG 预览。')
  }
  try {
    const attachments = ctx?.get?.('attachments')
    if (!attachments?.saveImage) return withoutImage('当前宿主未提供图片附件服务，可打开 file_path 查看预览。')
    const limits = attachments.imageLimits
    if (!limits?.mediaTypes?.includes('image/png')) return withoutImage('当前宿主未启用 PNG 图片输入，可打开 file_path 查看预览。')
    const route = exec?.agent?.session?.requestHeader?.()?.config
    const provider = route?.provider ?? exec?.agent?.options?.provider
    const model = route?.model ?? exec?.agent?.options?.model
    const llm = ctx?.get?.('llm')
    if (provider == null || model == null || !llm?.resolveModelInfo) {
      return withoutImage('无法确认当前模型的图像输入能力。可在支持视觉的模型中用 read_image 打开 file_path。')
    }
    const info = await llm.resolveModelInfo(provider, model, signal)
    if (!info?.inputModalities?.includes('image')) {
      return withoutImage('当前模型未声明支持图像输入。可在支持视觉的模型中用 read_image 打开 file_path。')
    }

    const cap = Math.min(limits.maxImageBytes, limits.maxMessageImageBytes)
    if (!(cap > 0)) return withoutImage('当前宿主未提供可用的图片容量，可打开 file_path 查看预览。')
    const file = await open(path, 'r')
    let data
    try {
      const fileInfo = await file.stat()
      const pathInfo = await lstat(path)
      if (!fileInfo.isFile() || !pathInfo.isFile() || fileInfo.dev !== pathInfo.dev || fileInfo.ino !== pathInfo.ino) {
        return withoutImage('预览文件已更换，请重新生成该页预览。')
      }
      if (fileInfo.size > cap) return withoutImage('预览 PNG 超出当前宿主的单图或消息容量，可打开 file_path 查看原图。')
      data = await file.readFile({ signal })
    } finally {
      await file.close()
    }
    if (data.length > cap) return withoutImage('预览 PNG 超出当前宿主的图片容量，可打开 file_path 查看原图。')
    if (!data.subarray(0, pngSignature.length).equals(pngSignature)) return withoutImage('预览文件缺少 PNG 标识，请重新生成预览。')
    signal?.throwIfAborted()
    const image = await attachments.saveImage({ data, mediaType: 'image/png', name: basename(path) })
    signal?.throwIfAborted()
    return { ...result, imageAttached: true, image, next: '根据随结果返回的预览图检查页面内容与构图。' }
  } catch (error) {
    signal?.throwIfAborted()
    if (error?.name === 'AbortError') throw error
    return withoutImage('宿主未能提供此次预览的图片附件。请用 read_image 打开 file_path 进行视觉检查。')
  }
}

/** The DSH tool renderer is a synchronous, replayable projection of the settled JSON value. */
export function renderSlideToolResult(args, result) {
  if ((args?.action === 'preview' || args?.action === 'preview_source') && result?.imageAttached && result.image) {
    const { image, ...metadata } = result
    return [{ type: 'text', text: JSON.stringify(metadata) }, { type: 'image', attachment: image }]
  }
  return [{ type: 'text', text: JSON.stringify(result) }]
}
