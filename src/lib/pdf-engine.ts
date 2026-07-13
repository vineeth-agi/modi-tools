// PDF engine — real client-side PDF operations.
// pdf-lib is isomorphic; pdfjs-dist is lazy-loaded (browser-only, uses canvas).
import { PDFDocument, degrees, rgb, StandardFonts } from "pdf-lib"

export interface OutFile {
  name: string
  bytes: Uint8Array
  type: string
}

// ---------- helpers ----------

export async function readBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer())
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "")
}

// Parse "1-3,5,8-10" against a total page count -> zero-based unique sorted indices.
export function parsePageRanges(spec: string, total: number): number[] {
  const out = new Set<number>()
  for (const partRaw of spec.split(",")) {
    const part = partRaw.trim()
    if (!part) continue
    const m = part.match(/^(\d+)\s*-\s*(\d+)$/)
    if (m) {
      let a = parseInt(m[1], 10)
      let b = parseInt(m[2], 10)
      if (a > b) [a, b] = [b, a]
      for (let p = a; p <= b; p++) if (p >= 1 && p <= total) out.add(p - 1)
    } else if (/^\d+$/.test(part)) {
      const p = parseInt(part, 10)
      if (p >= 1 && p <= total) out.add(p - 1)
    }
  }
  return [...out].sort((x, y) => x - y)
}

async function lazyPdfjs() {
  const pdfjs = await import("pdfjs-dist")
  // Worker setup for Vite — resolves the bundled worker URL.
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url"))
    .default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  return pdfjs
}

// ---------- Organize ----------

export async function merge(files: File[]): Promise<OutFile> {
  const out = await PDFDocument.create()
  for (const f of files) {
    const src = await PDFDocument.load(await readBytes(f))
    const pages = await out.copyPages(src, src.getPageIndices())
    pages.forEach((p) => out.addPage(p))
  }
  return { name: "merged.pdf", bytes: await out.save(), type: "application/pdf" }
}

export async function split(file: File, ranges: string): Promise<OutFile[]> {
  const src = await PDFDocument.load(await readBytes(file))
  const total = src.getPageCount()
  // Split on semicolons first (to separate range groups), falling back to
  // smart comma handling: "1-3, 4-10" is treated as two groups.
  const groups = ranges.includes(";")
    ? ranges.split(";").map((s) => s.trim()).filter(Boolean)
    : ranges.split(",").map((s) => s.trim()).filter(Boolean)
  const results: OutFile[] = []
  const base = baseName(file.name)
  let i = 1
  for (const g of groups) {
    const idx = parsePageRanges(g, total)
    if (!idx.length) continue
    const out = await PDFDocument.create()
    const pages = await out.copyPages(src, idx)
    pages.forEach((p) => out.addPage(p))
    results.push({ name: `${base}-pages-${g.replace(/\s+/g, "")}.pdf`, bytes: await out.save(), type: "application/pdf" })
    i++
  }
  return results
}

// Merge multiple OutFiles (e.g. split results) back into a single PDF.
export async function mergeSplitFiles(files: OutFile[]): Promise<OutFile> {
  const out = await PDFDocument.create()
  for (const f of files) {
    const src = await PDFDocument.load(f.bytes)
    const pages = await out.copyPages(src, src.getPageIndices())
    pages.forEach((p) => out.addPage(p))
  }
  return { name: "combined.pdf", bytes: await out.save(), type: "application/pdf" }
}

export async function removePages(file: File, spec: string): Promise<OutFile> {
  const src = await PDFDocument.load(await readBytes(file))
  const total = src.getPageCount()
  const remove = new Set(parsePageRanges(spec, total))
  const keep = src.getPageIndices().filter((i) => !remove.has(i))
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, keep)
  pages.forEach((p) => out.addPage(p))
  return { name: `${baseName(file.name)}-removed.pdf`, bytes: await out.save(), type: "application/pdf" }
}

export async function extractPages(file: File, spec: string): Promise<OutFile> {
  const src = await PDFDocument.load(await readBytes(file))
  const total = src.getPageCount()
  const idx = parsePageRanges(spec, total)
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, idx)
  pages.forEach((p) => out.addPage(p))
  return { name: `${baseName(file.name)}-extracted.pdf`, bytes: await out.save(), type: "application/pdf" }
}

export async function organize(file: File, order: string): Promise<OutFile> {
  const src = await PDFDocument.load(await readBytes(file))
  const total = src.getPageCount()
  // order is an explicit sequence like "3,1,2,4"
  const seq = order
    .split(",")
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => n >= 1 && n <= total)
    .map((n) => n - 1)
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, seq)
  pages.forEach((p) => out.addPage(p))
  return { name: `${baseName(file.name)}-organized.pdf`, bytes: await out.save(), type: "application/pdf" }
}

// ---------- Edit ----------

// Build a new PDF from an explicit page plan: an ordered list of source page
// indices, each with optional extra rotation. Powers the visual page manager
// (reorder / rotate / delete / extract) used by several tools.
export interface PagePlan {
  index: number // 0-based source page index
  rotate?: number // additional degrees: 0 | 90 | 180 | 270
}

export async function composePages(file: File, plan: PagePlan[], suffix = "edited"): Promise<OutFile> {
  if (!plan.length) throw new Error("No pages selected — the result would be empty.")
  const src = await PDFDocument.load(await readBytes(file))
  const total = src.getPageCount()
  const safe = plan.filter((p) => p.index >= 0 && p.index < total)
  if (!safe.length) throw new Error("No valid pages to include.")
  const out = await PDFDocument.create()
  const copied = await out.copyPages(src, safe.map((p) => p.index))
  copied.forEach((page, i) => {
    const rot = ((safe[i].rotate ?? 0) % 360 + 360) % 360
    if (rot) {
      const cur = page.getRotation().angle
      page.setRotation(degrees((cur + rot) % 360))
    }
    out.addPage(page)
  })
  return { name: `${baseName(file.name)}-${suffix}.pdf`, bytes: await out.save(), type: "application/pdf" }
}

export async function rotate(file: File, deg: number): Promise<OutFile> {
  const src = await PDFDocument.load(await readBytes(file))
  src.getPages().forEach((p) => {
    const current = p.getRotation().angle
    p.setRotation(degrees((current + deg) % 360))
  })
  return { name: `${baseName(file.name)}-rotated.pdf`, bytes: await src.save(), type: "application/pdf" }
}

export type Corner = "bottom-center" | "bottom-right" | "bottom-left" | "top-center" | "top-right" | "top-left"

export async function pageNumbers(file: File, position: Corner, startAt = 1): Promise<OutFile> {
  const src = await PDFDocument.load(await readBytes(file))
  const font = await src.embedFont(StandardFonts.Helvetica)
  const size = 11
  src.getPages().forEach((page, i) => {
    const { width, height } = page.getSize()
    const label = String(startAt + i)
    const tw = font.widthOfTextAtSize(label, size)
    const margin = 24
    let x = margin
    let y = margin
    if (position.endsWith("center")) x = width / 2 - tw / 2
    else if (position.endsWith("right")) x = width - margin - tw
    if (position.startsWith("top")) y = height - margin
    page.drawText(label, { x, y, size, font, color: rgb(0.2, 0.2, 0.2) })
  })
  return { name: `${baseName(file.name)}-numbered.pdf`, bytes: await src.save(), type: "application/pdf" }
}

export async function watermark(
  file: File,
  text: string,
  opacity = 0.3,
  angleDeg = 45,
): Promise<OutFile> {
  const src = await PDFDocument.load(await readBytes(file))
  const font = await src.embedFont(StandardFonts.HelveticaBold)
  const size = 48
  const safe = toWinAnsi(text) || "WATERMARK"
  src.getPages().forEach((page) => {
    const { width, height } = page.getSize()
    const tw = font.widthOfTextAtSize(safe, size)
    page.drawText(safe, {
      x: width / 2 - tw / 2,
      y: height / 2,
      size,
      font,
      color: rgb(0.5, 0.5, 0.5),
      opacity,
      rotate: degrees(angleDeg),
    })
  })
  return { name: `${baseName(file.name)}-watermarked.pdf`, bytes: await src.save(), type: "application/pdf" }
}

/** Keep only characters Helvetica/WinAnsi can encode (pdf-lib StandardFonts). */
function toWinAnsi(s: string): string {
  // Allow printable ASCII + common Latin-1 supplements that WinAnsi covers.
  // Drop everything else (emoji, CJK, etc.) so drawText never throws.
  return s
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

export async function crop(file: File, inset: number): Promise<OutFile> {
  const src = await PDFDocument.load(await readBytes(file))
  src.getPages().forEach((page) => {
    const { width, height } = page.getSize()
    const i = Math.min(inset, width / 2 - 1, height / 2 - 1)
    page.setCropBox(i, i, width - 2 * i, height - 2 * i)
  })
  return { name: `${baseName(file.name)}-cropped.pdf`, bytes: await src.save(), type: "application/pdf" }
}

// Crop every page to a rectangle given in ratio coords (0-1), top-left origin —
// used by the interactive drag-to-crop editor. PDF coordinates are bottom-left
// origin, so the Y is flipped here.
export async function cropToBox(
  file: File,
  box: { x: number; y: number; w: number; h: number },
): Promise<OutFile> {
  const src = await PDFDocument.load(await readBytes(file))
  src.getPages().forEach((page) => {
    const { x: ox, y: oy, width, height } = page.getMediaBox()
    const cw = Math.max(1, box.w * width)
    const ch = Math.max(1, box.h * height)
    const x = ox + box.x * width
    const y = oy + height - box.y * height - ch
    page.setCropBox(x, y, cw, ch)
  })
  return { name: `${baseName(file.name)}-cropped.pdf`, bytes: await src.save(), type: "application/pdf" }
}

// Box coordinates are ratios (0-1) relative to page width/height, top-left origin.
export interface RedactBox {
  page: number // 1-based
  x: number
  y: number
  w: number
  h: number
}

// True redaction: rasterize each page and burn opaque boxes directly into the
// pixels, then rebuild the PDF from those images. The underlying text/objects
// are gone — not just visually covered — so content cannot be recovered.
export async function redactBurn(file: File, boxes: RedactBox[], scale = 2): Promise<OutFile> {
  const doc = await getDoc(file)
  const out = await PDFDocument.create()
  for (let n = 1; n <= doc.numPages; n++) {
    const canvas = await renderPageCanvas(doc, n, scale)
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#000000"
    for (const b of boxes.filter((b) => b.page === n)) {
      ctx.fillRect(b.x * canvas.width, b.y * canvas.height, b.w * canvas.width, b.h * canvas.height)
    }
    const bytes = await canvasToBytes(canvas, "image/jpeg", 0.92)
    const jpg = await out.embedJpg(bytes)
    const page = out.addPage([canvas.width, canvas.height])
    page.drawImage(jpg, { x: 0, y: 0, width: canvas.width, height: canvas.height })
  }
  return { name: `${baseName(file.name)}-redacted.pdf`, bytes: await out.save(), type: "application/pdf" }
}

// ---------- Convert to PDF ----------

export async function imagesToPdf(files: File[]): Promise<OutFile> {
  if (!files.length) throw new Error("Add at least one image.")
  const out = await PDFDocument.create()
  for (const f of files) {
    const bytes = await readBytes(f)
    const isPng =
      f.type.includes("png") || /\.png$/i.test(f.name)
    // pdf-lib only embeds PNG/JPEG. Convert other formats (WebP/AVIF/GIF) via canvas.
    let img
    try {
      if (isPng) {
        img = await out.embedPng(bytes)
      } else if (
        f.type.includes("jpeg") ||
        f.type.includes("jpg") ||
        /\.jpe?g$/i.test(f.name)
      ) {
        img = await out.embedJpg(bytes)
      } else {
        // Fallback: rasterize through browser decode → JPEG
        const bmp = await createImageBitmap(f)
        const canvas = document.createElement("canvas")
        canvas.width = bmp.width
        canvas.height = bmp.height
        const ctx = canvas.getContext("2d")!
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(bmp, 0, 0)
        bmp.close?.()
        const jpeg = await new Promise<Uint8Array>((resolve, reject) => {
          canvas.toBlob(
            async (b) => {
              if (!b) return reject(new Error("Could not convert image to JPEG."))
              resolve(new Uint8Array(await b.arrayBuffer()))
            },
            "image/jpeg",
            0.92,
          )
        })
        img = await out.embedJpg(jpeg)
      }
    } catch (e: any) {
      throw new Error(
        `Could not embed "${f.name}". Use JPG or PNG, or convert the image first. (${e?.message || e})`,
      )
    }
    const page = out.addPage([img.width, img.height])
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height })
  }
  return { name: "images.pdf", bytes: await out.save(), type: "application/pdf" }
}

// ---------- Security ----------

export async function signWithImage(
  file: File,
  image: File,
  pageNum: number,
  xRatio = 0.6,
  yRatio = 0.1,
  scale = 0.25,
): Promise<OutFile> {
  const src = await PDFDocument.load(await readBytes(file))
  const imgBytes = await readBytes(image)
  const img = image.type.includes("png")
    ? await src.embedPng(imgBytes)
    : await src.embedJpg(imgBytes)
  const pages = src.getPages()
  const page = pages[Math.max(0, Math.min(pageNum - 1, pages.length - 1))]
  const { width, height } = page.getSize()
  const w = img.width * scale
  const h = img.height * scale
  page.drawImage(img, { x: width * xRatio, y: height * yRatio, width: w, height: h })
  return { name: `${baseName(file.name)}-signed.pdf`, bytes: await src.save(), type: "application/pdf" }
}

export async function unlock(file: File, password: string): Promise<OutFile> {
  const data = await readBytes(file)
  // Path 1: owner-restricted (no open password) — pdf-lib rebuilds losslessly,
  // preserving vector text and images while dropping the restrictions.
  try {
    const src = await PDFDocument.load(data, { ignoreEncryption: true })
    const out = await PDFDocument.create()
    const pages = await out.copyPages(src, src.getPageIndices())
    pages.forEach((p) => out.addPage(p))
    return { name: `${baseName(file.name)}-unlocked.pdf`, bytes: await out.save(), type: "application/pdf" }
  } catch {
    // Path 2: encrypted with an open/user password — pdfjs can decrypt with the
    // password, then we rebuild an unprotected PDF from the rendered pages.
    const pages = await renderPages(file, 2, "image/jpeg", 0.92, password)
    const out = await PDFDocument.create()
    for (const im of pages) {
      const jpg = await out.embedJpg(im.bytes)
      const page = out.addPage([im.width, im.height])
      page.drawImage(jpg, { x: 0, y: 0, width: im.width, height: im.height })
    }
    return { name: `${baseName(file.name)}-unlocked.pdf`, bytes: await out.save(), type: "application/pdf" }
  }
}

// ---------- Optimize ----------

export async function repair(file: File): Promise<OutFile> {
  // Re-parse leniently (tolerate invalid objects / encryption), then rebuild a
  // clean document by copying every page into a fresh PDF. This rewrites the
  // xref table and object structure, recovering many malformed files.
  const src = await PDFDocument.load(await readBytes(file), {
    ignoreEncryption: true,
    throwOnInvalidObject: false,
    updateMetadata: false,
  })
  const out = await PDFDocument.create()
  const indices = src.getPageIndices()
  const copied = await out.copyPages(src, indices)
  copied.forEach((p) => out.addPage(p))
  out.setProducer("Modi Tools — repaired")
  const bytes = await out.save({ useObjectStreams: true })
  return { name: `${baseName(file.name)}-repaired.pdf`, bytes, type: "application/pdf" }
}

// Compress with two strategies, returning whichever is smaller:
//  - lossless: re-save with object streams (keeps selectable text/vectors)
//  - aggressive: rasterize pages to JPEG (smallest, but text becomes image)
// "level" picks the rasterization quality; lossless always competes.
export async function compress(file: File, quality = 0.6, scale = 1.5): Promise<OutFile> {
  const data = await readBytes(file)
  const originalSize = data.length

  // Strategy A — lossless structural re-save.
  let lossless: Uint8Array | null = null
  try {
    const src = await PDFDocument.load(data, { ignoreEncryption: true })
    lossless = await src.save({ useObjectStreams: true, addDefaultPage: false })
  } catch {
    lossless = null
  }

  // Strategy B — rasterized re-encode.
  let raster: Uint8Array | null = null
  try {
    const images = await renderPages(file, scale, "image/jpeg", quality)
    const out = await PDFDocument.create()
    for (const im of images) {
      const jpg = await out.embedJpg(im.bytes)
      const page = out.addPage([im.width, im.height])
      page.drawImage(jpg, { x: 0, y: 0, width: im.width, height: im.height })
    }
    raster = await out.save({ useObjectStreams: true })
  } catch {
    raster = null
  }

  // Choose the smallest result that actually beats the original.
  const candidates = [lossless, raster].filter(Boolean) as Uint8Array[]
  let best = candidates.sort((a, b) => a.length - b.length)[0] ?? data
  if (best.length >= originalSize && lossless) best = lossless
  return { name: `${baseName(file.name)}-compressed.pdf`, bytes: best, type: "application/pdf" }
}

// ---------- pdfjs-backed (render + text) ----------

interface RenderedPage {
  bytes: Uint8Array
  width: number
  height: number
  index: number
}

// Open a pdfjs document from raw bytes, optionally with a decryption password.
// A fresh copy is passed because pdfjs transfers/detaches the buffer it's given.
async function getDocFromData(data: Uint8Array, password?: string) {
  const pdfjs = await lazyPdfjs()
  const copy = data.slice()
  return pdfjs.getDocument(password ? { data: copy, password } : { data: copy }).promise
}

// Open a pdfjs document, optionally with a decryption password.
async function getDoc(file: File, password?: string) {
  return getDocFromData(await readBytes(file), password)
}

// Render a single page to an offscreen canvas at the given scale.
async function renderPageCanvas(
  doc: any,
  pageNum: number,
  scale: number,
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNum)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement("canvas")
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const ctx = canvas.getContext("2d")!
  await page.render({ canvasContext: ctx, viewport, canvas }).promise
  return canvas
}

async function canvasToBytes(
  canvas: HTMLCanvasElement,
  mime: "image/jpeg" | "image/png",
  quality?: number,
): Promise<Uint8Array> {
  const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), mime, quality))
  return new Uint8Array(await blob.arrayBuffer())
}

async function renderPages(
  file: File,
  scale: number,
  mime: "image/jpeg" | "image/png",
  quality?: number,
  password?: string,
): Promise<RenderedPage[]> {
  const doc = await getDoc(file, password)
  const out: RenderedPage[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const canvas = await renderPageCanvas(doc, n, scale)
    out.push({
      bytes: await canvasToBytes(canvas, mime, quality),
      width: canvas.width,
      height: canvas.height,
      index: n,
    })
  }
  return out
}

// Expose page rasters as data URLs for interactive UIs (e.g. redaction).
export interface PagePreview {
  index: number
  dataUrl: string
  width: number
  height: number
}

export async function renderPreviews(file: File, scale = 1.5): Promise<PagePreview[]> {
  const doc = await getDoc(file)
  const out: PagePreview[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const canvas = await renderPageCanvas(doc, n, scale)
    out.push({ index: n, dataUrl: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height })
  }
  return out
}

// On-demand paged previewer. Keeps a pdfjs document open and rasterizes pages
// lazily (with a small per-page/scale cache) so large PDFs don't block on a
// full render. Accepts an input File or output bytes (e.g. a processed result),
// which lets the UI preview both uploads and results before download.
export interface PdfPreviewer {
  numPages: number
  renderPage(n: number, scale?: number): Promise<string> // PNG data URL
  destroy(): void
}

export async function openPreviewer(src: File | Uint8Array, password?: string): Promise<PdfPreviewer> {
  const data = src instanceof Uint8Array ? src : await readBytes(src)
  const doc = await getDocFromData(data, password)
  const cache = new Map<string, string>()
  return {
    numPages: doc.numPages,
    async renderPage(n: number, scale = 1.5) {
      const key = `${n}@${scale}`
      const hit = cache.get(key)
      if (hit) return hit
      const canvas = await renderPageCanvas(doc, n, scale)
      const url = canvas.toDataURL("image/png")
      cache.set(key, url)
      return url
    },
    destroy() {
      try {
        ;(doc as { destroy?: () => void }).destroy?.()
      } catch {
        /* ignore */
      }
      cache.clear()
    },
  }
}

export async function pdfToImages(
  file: File,
  format: "jpg" | "png",
  scale = 2,
): Promise<OutFile[]> {
  const mime = format === "png" ? "image/png" : "image/jpeg"
  const pages = await renderPages(file, scale, mime, format === "jpg" ? 0.92 : undefined)
  const base = baseName(file.name)
  return pages.map((p) => ({
    name: `${base}-p${p.index}.${format}`,
    bytes: p.bytes,
    type: mime,
  }))
}

// Reconstruct text per page, grouping items into visual lines by their Y
// position and joining with spaces. Returns one entry per page.
async function extractStructured(file: File, password?: string): Promise<string[][]> {
  const doc = await getDoc(file, password)
  const pages: string[][] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const content = await page.getTextContent()
    type Item = { str: string; x: number; y: number }
    const items: Item[] = content.items
      .filter((it: any) => "str" in it && it.str.trim().length)
      .map((it: any) => ({ str: it.str, x: it.transform[4], y: it.transform[5] }))
    items.sort((a, b) => b.y - a.y || a.x - b.x)
    const lines: string[] = []
    let curY: number | null = null
    let buf: Item[] = []
    const flush = () => {
      if (!buf.length) return
      buf.sort((a, b) => a.x - b.x)
      lines.push(buf.map((i) => i.str).join(" ").replace(/\s+/g, " ").trim())
      buf = []
    }
    for (const it of items) {
      if (curY === null || Math.abs(it.y - curY) <= 3) {
        buf.push(it)
        curY = curY === null ? it.y : (curY + it.y) / 2
      } else {
        flush()
        buf = [it]
        curY = it.y
      }
    }
    flush()
    pages.push(lines)
  }
  return pages
}

export async function extractText(file: File): Promise<string> {
  const pages = await extractStructured(file)
  return pages.map((lines) => lines.join("\n")).join("\n\n").trim()
}

export async function pdfToText(file: File): Promise<OutFile> {
  const text = await extractText(file)
  return {
    name: `${baseName(file.name)}.txt`,
    bytes: new TextEncoder().encode(text),
    type: "text/plain",
  }
}

// Build a Word-openable .docx that preserves page and line structure from the
// reconstructed text layout (headings stay on their own lines, pages separated).
export async function pdfToWord(file: File): Promise<OutFile> {
  const pages = await extractStructured(file)
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const paras: string[] = []
  pages.forEach((lines, pi) => {
    for (const line of lines) {
      paras.push(
        `<w:p><w:r><w:t xml:space="preserve">${esc(line)}</w:t></w:r></w:p>`,
      )
    }
    // Page break between pages (except after the last).
    if (pi < pages.length - 1) {
      paras.push(`<w:p><w:r><w:br w:type="page"/></w:r></w:p>`)
    }
  })
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras.join("")}<w:sectPr/></w:body></w:document>`
  const bytes = await buildDocx(documentXml)
  return { name: `${baseName(file.name)}.docx`, bytes, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }
}

// Build a minimal valid .docx (zip) without external deps.
async function buildDocx(documentXml: string): Promise<Uint8Array> {
  const enc = new TextEncoder()
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ),
    "_rels/.rels": enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    "word/document.xml": enc.encode(documentXml),
  }
  return zipStore(files)
}

// Minimal STORE-only (no compression) ZIP writer with CRC32.
function zipStore(files: Record<string, Uint8Array>): Uint8Array {
  const enc = new TextEncoder()
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0

  const crcTable = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      t[n] = c >>> 0
    }
    return t
  })()
  const crc32 = (buf: Uint8Array) => {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const u16 = (n: number) => new Uint8Array([n & 0xff, (n >> 8) & 0xff])
  const u32 = (n: number) =>
    new Uint8Array([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff])

  for (const [name, data] of Object.entries(files)) {
    const nameBytes = enc.encode(name)
    const crc = crc32(data)
    const local = concat([
      u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
      u32(crc), u32(data.length), u32(data.length),
      u16(nameBytes.length), u16(0), nameBytes, data,
    ])
    chunks.push(local)
    central.push(
      concat([
        u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length),
        u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0),
        u32(offset), nameBytes,
      ]),
    )
    offset += local.length
  }
  const centralBuf = concat(central)
  const end = concat([
    u32(0x06054b50), u16(0), u16(0),
    u16(central.length), u16(central.length),
    u32(centralBuf.length), u32(offset), u16(0),
  ])
  return concat([...chunks, centralBuf, end])
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

// ---------- Compare ----------

export interface DiffLine {
  type: "same" | "added" | "removed"
  text: string
}

export async function comparePdfs(a: File, b: File): Promise<DiffLine[]> {
  const [ta, tb] = await Promise.all([extractText(a), extractText(b)])
  return lineDiff(ta.split(/\n+/), tb.split(/\n+/))
}

// Simple LCS-based line diff.
function lineDiff(a: string[], b: string[]): DiffLine[] {
  const n = a.length
  const m = b.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "removed", text: a[i] })
      i++
    } else {
      out.push({ type: "added", text: b[j] })
      j++
    }
  }
  while (i < n) out.push({ type: "removed", text: a[i++] })
  while (j < m) out.push({ type: "added", text: b[j++] })
  return out.filter((l) => l.text.trim().length > 0)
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


// ---------- OCR (real image OCR via tesseract.js) ----------

export interface OcrResult {
  text: string
  searchablePdf: OutFile
}

// Rasterize each page, run Tesseract OCR, and rebuild a searchable PDF: the
// page image is placed as the visible layer, and recognized words are drawn as
// invisible (transparent) text positioned over their bounding boxes so the
// output is selectable and searchable. Also returns the plain extracted text.
export async function ocrPdf(
  file: File,
  lang = "eng",
  onProgress?: (pct: number, note: string) => void,
): Promise<OcrResult> {
  const Tesseract = await import("tesseract.js")
  const scale = 2
  const doc = await getDoc(file)
  const out = await PDFDocument.create()
  const font = await out.embedFont(StandardFonts.Helvetica)
  let allText = ""

  let currentPage = 1
  const worker = await Tesseract.createWorker(lang, 1, {
    logger: (m: any) => {
      if (m.status === "recognizing text" && onProgress) {
        const overallPct = ((currentPage - 1) + (m.progress || 0)) / doc.numPages
        onProgress(Math.round(overallPct * 100), `Recognizing page ${currentPage} of ${doc.numPages}`)
      }
    },
  })

  try {
    for (let n = 1; n <= doc.numPages; n++) {
      currentPage = n
      onProgress?.(Math.round(((n - 1) / doc.numPages) * 100), `Rendering page ${n} of ${doc.numPages}…`)
      const canvas = await renderPageCanvas(doc, n, scale)
      const dataUrl = canvas.toDataURL("image/png")
      const { data } = await worker.recognize(dataUrl)
      allText += (data.text || "").trim() + "\n\n"

      const jpg = await out.embedJpg(await canvasToBytes(canvas, "image/jpeg", 0.92))
      const page = out.addPage([canvas.width, canvas.height])
      page.drawImage(jpg, { x: 0, y: 0, width: canvas.width, height: canvas.height })

      // Draw invisible text over each recognized word (PDF origin is bottom-left).
      // Helvetica is WinAnsi-only — strip/skip glyphs that would throw and abort OCR.
      const words = (data as any).words ?? []
      for (const w of words) {
        const raw = (w.text || "").trim()
        if (!raw) continue
        const t = toWinAnsi(raw)
        if (!t) continue
        const bbox = w.bbox
        const h = Math.max(4, bbox.y1 - bbox.y0)
        const size = Math.max(4, h * 0.8)
        try {
          page.drawText(t, {
            x: bbox.x0,
            y: canvas.height - bbox.y1,
            size,
            font,
            color: rgb(0, 0, 0),
            opacity: 0, // invisible but selectable/searchable
          })
        } catch {
          // Skip words that still fail encoding rather than failing the whole job.
        }
      }
    }
  } finally {
    await worker.terminate()
  }

  return {
    text: allText.trim(),
    searchablePdf: {
      name: `${baseName(file.name)}-ocr.pdf`,
      bytes: await out.save(),
      type: "application/pdf",
    },
  }
}
