// Client-side Office/HTML to PDF conversions. Everything runs in the browser:
//  - HTML  : render markup in a hidden iframe, rasterize with html2canvas
//  - DOCX  : mammoth converts to HTML, then the same rasterize path
//  - XLSX  : SheetJS converts each sheet to an HTML table, then rasterize
//  - PPTX  : pptx-preview renders slides to DOM, each slide rasterized to a page
import type { OutFile } from "./pdf-engine"

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "")
}

async function readBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer())
}

// Render an HTML string into an offscreen element and paginate it into a PDF.
async function htmlStringToPdf(html: string, outName: string): Promise<OutFile> {
  const [{ jsPDF }, html2canvasMod] = await Promise.all([
    import("jspdf"),
    import("html2canvas"),
  ])
  const html2canvas = (html2canvasMod as any).default ?? html2canvasMod

  // Offscreen, fixed-width container sized to A4 at ~96dpi (794px ≈ 210mm).
  const holder = document.createElement("div")
  holder.style.cssText =
    "position:fixed;left:-10000px;top:0;width:794px;background:#ffffff;color:#111;padding:32px;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;"
  holder.innerHTML = html
  document.body.appendChild(holder)

  try {
    const canvas = await html2canvas(holder, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
      onclone: (clonedDoc: Document) => {
        const styles = clonedDoc.querySelectorAll('style, link[rel="stylesheet"]');
        styles.forEach((s) => {
          if (s.textContent?.includes("color(") || (s as HTMLLinkElement).href?.includes(".css")) {
            s.remove()
          }
        })
      }
    })
    const pdf = new jsPDF({ unit: "pt", format: "a4" })
    const pageW = pdf.internal.pageSize.getWidth()
    const pageH = pdf.internal.pageSize.getHeight()
    const imgW = pageW
    const imgH = (canvas.height * imgW) / canvas.width
    const img = canvas.toDataURL("image/jpeg", 0.92)

    let remaining = imgH
    let position = 0
    pdf.addImage(img, "JPEG", 0, position, imgW, imgH)
    remaining -= pageH
    // Add extra pages by shifting the image upward.
    while (remaining > 0) {
      position -= pageH
      pdf.addPage()
      pdf.addImage(img, "JPEG", 0, position, imgW, imgH)
      remaining -= pageH
    }
    const bytes = new Uint8Array(pdf.output("arraybuffer"))
    return { name: outName, bytes, type: "application/pdf" }
  } finally {
    holder.remove()
  }
}

export async function htmlToPdf(input: { html?: string; file?: File }): Promise<OutFile> {
  let html = input.html ?? ""
  if (input.file) html = new TextDecoder().decode(await readBytes(input.file))
  if (!html.trim()) throw new Error("Provide HTML content or an .html file.")
  // Strip scripts for safety before rendering.
  html = html.replace(/<script[\s\S]*?<\/script>/gi, "")
  const name = input.file ? `${baseName(input.file.name)}.pdf` : "page.pdf"
  return htmlStringToPdf(html, name)
}

export async function docxToPdf(file: File): Promise<OutFile> {
  const mammoth = await import("mammoth")
  const arrayBuffer = await file.arrayBuffer()
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer })
  const styled = `<div style="max-width:730px">${html}</div>`
  return htmlStringToPdf(styled, `${baseName(file.name)}.pdf`)
}

export async function xlsxToPdf(file: File): Promise<OutFile> {
  const XLSX = await import("xlsx")
  const data = await readBytes(file)
  const wb = XLSX.read(data, { type: "array" })
  const parts: string[] = []
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName]
    const table = XLSX.utils.sheet_to_html(ws, { editable: false })
    parts.push(
      `<h3 style="font-family:Arial;margin:12px 0 6px">${sheetName}</h3>` +
        table.replace(
          /<table/g,
          '<table style="border-collapse:collapse;width:100%;font-size:12px" border="1" cellpadding="4"',
        ),
    )
  }
  return htmlStringToPdf(parts.join('<div style="height:16px"></div>'), `${baseName(file.name)}.pdf`)
}

export async function pptxToPdf(file: File): Promise<OutFile> {
  const [{ jsPDF }, html2canvasMod, pptxMod] = await Promise.all([
    import("jspdf"),
    import("html2canvas"),
    import("pptx-preview"),
  ])
  const html2canvas = (html2canvasMod as any).default ?? html2canvasMod
  const init = (pptxMod as any).init

  const holder = document.createElement("div")
  holder.style.cssText = "position:fixed;left:-10000px;top:0;width:960px;background:#fff;"
  document.body.appendChild(holder)

  try {
    const previewer = init(holder, { width: 960, height: 540, mode: "list" })
    await previewer.preview(await file.arrayBuffer())
    // Give the renderer a tick to lay out slides.
    await new Promise((r) => setTimeout(r, 300))

    const slides = Array.from(
      holder.querySelectorAll<HTMLElement>(".pptx-preview-slide, .slide, [class*='slide']"),
    ).filter((el) => el.offsetWidth > 50 && el.offsetHeight > 50)

    const targets = slides.length ? slides : [holder]
    const pdf = new jsPDF({ unit: "pt", format: [960, 540], orientation: "landscape" })
    let first = true
    for (const slide of targets) {
      const canvas = await html2canvas(slide, {
        scale: 1.5,
        backgroundColor: "#ffffff",
        onclone: (clonedDoc: Document) => {
          const styles = clonedDoc.querySelectorAll('style, link[rel="stylesheet"]');
          styles.forEach((s) => {
            if (s.textContent?.includes("color(") || (s as HTMLLinkElement).href?.includes(".css")) {
              s.remove()
            }
          })
        }
      })
      if (!first) pdf.addPage([960, 540], "landscape")
      first = false
      const w = pdf.internal.pageSize.getWidth()
      const h = pdf.internal.pageSize.getHeight()
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, w, h)
    }
    const bytes = new Uint8Array(pdf.output("arraybuffer"))
    return { name: `${baseName(file.name)}.pdf`, bytes, type: "application/pdf" }
  } finally {
    holder.remove()
  }
}
