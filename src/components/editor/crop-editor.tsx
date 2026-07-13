"use client"

import { useEffect, useRef, useState } from "react"
import { DownloadIcon, Loader2Icon, CropIcon, Maximize2Icon, CheckCircle2Icon, Undo2Icon } from "lucide-react"
import { Button } from "../ui/button"
import { cn } from "../../lib/utils"
import * as pdf from "../../lib/pdf-engine"
import * as img from "../../lib/image-engine"
import type { ImageFormat } from "../../lib/image-engine"

interface Box {
  x: number
  y: number
  w: number
  h: number
}
const FULL: Box = { x: 0, y: 0, w: 1, h: 1 }

// Shared drag-to-select crop surface drawn over an <img>. Reports the selection
// in ratio coordinates (0-1, top-left origin).
function CropSurface({
  src,
  box,
  onChange,
  alt,
}: {
  src: string
  box: Box
  onChange: (b: Box) => void
  alt: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)

  function pt(e: React.PointerEvent) {
    const r = ref.current!.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    }
  }

  const live =
    drag && hover
      ? {
          x: Math.min(drag.x, hover.x),
          y: Math.min(drag.y, hover.y),
          w: Math.abs(hover.x - drag.x),
          h: Math.abs(hover.y - drag.y),
        }
      : null
  const shown = live ?? box

  return (
    <div
      ref={ref}
      onPointerDown={(e) => {
        ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
        setDrag(pt(e))
        setHover(pt(e))
      }}
      onPointerMove={(e) => drag && setHover(pt(e))}
      onPointerUp={() => {
        if (live && live.w > 0.02 && live.h > 0.02) onChange(live)
        setDrag(null)
        setHover(null)
      }}
      className="relative max-h-[58vh] cursor-crosshair select-none overflow-hidden rounded-lg border border-border"
    >
      <img src={src} alt={alt} className="block max-h-[58vh] w-full object-contain" draggable={false} />
      {/* dim outside selection with 4 panels */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-x-0 top-0 bg-black/50" style={{ height: `${shown.y * 100}%` }} />
        <div
          className="absolute inset-x-0 bg-black/50"
          style={{ top: `${(shown.y + shown.h) * 100}%`, bottom: 0 }}
        />
        <div
          className="absolute bg-black/50"
          style={{ top: `${shown.y * 100}%`, height: `${shown.h * 100}%`, left: 0, width: `${shown.x * 100}%` }}
        />
        <div
          className="absolute bg-black/50"
          style={{
            top: `${shown.y * 100}%`,
            height: `${shown.h * 100}%`,
            left: `${(shown.x + shown.w) * 100}%`,
            right: 0,
          }}
        />
        <div
          className="absolute border-2 border-primary/90 shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
          style={{
            left: `${shown.x * 100}%`,
            top: `${shown.y * 100}%`,
            width: `${shown.w * 100}%`,
            height: `${shown.h * 100}%`,
          }}
        />
      </div>
    </div>
  )
}

function CropControls({
  box,
  onReset,
  formatSlot,
  onApply,
  busy,
}: {
  box: Box
  onReset: () => void
  formatSlot?: React.ReactNode
  onApply: () => void
  busy: boolean
}) {
  const full = box.w > 0.999 && box.h > 0.999
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={onReset} disabled={full}>
          <Maximize2Icon /> Reset to full
        </Button>
        <span className="font-mono text-[10px] text-muted-foreground">
          {Math.round(box.w * 100)}% × {Math.round(box.h * 100)}%
        </span>
      </div>
      <div className="flex items-center gap-2">
        {formatSlot}
        <Button onClick={onApply} loading={busy} disabled={busy}>
          <CropIcon /> Apply crop
        </Button>
      </div>
    </div>
  )
}

// ---------- Image crop ----------

export function ImageCropEditor({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null)
  const [box, setBox] = useState<Box>(FULL)
  const [format, setFormat] = useState<ImageFormat>("png")
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<img.OutFile | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const u = URL.createObjectURL(file)
    setUrl(u)
    setBox(FULL)
    setDone(null)
    return () => URL.revokeObjectURL(u)
  }, [file])

  async function apply() {
    setBusy(true)
    setError(null)
    try {
      const out = await img.cropToBox(file, box, format, format === "png" ? 1 : 0.9)
      setDone(out)
    } catch (e: any) {
      setError(e?.message ?? "Crop failed.")
    } finally {
      setBusy(false)
    }
  }

  if (!url) return null

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">Drag on the image to select the crop area.</p>
      <CropSurface src={url} box={box} onChange={setBox} alt={file.name} />
      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive-foreground text-sm">
          {error}
        </div>
      )}
      {done ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 animate-in fade-in">
          <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle2Icon className="size-4" /> Cropped image ready
          </span>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => img.downloadFile(done)}>
              <DownloadIcon /> {done.name}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDone(null)}>
              <Undo2Icon /> Re-crop
            </Button>
          </div>
        </div>
      ) : (
        <CropControls
          box={box}
          onReset={() => setBox(FULL)}
          onApply={apply}
          busy={busy}
          formatSlot={
            <div className="flex gap-1">
              {(["png", "jpg", "webp"] as ImageFormat[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={cn(
                    "rounded-md border px-2 py-1 text-xs transition-colors",
                    format === f
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-muted-foreground hover:bg-foreground/[0.04]",
                  )}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
          }
        />
      )}
    </div>
  )
}

// ---------- PDF crop ----------

export function PdfCropEditor({ file }: { file: File }) {
  const [previews, setPreviews] = useState<pdf.PagePreview[] | null>(null)
  const [page, setPage] = useState(1)
  const [box, setBox] = useState<Box>(FULL)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<pdf.OutFile | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    pdf
      .renderPreviews(file, 1.4)
      .then((p) => {
        if (cancelled) return
        setPreviews(p)
        setLoading(false)
      })
      .catch((e: any) => {
        if (!cancelled) {
          setError(e?.message ?? "Could not render this PDF.")
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [file])

  const current = previews?.find((p) => p.index === page)

  async function apply() {
    setBusy(true)
    setError(null)
    try {
      const out = await pdf.cropToBox(file, box)
      setDone(out)
    } catch (e: any) {
      setError(e?.message ?? "Crop failed.")
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
        <span className="animate-pulse font-medium">Rendering pages…</span>
      </div>
    )
  }
  if (!current) return <div className="py-6 text-sm text-muted-foreground">Could not render this PDF.</div>

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Drag to set the crop area — it's applied to every page.</p>
        <div className="flex items-center gap-1.5">
          <Button size="icon-sm" variant="outline" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
            ‹
          </Button>
          <span className="font-mono text-xs text-muted-foreground">
            {page} / {previews!.length}
          </span>
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => setPage((p) => Math.min(previews!.length, p + 1))}
            disabled={page >= previews!.length}
          >
            ›
          </Button>
        </div>
      </div>
      <CropSurface src={current.dataUrl} box={box} onChange={setBox} alt={`Page ${page}`} />
      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive-foreground text-sm">
          {error}
        </div>
      )}
      {done ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 animate-in fade-in">
          <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle2Icon className="size-4" /> Cropped PDF ready
          </span>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => pdf.downloadFile(done)}>
              <DownloadIcon /> {done.name}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDone(null)}>
              <Undo2Icon /> Re-crop
            </Button>
          </div>
        </div>
      ) : (
        <CropControls box={box} onReset={() => setBox(FULL)} onApply={apply} busy={busy} />
      )}
    </div>
  )
}
