// PDF tool catalog — metadata for the /pdf hub page.
// Each tool maps to a runner key handled by the tool dialog.

export type ToolCategory =
  | "Organize"
  | "Optimize"
  | "Convert to PDF"
  | "Convert from PDF"
  | "Edit"
  | "Security"
  | "Intelligence"

export type ToolStatus = "ready" | "partial" | "needs-key" | "byok"

export interface ToolDef {
  slug: string
  title: string
  blurb: string
  category: ToolCategory
  status: ToolStatus
  icon: string // lucide icon name
  accept: string // file input accept attr
  multiple?: boolean
}

export const CATEGORIES: ToolCategory[] = [
  "Organize",
  "Optimize",
  "Convert to PDF",
  "Convert from PDF",
  "Edit",
  "Security",
  "Intelligence",
]

export const TOOLS: ToolDef[] = [
  // Organize
  { slug: "merge", title: "Merge PDF", blurb: "Combine multiple PDFs into one in the order you want.", category: "Organize", status: "ready", icon: "Combine", accept: "application/pdf", multiple: true },
  { slug: "split", title: "Split PDF", blurb: "Split one PDF into separate files by page ranges.", category: "Organize", status: "ready", icon: "Scissors", accept: "application/pdf" },
  { slug: "remove-pages", title: "Remove pages", blurb: "Delete the pages you don't need from a PDF.", category: "Organize", status: "ready", icon: "FileMinus", accept: "application/pdf" },
  { slug: "extract-pages", title: "Extract pages", blurb: "Pull selected pages out into a new PDF.", category: "Organize", status: "ready", icon: "FilePlus", accept: "application/pdf" },
  { slug: "organize", title: "Organize pages", blurb: "Reorder pages with a custom sequence.", category: "Organize", status: "ready", icon: "LayoutGrid", accept: "application/pdf" },

  // Optimize
  { slug: "compress", title: "Compress PDF", blurb: "Shrink file size — lossless re-save or aggressive rasterize, whichever is smaller.", category: "Optimize", status: "ready", icon: "Minimize2", accept: "application/pdf" },
  { slug: "repair", title: "Repair PDF", blurb: "Re-parse and rebuild a damaged PDF structure.", category: "Optimize", status: "ready", icon: "Wrench", accept: "application/pdf" },
  { slug: "ocr", title: "OCR PDF", blurb: "Recognize text in scans and build a searchable PDF (on-device).", category: "Optimize", status: "ready", icon: "ScanText", accept: "application/pdf" },

  // Convert to PDF
  { slug: "jpg-to-pdf", title: "JPG to PDF", blurb: "Convert JPG/PNG images into a single PDF.", category: "Convert to PDF", status: "ready", icon: "Image", accept: "image/jpeg,image/png", multiple: true },
  { slug: "word-to-pdf", title: "Word to PDF", blurb: "Convert DOCX to a PDF (raster pages) in your browser.", category: "Convert to PDF", status: "ready", icon: "FileText", accept: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  { slug: "ppt-to-pdf", title: "PowerPoint to PDF", blurb: "Convert PPTX slides to a PDF (raster pages) in your browser.", category: "Convert to PDF", status: "ready", icon: "Presentation", accept: ".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  { slug: "excel-to-pdf", title: "Excel to PDF", blurb: "Convert XLS/XLSX sheets to a PDF (raster tables) in your browser.", category: "Convert to PDF", status: "ready", icon: "Sheet", accept: ".xls,.xlsx" },
  { slug: "html-to-pdf", title: "HTML to PDF", blurb: "Convert pasted HTML or an .html file to PDF in your browser.", category: "Convert to PDF", status: "ready", icon: "Globe", accept: ".html,.htm" },

  // Convert from PDF
  { slug: "pdf-to-jpg", title: "PDF to JPG", blurb: "Render every page to a JPG image.", category: "Convert from PDF", status: "ready", icon: "FileImage", accept: "application/pdf" },
  { slug: "pdf-to-png", title: "PDF to PNG", blurb: "Render every page to a PNG image.", category: "Convert from PDF", status: "ready", icon: "FileImage", accept: "application/pdf" },
  { slug: "pdf-to-word", title: "PDF to Word", blurb: "Extract text into a simple DOCX (lines & page breaks; not full layout).", category: "Convert from PDF", status: "ready", icon: "FileText", accept: "application/pdf" },
  { slug: "pdf-to-text", title: "PDF to Text", blurb: "Extract all text content to a .txt file.", category: "Convert from PDF", status: "ready", icon: "FileType", accept: "application/pdf" },

  // Edit
  { slug: "rotate", title: "Rotate PDF", blurb: "Rotate all pages 90/180/270 degrees.", category: "Edit", status: "ready", icon: "RotateCw", accept: "application/pdf" },
  { slug: "page-numbers", title: "Page numbers", blurb: "Stamp page numbers with position options.", category: "Edit", status: "ready", icon: "Hash", accept: "application/pdf" },
  { slug: "watermark", title: "Watermark", blurb: "Overlay text watermark with opacity and angle.", category: "Edit", status: "ready", icon: "Stamp", accept: "application/pdf" },
  { slug: "crop", title: "Crop PDF", blurb: "Trim margins by a uniform inset.", category: "Edit", status: "ready", icon: "Crop", accept: "application/pdf" },
  { slug: "redact", title: "Redact PDF", blurb: "Draw boxes to permanently destroy content under them.", category: "Edit", status: "ready", icon: "SquareDashedBottom", accept: "application/pdf" },

  // Security
  { slug: "unlock", title: "Unlock PDF", blurb: "Remove restrictions, or decrypt password-protected PDFs with the password.", category: "Security", status: "ready", icon: "Unlock", accept: "application/pdf" },
  { slug: "protect", title: "Protect PDF", blurb: "Encrypt a PDF with a password (AES-256, in your browser).", category: "Security", status: "ready", icon: "Lock", accept: "application/pdf" },
  { slug: "sign", title: "Sign PDF", blurb: "Stamp a signature image onto a page (image stamp, not a digital certificate).", category: "Security", status: "ready", icon: "PenTool", accept: "application/pdf" },
  { slug: "compare", title: "Compare PDF", blurb: "Line-diff the extracted text of two PDFs (not a visual page compare).", category: "Security", status: "ready", icon: "GitCompare", accept: "application/pdf", multiple: true },

  // Intelligence
  { slug: "chat", title: "Chat with PDF", blurb: "Ask questions about your PDF with Gemini (your key, in-browser).", category: "Intelligence", status: "byok", icon: "MessagesSquare", accept: "application/pdf" },
  { slug: "summarize", title: "Summarize PDF", blurb: "Generate a concise summary with Gemini (your key, in-browser).", category: "Intelligence", status: "byok", icon: "Sparkles", accept: "application/pdf" },
  { slug: "translate", title: "Translate PDF", blurb: "Translate the text with Gemini (your key, in-browser).", category: "Intelligence", status: "byok", icon: "Languages", accept: "application/pdf" },
]

export function toolsByCategory(category: ToolCategory): ToolDef[] {
  return TOOLS.filter((t) => t.category === category)
}

export function findTool(slug: string): ToolDef | undefined {
  return TOOLS.find((t) => t.slug === slug)
}
