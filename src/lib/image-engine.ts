// Image engine — real client-side image operations.
// Everything runs in the browser on a <canvas>; no uploads, no new heavy deps.
// Decoding uses createImageBitmap (handles JPG/PNG/WebP/AVIF/GIF input where the
// browser supports it); encoding uses canvas.toBlob (JPG/PNG/WebP output).

export interface OutFile {
  name: string
  bytes: Uint8Array
  type: string
}

export type ImageFormat = "jpg" | "png" | "webp"

const MIME: Record<ImageFormat, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "")
}

function clampQuality(q: number): number {
  if (!Number.isFinite(q)) return 0.8
  return Math.min(1, Math.max(0.05, q))
}

// ---------- core canvas helpers ----------

async function fileToBitmap(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file)
  } catch {
    // Fallback for browsers/codecs that createImageBitmap can't decode directly.
    const url = URL.createObjectURL(file)
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = () => reject(new Error("Could not decode this image."))
        el.src = url
      })
      return await createImageBitmap(img)
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas")
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

function ctx2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const c = canvas.getContext("2d")
  if (!c) throw new Error("Canvas 2D context unavailable.")
  c.imageSmoothingEnabled = true
  c.imageSmoothingQuality = "high"
  return c
}

function canvasToBytes(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error("Image encoding failed (format may be unsupported in this browser)."))
          return
        }
        resolve(new Uint8Array(await blob.arrayBuffer()))
      },
      type,
      quality,
    )
  })
}

async function encodeCanvas(
  canvas: HTMLCanvasElement,
  format: ImageFormat,
  quality: number,
  name: string,
): Promise<OutFile> {
  const type = MIME[format]
  const q = format === "png" ? undefined : clampQuality(quality)
  const bytes = await canvasToBytes(canvas, type, q)
  return { name: `${baseName(name)}.${format}`, bytes, type }
}

// ---------- metadata ----------

export interface ImageMeta {
  width: number
  height: number
  sizeBytes: number
}

export async function readMeta(file: File): Promise<ImageMeta> {
  const bmp = await fileToBitmap(file)
  const meta = { width: bmp.width, height: bmp.height, sizeBytes: file.size }
  bmp.close?.()
  return meta
}

// ---------- Optimize ----------

/** Re-encode at the same dimensions with a target quality to shrink file size. */
export async function compress(file: File, format: ImageFormat, quality: number): Promise<OutFile> {
  const bmp = await fileToBitmap(file)
  const canvas = makeCanvas(bmp.width, bmp.height)
  ctx2d(canvas).drawImage(bmp, 0, 0)
  bmp.close?.()
  return encodeCanvas(canvas, format, quality, file.name)
}

// ---------- Convert ----------

/** Convert an image to another format (jpg/png/webp). */
export async function convert(file: File, format: ImageFormat, quality: number): Promise<OutFile> {
  const bmp = await fileToBitmap(file)
  const canvas = makeCanvas(bmp.width, bmp.height)
  const c = ctx2d(canvas)
  // JPEG has no alpha — paint a white background so transparency doesn't go black.
  if (format === "jpg") {
    c.fillStyle = "#ffffff"
    c.fillRect(0, 0, canvas.width, canvas.height)
  }
  c.drawImage(bmp, 0, 0)
  bmp.close?.()
  return encodeCanvas(canvas, format, quality, file.name)
}

// ---------- Resize ----------

export interface ResizeOpts {
  width?: number
  height?: number
  keepAspect: boolean
  format: ImageFormat
  quality: number
}

/** Resize to width/height. With keepAspect, fits inside the given box. */
export async function resize(file: File, opts: ResizeOpts): Promise<OutFile> {
  const bmp = await fileToBitmap(file)
  const ow = bmp.width
  const oh = bmp.height
  let tw = opts.width && opts.width > 0 ? opts.width : 0
  let th = opts.height && opts.height > 0 ? opts.height : 0

  if (!tw && !th) {
    bmp.close?.()
    throw new Error("Enter a target width or height.")
  }

  if (opts.keepAspect) {
    const ratio = ow / oh
    if (tw && th) {
      // Fit inside the box.
      const scale = Math.min(tw / ow, th / oh)
      tw = ow * scale
      th = oh * scale
    } else if (tw) {
      th = tw / ratio
    } else {
      tw = th * ratio
    }
  } else {
    if (!tw) tw = ow
    if (!th) th = oh
  }

  const canvas = makeCanvas(tw, th)
  const c = ctx2d(canvas)
  if (opts.format === "jpg") {
    c.fillStyle = "#ffffff"
    c.fillRect(0, 0, canvas.width, canvas.height)
  }
  c.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close?.()
  return encodeCanvas(canvas, opts.format, opts.quality, file.name)
}

// ---------- Crop (center crop to width x height) ----------

export async function cropCenter(
  file: File,
  width: number,
  height: number,
  format: ImageFormat,
  quality: number,
): Promise<OutFile> {
  const bmp = await fileToBitmap(file)
  const tw = Math.min(bmp.width, width > 0 ? width : bmp.width)
  const th = Math.min(bmp.height, height > 0 ? height : bmp.height)
  const sx = Math.max(0, (bmp.width - tw) / 2)
  const sy = Math.max(0, (bmp.height - th) / 2)
  const canvas = makeCanvas(tw, th)
  const c = ctx2d(canvas)
  if (format === "jpg") {
    c.fillStyle = "#ffffff"
    c.fillRect(0, 0, canvas.width, canvas.height)
  }
  c.drawImage(bmp, sx, sy, tw, th, 0, 0, tw, th)
  bmp.close?.()
  return encodeCanvas(canvas, format, quality, file.name)
}

// Crop to a rectangle given in ratio coords (0-1), top-left origin — used by the
// interactive drag-to-crop editor.
export async function cropToBox(
  file: File,
  box: { x: number; y: number; w: number; h: number },
  format: ImageFormat,
  quality: number,
): Promise<OutFile> {
  const bmp = await fileToBitmap(file)
  const sx = Math.max(0, Math.round(box.x * bmp.width))
  const sy = Math.max(0, Math.round(box.y * bmp.height))
  const sw = Math.max(1, Math.round(box.w * bmp.width))
  const sh = Math.max(1, Math.round(box.h * bmp.height))
  const canvas = makeCanvas(sw, sh)
  const c = ctx2d(canvas)
  if (format === "jpg") {
    c.fillStyle = "#ffffff"
    c.fillRect(0, 0, sw, sh)
  }
  c.drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh)
  bmp.close?.()
  return encodeCanvas(canvas, format, quality, file.name)
}

// ---------- Rotate ----------

export async function rotate(file: File, deg: number, format: ImageFormat, quality: number): Promise<OutFile> {
  const bmp = await fileToBitmap(file)
  const angle = ((deg % 360) + 360) % 360
  const swap = angle === 90 || angle === 270
  const cw = swap ? bmp.height : bmp.width
  const ch = swap ? bmp.width : bmp.height
  const canvas = makeCanvas(cw, ch)
  const c = ctx2d(canvas)
  if (format === "jpg") {
    c.fillStyle = "#ffffff"
    c.fillRect(0, 0, canvas.width, canvas.height)
  }
  c.translate(cw / 2, ch / 2)
  c.rotate((angle * Math.PI) / 180)
  c.drawImage(bmp, -bmp.width / 2, -bmp.height / 2)
  bmp.close?.()
  return encodeCanvas(canvas, format, quality, file.name)
}

// ---------- Flip ----------

export async function flip(
  file: File,
  dir: "horizontal" | "vertical",
  format: ImageFormat,
  quality: number,
): Promise<OutFile> {
  const bmp = await fileToBitmap(file)
  const canvas = makeCanvas(bmp.width, bmp.height)
  const c = ctx2d(canvas)
  if (format === "jpg") {
    c.fillStyle = "#ffffff"
    c.fillRect(0, 0, canvas.width, canvas.height)
  }
  if (dir === "horizontal") {
    c.translate(canvas.width, 0)
    c.scale(-1, 1)
  } else {
    c.translate(0, canvas.height)
    c.scale(1, -1)
  }
  c.drawImage(bmp, 0, 0)
  bmp.close?.()
  return encodeCanvas(canvas, format, quality, file.name)
}

// ---------- Grayscale ----------

export async function grayscale(file: File, format: ImageFormat, quality: number): Promise<OutFile> {
  const bmp = await fileToBitmap(file)
  const canvas = makeCanvas(bmp.width, bmp.height)
  const c = ctx2d(canvas)
  c.drawImage(bmp, 0, 0)
  bmp.close?.()
  const img = c.getImageData(0, 0, canvas.width, canvas.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    // Rec. 601 luma.
    const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    d[i] = d[i + 1] = d[i + 2] = y
  }
  c.putImageData(img, 0, 0)
  return encodeCanvas(canvas, format, quality, file.name)
}

// ---------- Background removal (AI, runs locally) ----------

// Uses @imgly/background-removal — an ONNX model executed in the browser via
// WASM. The library is dynamically imported so its (large) model runtime is
// only fetched when this tool actually runs, never in the main bundle or SSR.
// The model weights are fetched from the library's CDN on first use, then
// cached by the browser; the image itself never leaves the device.
export async function removeBackground(
  file: File,
  format: "png" | "webp",
  onProgress?: (note: string, pct: number) => void,
): Promise<OutFile> {
  const bmp = await removeBackgroundBitmap(file, onProgress)
  const canvas = makeCanvas(bmp.width, bmp.height)
  ctx2d(canvas).drawImage(bmp, 0, 0)
  bmp.close?.()
  return encodeCanvas(canvas, format, 1, file.name)
}

// Returns the cut-out subject as a transparent ImageBitmap so it can be edited
// (recolored background, adjusted, transformed) before the user downloads it.
export async function removeBackgroundBitmap(
  file: File,
  onProgress?: (note: string, pct: number) => void,
): Promise<ImageBitmap> {
  const { removeBackground: imglyRemove } = await import("@imgly/background-removal")
  
  // To prevent the UI from hanging on large images (e.g. 4K+), we downscale the input
  // passed to the AI model. The AI model internally operates at 1024x1024 anyway.
  const origBmp = await createImageBitmap(file)
  const MAX_AI_DIM = 1024
  
  let targetFile = file
  let scaleRatio = 1
  
  if (origBmp.width > MAX_AI_DIM || origBmp.height > MAX_AI_DIM) {
    scaleRatio = Math.min(MAX_AI_DIM / origBmp.width, MAX_AI_DIM / origBmp.height)
    const smallCanvas = makeCanvas(origBmp.width * scaleRatio, origBmp.height * scaleRatio)
    const sCtx = ctx2d(smallCanvas)
    sCtx.imageSmoothingQuality = "high"
    sCtx.drawImage(origBmp, 0, 0, smallCanvas.width, smallCanvas.height)
    
    // Convert to a blob to pass to imglyRemove
    const smallBlob = await new Promise<Blob>((resolve, reject) => {
      smallCanvas.toBlob((b) => b ? resolve(b) : reject(new Error("Failed to create small blob")), "image/jpeg", 0.9)
    })
    targetFile = new File([smallBlob], "small.jpg", { type: "image/jpeg" })
  }

  // isnet_quint8 ≈ 40 MB (vs fp16 ~80 MB) — faster first load, good quality for most photos.
  // Invalid aliases like "medium" are mapped by the library, but we pass the real id.
  let blob: Blob
  try {
    blob = await imglyRemove(targetFile, {
      output: { format: "image/png" },
      model: "isnet_quint8",
      device: "cpu",
      progress: (key: string, current: number, total: number) => {
        const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0
        const note = key.startsWith("fetch") || key.includes("model") || key.includes("wasm")
          ? "Loading AI model"
          : "Removing background"
        onProgress?.(note, pct)
      },
    })
  } catch (e: any) {
    const msg = String(e?.message || e || "Background removal failed.")
    if (/fetch|network|Failed to load|loadAsBlob|CORS|timeout/i.test(msg)) {
      throw new Error(
        "Could not download the AI model (network blocked or offline). Check your connection and try again.",
      )
    }
    throw new Error(msg.length > 200 ? msg.slice(0, 200) + "…" : msg)
  }

  const smallCutout = await createImageBitmap(blob)
  
  // If we didn't scale down, just return the AI output directly.
  if (scaleRatio === 1) {
    origBmp.close?.()
    return smallCutout
  }
  
  // Otherwise, we use the small cutout as a mask on the original high-res image!
  const finalCanvas = makeCanvas(origBmp.width, origBmp.height)
  const ctx = ctx2d(finalCanvas)
  
  // 1. Draw original high-res image
  ctx.drawImage(origBmp, 0, 0)
  
  // 2. Use destination-in to mask it with the AI cutout scaled up
  ctx.globalCompositeOperation = "destination-in"
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(smallCutout, 0, 0, origBmp.width, origBmp.height)
  
  // Cleanup memory
  origBmp.close?.()
  smallCutout.close?.()
  
  // Return the high-res cutout
  const finalBlob = await new Promise<Blob>((resolve, reject) => {
    finalCanvas.toBlob((b) => b ? resolve(b) : reject(new Error("Failed to create final blob")), "image/png")
  })
  
  return createImageBitmap(finalBlob)
}

export function baseNameOf(name: string): string {
  return baseName(name)
}

// Encode an arbitrary canvas to an OutFile (used by the interactive editor).
export async function canvasToOutFile(
  canvas: HTMLCanvasElement,
  format: ImageFormat,
  quality: number,
  name: string,
): Promise<OutFile> {
  return encodeCanvas(canvas, format, quality, name)
}

// ---------- download helpers ----------

export function downloadFile(f: OutFile) {
  const blob = new Blob([f.bytes as BlobPart], { type: f.type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = f.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadAll(files: OutFile[]) {
  files.forEach((f, i) => setTimeout(() => downloadFile(f), i * 150))
}

export function fmtBytes(n: number): string {
  if (!n || n <= 0) return "0 B"
  const u = ["B", "KB", "MB", "GB"]
  let i = 0
  let v = n
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`
}
