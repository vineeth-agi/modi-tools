"use client"

import { useEffect, useRef, useState } from "react"
import { DownloadIcon, Loader2Icon, Trash2Icon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { Button } from "./ui/button"
import { cn } from "../lib/utils"
import * as pdf from "../lib/pdf-engine"
import type { PagePreview, RedactBox } from "../lib/pdf-engine"

// Box drawn in ratio coordinates (0-1) relative to the page.
interface Box extends RedactBox {}

export function RedactPanel({ file }: { file: File }) {
  const [previews, setPreviews] = useState<PagePreview[] | null>(null)
  const [page, setPage] = useState(1)
  const [boxes, setBoxes] = useState<Box[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<pdf.OutFile | null>(null)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    pdf
      .renderPreviews(file, 1.5)
      .then((p) => {
        if (!cancelled) {
          setPreviews(p)
          setLoading(false)
        }
      })
      .catch(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [file])

  const current = previews?.find((p) => p.index === page)
  const pageBoxes = boxes.filter((b) => b.page === page)

  function toRatio(e: React.MouseEvent): { x: number; y: number } {
    const rect = wrapRef.current!.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    }
  }

  function onDown(e: React.MouseEvent) {
    if (done) return
    setDrag(toRatio(e))
  }
  function onMove(e: React.MouseEvent) {
    if (!drag) return
    setHover(toRatio(e))
  }
  function onUp(e: React.MouseEvent) {
    if (!drag) return
    const end = toRatio(e)
    const x = Math.min(drag.x, end.x)
    const y = Math.min(drag.y, end.y)
    const w = Math.abs(end.x - drag.x)
    const h = Math.abs(end.y - drag.y)
    if (w > 0.01 && h > 0.01) setBoxes((b) => [...b, { page, x, y, w, h }])
    setDrag(null)
    setHover(null)
  }

  async function apply() {
    setBusy(true)
    try {
      const out = await pdf.redactBurn(file, boxes, 2)
      setDone(out)
    } finally {
      setBusy(false)
    }
  }

  const live = drag && hover ? {
    x: Math.min(drag.x, hover.x),
    y: Math.min(drag.y, hover.y),
    w: Math.abs(hover.x - drag.x),
    h: Math.abs(hover.y - drag.y),
  } : null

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
      <p className="text-muted-foreground text-xs">
        Drag on the page to mark areas. On apply, those regions are burned into the page pixels — the
        underlying text is permanently destroyed, not just covered.
      </p>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button size="icon-sm" variant="outline" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
            <ChevronLeftIcon />
          </Button>
          <span className="font-mono text-xs text-muted-foreground">
            {page} / {previews!.length}
          </span>
          <Button size="icon-sm" variant="outline" onClick={() => setPage((p) => Math.min(previews!.length, p + 1))} disabled={page >= previews!.length}>
            <ChevronRightIcon />
          </Button>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] text-muted-foreground">{boxes.length} box{boxes.length === 1 ? "" : "es"}</span>
          <Button size="sm" variant="ghost" onClick={() => setBoxes((b) => b.filter((x) => x.page !== page))} disabled={!pageBoxes.length}>
            <Trash2Icon /> Clear page
          </Button>
        </div>
      </div>

      <div
        ref={wrapRef}
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        className="relative max-h-[50vh] cursor-crosshair select-none overflow-hidden rounded-lg border border-border"
      >
        <img src={current.dataUrl} alt={`Page ${page}`} className="block w-full" draggable={false} />
        {pageBoxes.map((b, i) => (
          <div
            key={i}
            className="absolute bg-black/85 ring-1 ring-red-500"
            style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
          />
        ))}
        {live && (
          <div
            className="absolute bg-black/40 ring-1 ring-red-400"
            style={{ left: `${live.x * 100}%`, top: `${live.y * 100}%`, width: `${live.w * 100}%`, height: `${live.h * 100}%` }}
          />
        )}
      </div>

      {done ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
          <span className="text-sm text-emerald-700 dark:text-emerald-400">Redacted PDF ready</span>
          <Button size="sm" onClick={() => pdf.downloadFile(done)}>
            <DownloadIcon /> {done.name}
          </Button>
        </div>
      ) : (
        <div className="flex justify-end">
          <Button onClick={apply} disabled={!boxes.length || busy} loading={busy}>
            Apply redaction ({boxes.length})
          </Button>
        </div>
      )}
    </div>
  )
}
