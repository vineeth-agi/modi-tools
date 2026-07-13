// Shared image tool execution dispatch — used by both the full-page editor and
// the (legacy) dialog.
import * as img from "./image-engine"
import type { ImageFormat, OutFile } from "./image-engine"
import type { ImageToolDef } from "./image-tools"

export function defaultFormat(slug: string): ImageFormat {
  if (slug === "to-jpg") return "jpg"
  if (slug === "to-png") return "png"
  if (slug === "to-webp") return "webp"
  // Compress keeps source format by default (see formatFromFile).
  if (slug === "compress") return "jpg"
  return "png"
}

/** Prefer the file's own format so compress/edit don't surprise users with WebP. */
export function formatFromFile(file: File, fallback: ImageFormat = "png"): ImageFormat {
  const t = (file.type || "").toLowerCase()
  const n = file.name.toLowerCase()
  if (t.includes("jpeg") || t.includes("jpg") || /\.jpe?g$/i.test(n)) return "jpg"
  if (t.includes("webp") || n.endsWith(".webp")) return "webp"
  if (t.includes("png") || n.endsWith(".png")) return "png"
  return fallback
}

export async function runOne(
  tool: ImageToolDef,
  file: File,
  o: Record<string, string>,
  onProgress?: (note: string, pct: number) => void,
): Promise<OutFile> {
  const num = (v: string | undefined, d: number) => {
    const n = parseFloat(v ?? "")
    return Number.isFinite(n) ? n : d
  }
  // Explicit user choice wins; otherwise compress/edit preserve source format.
  const fmt =
    (o.format as ImageFormat) ||
    (tool.slug === "compress" || tool.slug === "resize" || tool.slug === "crop" ||
    tool.slug === "rotate" || tool.slug === "flip" || tool.slug === "grayscale"
      ? formatFromFile(file, defaultFormat(tool.slug))
      : defaultFormat(tool.slug))
  const q = num(o.quality, tool.slug === "compress" ? 0.7 : 0.85)

  switch (tool.slug) {
    case "compress":
      return img.compress(file, fmt, q)
    case "remove-bg":
      return img.removeBackground(file, fmt === "webp" ? "webp" : "png", onProgress)
    case "to-jpg":
      return img.convert(file, "jpg", q)
    case "to-png":
      return img.convert(file, "png", q)
    case "to-webp":
      return img.convert(file, "webp", q)
    case "resize":
      return img.resize(file, {
        width: num(o.width, 0),
        height: num(o.height, 0),
        keepAspect: (o.keep ?? "1") === "1",
        format: fmt,
        quality: q,
      })
    case "crop":
      return img.cropCenter(file, num(o.width, 0), num(o.height, 0), fmt, q)
    case "rotate":
      return img.rotate(file, num(o.deg, 90), fmt, q)
    case "flip":
      return img.flip(file, (o.dir as "horizontal" | "vertical") || "horizontal", fmt, q)
    case "grayscale":
      return img.grayscale(file, fmt, q)
    default:
      throw new Error("Unknown tool")
  }
}
