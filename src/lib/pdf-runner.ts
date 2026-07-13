// Shared PDF tool execution dispatch — used by both the full-page editor and
// the (legacy) dialog. Pure orchestration over the pdf/office/encrypt engines.
import * as pdf from "./pdf-engine"
import type { OutFile, DiffLine } from "./pdf-engine"
import * as office from "./office-engine"
import { protectPdf } from "./encrypt"
import type { ToolDef } from "./tools"

export type Result =
  | { kind: "files"; files: OutFile[] }
  | { kind: "text"; title: string; body: string }
  | { kind: "diff"; lines: DiffLine[] }
  | { kind: "ocr"; files: OutFile[]; text: string }

export async function execute(
  tool: ToolDef,
  files: File[],
  o: Record<string, string>,
  sig: File | null,
  onProgress?: (pct: number, note: string) => void,
): Promise<Result> {
  const needsFile = tool.slug !== "html-to-pdf"
  if (needsFile && !files.length) throw new Error("Add a file first.")
  if (tool.slug === "merge" && files.length < 2) throw new Error("Merge needs at least two PDFs.")
  if (tool.slug === "compare" && files.length < 2) throw new Error("Compare needs two PDFs.")
  if (tool.slug === "sign" && !sig) throw new Error("Add a signature image first.")

  const f = files[0]
  const num = (v: string | undefined, d: number) => {
    const n = parseFloat(v ?? "")
    return Number.isFinite(n) ? n : d
  }
  switch (tool.slug) {
    case "merge":
      return { kind: "files", files: [await pdf.merge(files)] }
    case "split": {
      const out = await pdf.split(f, o.ranges || "1")
      if (!out.length) throw new Error("No pages matched those ranges. Use e.g. 1-3 or 1,2,5.")
      return { kind: "files", files: out }
    }
    case "remove-pages": {
      if (!(o.spec || "").trim()) throw new Error("Enter pages to remove (e.g. 2, 5-7).")
      return { kind: "files", files: [await pdf.removePages(f, o.spec)] }
    }
    case "extract-pages": {
      const out = await pdf.extractPages(f, o.spec || "1")
      return { kind: "files", files: [out] }
    }
    case "organize":
      return { kind: "files", files: [await pdf.organize(f, o.order || "1")] }
    case "rotate":
      return { kind: "files", files: [await pdf.rotate(f, num(o.deg, 90))] }
    case "page-numbers":
      return { kind: "files", files: [await pdf.pageNumbers(f, (o.pos as pdf.Corner) || "bottom-center")] }
    case "watermark":
      return { kind: "files", files: [await pdf.watermark(f, o.text || "WATERMARK", num(o.opacity, 0.3))] }
    case "crop":
      return { kind: "files", files: [await pdf.crop(f, num(o.inset, 24))] }
    case "compress":
      return { kind: "files", files: [await pdf.compress(f, num(o.quality, 0.6))] }
    case "repair":
      return { kind: "files", files: [await pdf.repair(f)] }
    case "jpg-to-pdf":
      if (!files.length) throw new Error("Add at least one image.")
      return { kind: "files", files: [await pdf.imagesToPdf(files)] }
    case "pdf-to-jpg":
      return { kind: "files", files: await pdf.pdfToImages(f, "jpg", num(o.scale, 2)) }
    case "pdf-to-png":
      return { kind: "files", files: await pdf.pdfToImages(f, "png", num(o.scale, 2)) }
    case "pdf-to-word":
      return { kind: "files", files: [await pdf.pdfToWord(f)] }
    case "pdf-to-text":
      return { kind: "files", files: [await pdf.pdfToText(f)] }
    case "ocr": {
      const r = await pdf.ocrPdf(f, o.lang || "eng", onProgress)
      return { kind: "ocr", files: [r.searchablePdf], text: r.text || "No text recognized." }
    }
    case "unlock":
      return { kind: "files", files: [await pdf.unlock(f, o.password || "")] }
    case "sign":
      return { kind: "files", files: [await pdf.signWithImage(f, sig as File, num(o.page, 1))] }
    case "compare":
      return { kind: "diff", lines: await pdf.comparePdfs(files[0], files[1]) }
    case "html-to-pdf":
      return { kind: "files", files: [await office.htmlToPdf({ html: o.html, file: files[0] })] }
    case "word-to-pdf":
      return { kind: "files", files: [await office.docxToPdf(f)] }
    case "ppt-to-pdf":
      return { kind: "files", files: [await office.pptxToPdf(f)] }
    case "excel-to-pdf":
      return { kind: "files", files: [await office.xlsxToPdf(f)] }
    case "protect":
      return { kind: "files", files: [await protectPdf(f, o.password || "", o.owner || undefined)] }
    // Interactive tools (redact / AI) run in their own panels — not via execute.
    case "redact":
    case "chat":
    case "summarize":
    case "translate":
      return {
        kind: "text",
        title: "Interactive tool",
        body: "This tool runs in its dedicated editor panel — use the canvas UI, not the generic Run button.",
      }
    default:
      return { kind: "text", title: "Unknown tool", body: "No handler." }
  }
}
