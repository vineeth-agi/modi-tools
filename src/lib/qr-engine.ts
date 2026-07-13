// QR engine — fully client-side QR code generation via the `qrcode` library.
// Builds the encoded payload for several content types, renders to a canvas
// (with optional center logo) for PNG export, and to an SVG string for vector
// export. Nothing is uploaded; everything runs in the browser.
import QRCode from "qrcode"

export type QrErrorLevel = "L" | "M" | "Q" | "H"

export interface QrStyle {
  fg: string
  bg: string
  level: QrErrorLevel
  margin: number
  size: number
}

export interface OutFile {
  name: string
  bytes: Uint8Array
  type: string
}

// ---------- payload builders ----------

// Escape special characters for WIFI / MECARD style payloads.
function esc(s: string): string {
  return s.replace(/([\\;,:"])/g, "\\$1")
}

export function buildWifi(opts: { ssid: string; password: string; encryption: string; hidden: boolean }): string {
  const enc = opts.encryption === "nopass" ? "nopass" : opts.encryption
  const pass = opts.encryption === "nopass" ? "" : esc(opts.password)
  return `WIFI:T:${enc};S:${esc(opts.ssid)};P:${pass};H:${opts.hidden ? "true" : "false"};;`
}

export function buildVCard(o: {
  first: string
  last: string
  org: string
  title: string
  phone: string
  email: string
  url: string
}): string {
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${o.last};${o.first}`,
    `FN:${`${o.first} ${o.last}`.trim()}`,
    o.org ? `ORG:${o.org}` : "",
    o.title ? `TITLE:${o.title}` : "",
    o.phone ? `TEL;TYPE=CELL:${o.phone}` : "",
    o.email ? `EMAIL:${o.email}` : "",
    o.url ? `URL:${o.url}` : "",
    "END:VCARD",
  ]
  return lines.filter(Boolean).join("\n")
}

export function buildEmail(o: { to: string; subject: string; body: string }): string {
  const params = new URLSearchParams()
  if (o.subject) params.set("subject", o.subject)
  if (o.body) params.set("body", o.body)
  const q = params.toString()
  return `mailto:${o.to}${q ? `?${q}` : ""}`
}

export function buildSms(o: { number: string; message: string }): string {
  return `SMSTO:${o.number}:${o.message}`
}

export function buildPhone(number: string): string {
  return `tel:${number}`
}

// ---------- rendering ----------

function qrOptions(style: QrStyle) {
  return {
    errorCorrectionLevel: style.level,
    margin: style.margin,
    width: style.size,
    color: { dark: style.fg, light: style.bg },
  }
}

/** Render a QR code to a canvas, optionally overlaying a center logo. */
export async function renderCanvas(text: string, style: QrStyle, logo?: HTMLImageElement | null): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas")
  await QRCode.toCanvas(canvas, text || " ", qrOptions(style))
  if (logo) {
    const ctx = canvas.getContext("2d")
    if (ctx) {
      const size = canvas.width
      const box = Math.round(size * 0.22)
      const pad = Math.round(box * 0.12)
      const x = (size - box) / 2
      const y = (size - box) / 2
      // White rounded plate so the logo stays scannable.
      ctx.fillStyle = style.bg || "#ffffff"
      roundRect(ctx, x - pad, y - pad, box + pad * 2, box + pad * 2, Math.round(box * 0.18))
      ctx.fill()
      // Contain the logo within the box.
      const ratio = Math.min(box / logo.width, box / logo.height)
      const lw = logo.width * ratio
      const lh = logo.height * ratio
      ctx.drawImage(logo, (size - lw) / 2, (size - lh) / 2, lw, lh)
    }
  }
  return canvas
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export async function toSvgString(text: string, style: QrStyle): Promise<string> {
  return QRCode.toString(text || " ", {
    type: "svg",
    errorCorrectionLevel: style.level,
    margin: style.margin,
    width: style.size,
    color: { dark: style.fg, light: style.bg },
  })
}

function canvasToBytes(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error("Image encoding failed."))
          return
        }
        resolve(new Uint8Array(await blob.arrayBuffer()))
      },
      type,
      quality,
    )
  })
}

export async function pngFromCanvas(canvas: HTMLCanvasElement, name: string): Promise<OutFile> {
  const bytes = await canvasToBytes(canvas, "image/png")
  return { name: `${name}.png`, bytes, type: "image/png" }
}

export function svgFile(svg: string, name: string): OutFile {
  return { name: `${name}.svg`, bytes: new TextEncoder().encode(svg), type: "image/svg+xml" }
}

// ---------- helpers ----------

export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      resolve(img)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error("Could not load the logo image."))
    }
    img.src = url
  })
}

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

export function safeName(s: string, fallback = "qr-code"): string {
  const t = (s || "").trim().replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60)
  return t || fallback
}
