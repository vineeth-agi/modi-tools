"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
  ZoomInIcon,
  ZoomOutIcon,
  FileIcon,
  FileTextIcon,
} from "lucide-react"
import { Button } from "./ui/button"
import { cn } from "../lib/utils"
import * as pdf from "../lib/pdf-engine"

// Minimal shape shared by both engines' OutFile.
export interface PreviewFile {
  name: string
  bytes: Uint8Array
  type: string
}

function isImage(type: string, name: string) {
  return type.startsWith("image/") || /\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(name)
}
function isPdf(type: string, name: string) {
  return type === "application/pdf" || /\.pdf$/i.test(name)
}
function isText(type: string, name: string) {
  return type.startsWith("text/") || /\.(txt|md|csv|json)$/i.test(name)
}

// ---------- PDF paged viewer ----------

export function PdfPreview({
  src,
  password,
  className,
}: {
  src: File | Uint8Array
  password?: string
  className?: string
}) {
  const [previewer, setPreviewer] = useState<pdf.PdfPreviewer | null>(null)
  const [numPages, setNumPages] = useState(0)
  const [page, setPage] = useState(1)
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [rendering, setRendering] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scale, setScale] = useState(1.5)

  useEffect(() => {
    let cancelled = false
    let pv: pdf.PdfPreviewer | null = null
    setLoading(true)
    setError(null)
    setPage(1)
    setUrl(null)
    pdf
      .openPreviewer(src, password)
      .then((p) => {
        if (cancelled) {
          p.destroy()
          return
        }
        pv = p
        setPreviewer(p)
        setNumPages(p.numPages)
      })
      .catch((e: any) => !cancelled && setError(e?.message ?? "Could not open this PDF."))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
      pv?.destroy()
    }
  }, [src, password])

  useEffect(() => {
    if (!previewer) return
    let cancelled = false
    setRendering(true)
    previewer
      .renderPage(page, scale)
      .then((u) => !cancelled && setUrl(u))
      .catch(() => {})
      .finally(() => !cancelled && setRendering(false))
    return () => {
      cancelled = true
    }
  }, [previewer, page, scale])

  if (loading) {
    return (
      <PreviewShell className={className}>
        <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground text-sm">
          <span className="animate-pulse font-medium">Rendering PDF…</span>
        </div>
      </PreviewShell>
    )
  }
  if (error) {
    return (
      <PreviewShell className={className}>
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">{error}</p>
      </PreviewShell>
    )
  }

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            aria-label="Previous page"
          >
            <ChevronLeftIcon />
          </Button>
          <div className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
            <input
              type="number"
              min={1}
              max={numPages}
              value={page}
              onChange={(e) => {
                const p = parseInt(e.target.value)
                if (!isNaN(p) && p >= 1 && p <= numPages) setPage(p)
              }}
              className="w-12 rounded bg-input/40 px-1 py-0.5 text-center text-foreground outline-none focus-visible:ring-1 focus-visible:ring-primary/50"
            />
            <span>/ {numPages}</span>
          </div>
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => setPage((p) => Math.min(numPages, p + 1))}
            disabled={page >= numPages}
            aria-label="Next page"
          >
            <ChevronRightIcon />
          </Button>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => setScale((s) => Math.max(0.75, +(s - 0.5).toFixed(2)))}
            disabled={scale <= 0.75}
            aria-label="Zoom out"
          >
            <ZoomOutIcon />
          </Button>
          <span className="min-w-10 text-center font-mono text-[10px] text-muted-foreground">
            {scale.toFixed(2).replace(/\.?0+$/, "")}×
          </span>
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => setScale((s) => Math.min(4, +(s + 0.5).toFixed(2)))}
            disabled={scale >= 4}
            aria-label="Zoom in"
          >
            <ZoomInIcon />
          </Button>
        </div>
      </div>
      <div className="relative flex min-h-[60vh] max-h-[75vh] w-full items-start justify-center overflow-auto rounded-xl border border-border bg-foreground/[0.02] p-3 shadow-inner">
        {url ? (
          <img src={url} alt={`Page ${page}`} className="h-auto max-w-full rounded shadow-sm" draggable={false} />
        ) : (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            <span className="animate-pulse text-sm font-medium">Rendering…</span>
          </div>
        )}
        {rendering && url && (
          <div className="absolute right-2 top-2 rounded-md bg-background/80 px-2 py-1 backdrop-blur">
            <span className="animate-pulse text-[10px] font-medium text-muted-foreground">Rendering…</span>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------- Image preview ----------

export function ImagePreview({
  src,
  alt,
  checkered,
  className,
}: {
  src: string
  alt?: string
  checkered?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex max-h-[52vh] items-center justify-center overflow-hidden rounded-lg border border-border p-3",
        className,
      )}
      style={
        checkered
          ? {
              backgroundImage:
                "linear-gradient(45deg,#80808022 25%,transparent 25%),linear-gradient(-45deg,#80808022 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#80808022 75%),linear-gradient(-45deg,transparent 75%,#80808022 75%)",
              backgroundSize: "18px 18px",
              backgroundPosition: "0 0,0 9px,9px -9px,-9px 0",
            }
          : undefined
      }
    >
      <img src={src} alt={alt ?? "preview"} className="max-h-[48vh] max-w-full object-contain" draggable={false} />
    </div>
  )
}

// Wraps a Uint8Array/Blob into an object URL for the lifetime of the component.
function useObjectUrl(bytes: Uint8Array | null, type: string): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!bytes) {
      setUrl(null)
      return
    }
    const blob = new Blob([bytes.slice()], { type })
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [bytes, type])
  return url
}

// ---------- Generic dispatchers ----------

// Preview an output file (image / pdf / text / other) before download.
export function OutputPreview({ file, className }: { file: PreviewFile; className?: string }) {
  const imageLike = isImage(file.type, file.name)
  const url = useObjectUrl(imageLike ? file.bytes : null, file.type || "image/png")

  if (imageLike) {
    return url ? (
      <ImagePreview src={url} alt={file.name} checkered={/png|webp/i.test(file.type)} className={className} />
    ) : null
  }
  if (isPdf(file.type, file.name)) {
    return <PdfPreview src={file.bytes} className={className} />
  }
  if (isText(file.type, file.name)) {
    return <TextPreview bytes={file.bytes} className={className} />
  }
  return (
    <FileCard name={file.name} sizeBytes={file.bytes.byteLength} className={className} />
  )
}

function TextPreview({ bytes, className }: { bytes: Uint8Array; className?: string }) {
  const text = useMemo(() => new TextDecoder().decode(bytes), [bytes])
  return (
    <pre
      className={cn(
        "max-h-[44vh] overflow-auto rounded-lg border border-border bg-foreground/[0.02] p-3 whitespace-pre-wrap font-mono text-xs text-muted-foreground",
        className,
      )}
    >
      {text || "(empty)"}
    </pre>
  )
}

// Preview an uploaded input file.
export function InputPreview({ file, className }: { file: File; className?: string }) {
  const imageLike = isImage(file.type, file.name)
  const [imgUrl, setImgUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!imageLike) return
    const u = URL.createObjectURL(file)
    setImgUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file, imageLike])

  if (imageLike) {
    return imgUrl ? <ImagePreview src={imgUrl} alt={file.name} className={className} /> : null
  }
  if (isPdf(file.type, file.name)) {
    return <PdfPreview src={file} className={className} />
  }
  return <FileCard name={file.name} sizeBytes={file.size} className={className} />
}

function FileCard({ name, sizeBytes, className }: { name: string; sizeBytes: number; className?: string }) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-lg border border-border bg-foreground/[0.02] px-4 py-6 text-muted-foreground",
        className,
      )}
    >
      {/\.(txt|md|csv|json|docx?|html?)$/i.test(name) ? (
        <FileTextIcon className="size-7 shrink-0 opacity-60" />
      ) : (
        <FileIcon className="size-7 shrink-0 opacity-60" />
      )}
      <div className="min-w-0">
        <p className="truncate text-sm text-foreground">{name}</p>
        <p className="font-mono text-[11px]">{(sizeBytes / 1024).toFixed(0)} KB · no inline preview</p>
      </div>
    </div>
  )
}

function PreviewShell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-lg border border-border bg-foreground/[0.02]", className)}>{children}</div>
  )
}

// Small thumbnail strip for multiple image inputs/outputs.
export function ImageThumbStrip({ files }: { files: PreviewFile[] }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {files.map((f, i) => (
        <Thumb key={i} file={f} />
      ))}
    </div>
  )
}

// Thumbnail strip for multiple uploaded image File objects.
export function FileThumbStrip({ files }: { files: File[] }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {files.map((f, i) => (
        <FileThumb key={`${f.name}-${f.size}-${i}`} file={f} />
      ))}
    </div>
  )
}

function FileThumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return (
    <div className="flex flex-col gap-1">
      <div
        className="flex aspect-square items-center justify-center overflow-hidden rounded-md border border-border"
        style={{
          backgroundImage:
            "linear-gradient(45deg,#80808022 25%,transparent 25%),linear-gradient(-45deg,#80808022 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#80808022 75%),linear-gradient(-45deg,transparent 75%,#80808022 75%)",
          backgroundSize: "14px 14px",
          backgroundPosition: "0 0,0 7px,7px -7px,-7px 0",
        }}
      >
        {url && <img src={url} alt={file.name} className="size-full object-contain" draggable={false} />}
      </div>
      <span className="truncate text-center font-mono text-[10px] text-muted-foreground">{file.name}</span>
    </div>
  )
}

function Thumb({ file }: { file: PreviewFile }) {
  const url = useObjectUrl(file.bytes, file.type || "image/png")
  return (
    <div className="flex flex-col gap-1">
      <div
        className="flex aspect-square items-center justify-center overflow-hidden rounded-md border border-border"
        style={{
          backgroundImage:
            "linear-gradient(45deg,#80808022 25%,transparent 25%),linear-gradient(-45deg,#80808022 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#80808022 75%),linear-gradient(-45deg,transparent 75%,#80808022 75%)",
          backgroundSize: "14px 14px",
          backgroundPosition: "0 0,0 7px,7px -7px,-7px 0",
        }}
      >
        {url && <img src={url} alt={file.name} className="size-full object-contain" draggable={false} />}
      </div>
      <span className="truncate text-center font-mono text-[10px] text-muted-foreground">{file.name}</span>
    </div>
  )
}
