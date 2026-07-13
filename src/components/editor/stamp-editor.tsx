"use client"

import { useEffect, useState } from "react"
import { Loader2Icon, DownloadIcon, CheckCircle2Icon, Undo2Icon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { cn } from "../../lib/utils"
import * as pdf from "../../lib/pdf-engine"
import type { PagePreview, Corner, OutFile } from "../../lib/pdf-engine"

const RENDER_SCALE = 1.4

function usePreviews(file: File) {
  const [previews, setPreviews] = useState<PagePreview[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    pdf
      .renderPreviews(file, RENDER_SCALE)
      .then((p) => !cancelled && (setPreviews(p), setLoading(false)))
      .catch((e: any) => !cancelled && (setError(e?.message ?? "Could not render PDF."), setLoading(false)))
    return () => {
      cancelled = true
    }
  }, [file])
  return { previews, loading, error }
}

function Pager({ page, count, setPage }: { page: number; count: number; setPage: (n: number) => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <Button size="icon-sm" variant="outline" onClick={() => setPage(Math.max(1, page - 1))} disabled={page <= 1}>
        <ChevronLeftIcon />
      </Button>
      <span className="font-mono text-xs text-muted-foreground">
        {page} / {count}
      </span>
      <Button size="icon-sm" variant="outline" onClick={() => setPage(Math.min(count, page + 1))} disabled={page >= count}>
        <ChevronRightIcon />
      </Button>
    </div>
  )
}

function DoneBar({ done, onAgain, label }: { done: OutFile; onAgain: () => void; label: string }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 animate-in fade-in">
      <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
        <CheckCircle2Icon className="size-4" /> {label}
      </span>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => pdf.downloadFile(done)}>
          <DownloadIcon /> {done.name}
        </Button>
        <Button size="sm" variant="outline" onClick={onAgain}>
          <Undo2Icon /> Edit again
        </Button>
      </div>
    </div>
  )
}

function Range({ label, min, max, step, value, onChange, suffix }: { label: string; min: number; max: number; step?: number; value: number; onChange: (v: number) => void; suffix?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span className="font-mono tabular-nums">{value}{suffix}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step ?? 1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-input accent-primary"
      />
    </label>
  )
}

// ---------- Watermark ----------

export function WatermarkEditor({ file }: { file: File }) {
  const { previews, loading, error } = usePreviews(file)
  const [page, setPage] = useState(1)
  const [text, setText] = useState("CONFIDENTIAL")
  const [opacity, setOpacity] = useState(30)
  const [angle, setAngle] = useState(45)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<OutFile | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const current = previews?.find((p) => p.index === page)

  async function apply() {
    setBusy(true)
    setErr(null)
    try {
      const out = await pdf.watermark(file, text || "WATERMARK", opacity / 100, angle)
      setDone(out)
    } catch (e: any) {
      setErr(e?.message ?? "Failed.")
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <Loading />
  if (error || !current) return <Failed msg={error} />

  const wPts = current.width / RENDER_SCALE
  const hPts = current.height / RENDER_SCALE

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Live preview — the watermark is stamped on every page.</p>
        <Pager page={page} count={previews!.length} setPage={setPage} />
      </div>

      <div className="relative overflow-hidden rounded-lg border border-border">
        <img src={current.dataUrl} alt={`Page ${page}`} className="block w-full" draggable={false} />
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${wPts} ${hPts}`} preserveAspectRatio="none">
          <text
            x={wPts / 2}
            y={hPts / 2}
            fontFamily="Helvetica, Arial, sans-serif"
            fontWeight="bold"
            fontSize={48}
            fill="rgb(128,128,128)"
            fillOpacity={opacity / 100}
            textAnchor="middle"
            dominantBaseline="middle"
            transform={`rotate(${-angle} ${wPts / 2} ${hPts / 2})`}
          >
            {text || "WATERMARK"}
          </text>
        </svg>
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-border/60 p-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground">Watermark text</span>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="CONFIDENTIAL" />
        </label>
        <Range label="Opacity" min={5} max={100} value={opacity} onChange={setOpacity} suffix="%" />
        <Range label="Angle" min={-90} max={90} value={angle} onChange={setAngle} suffix="°" />
      </div>

      {err && <ErrorBox msg={err} />}
      {done ? (
        <DoneBar done={done} onAgain={() => setDone(null)} label="Watermarked PDF ready" />
      ) : (
        <div className="flex justify-end">
          <Button onClick={apply} loading={busy} disabled={busy}>
            Apply watermark
          </Button>
        </div>
      )}
    </div>
  )
}

// ---------- Page numbers ----------

const POSITIONS: { value: Corner; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-center", label: "Top center" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-center", label: "Bottom center" },
  { value: "bottom-right", label: "Bottom right" },
]

export function PageNumberEditor({ file }: { file: File }) {
  const { previews, loading, error } = usePreviews(file)
  const [page, setPage] = useState(1)
  const [position, setPosition] = useState<Corner>("bottom-center")
  const [startAt, setStartAt] = useState(1)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<OutFile | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const current = previews?.find((p) => p.index === page)

  async function apply() {
    setBusy(true)
    setErr(null)
    try {
      const out = await pdf.pageNumbers(file, position, startAt)
      setDone(out)
    } catch (e: any) {
      setErr(e?.message ?? "Failed.")
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <Loading />
  if (error || !current) return <Failed msg={error} />

  const wPts = current.width / RENDER_SCALE
  const hPts = current.height / RENDER_SCALE
  const margin = 24
  const label = String(startAt + (page - 1))
  const x = position.endsWith("center") ? wPts / 2 : position.endsWith("right") ? wPts - margin : margin
  const y = position.startsWith("top") ? margin + 4 : hPts - margin
  const anchor = position.endsWith("center") ? "middle" : position.endsWith("right") ? "end" : "start"

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Live preview — numbers are stamped on every page.</p>
        <Pager page={page} count={previews!.length} setPage={setPage} />
      </div>

      <div className="relative overflow-hidden rounded-lg border border-border">
        <img src={current.dataUrl} alt={`Page ${page}`} className="block w-full" draggable={false} />
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${wPts} ${hPts}`} preserveAspectRatio="none">
          <text
            x={x}
            y={y}
            fontFamily="Helvetica, Arial, sans-serif"
            fontSize={11}
            fill="rgb(51,51,51)"
            textAnchor={anchor as any}
          >
            {label}
          </text>
        </svg>
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-border/60 p-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground">Position</span>
          <div className="grid grid-cols-3 gap-1.5">
            {POSITIONS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPosition(p.value)}
                className={cn(
                  "rounded-md border px-2 py-1.5 text-xs transition-colors",
                  position === p.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-foreground/[0.04]",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground">Start numbering at</span>
          <Input
            type="number"
            value={String(startAt)}
            onChange={(e) => setStartAt(Math.max(0, parseInt(e.target.value || "1", 10) || 1))}
            className="w-28"
          />
        </label>
      </div>

      {err && <ErrorBox msg={err} />}
      {done ? (
        <DoneBar done={done} onAgain={() => setDone(null)} label="Numbered PDF ready" />
      ) : (
        <div className="flex justify-end">
          <Button onClick={apply} loading={busy} disabled={busy}>
            Add page numbers
          </Button>
        </div>
      )}
    </div>
  )
}

function Loading() {
  return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
        <span className="animate-pulse font-medium">Rendering pages…</span>
      </div>
  )
}
function Failed({ msg }: { msg?: string | null }) {
  return <div className="py-8 text-center text-sm text-muted-foreground">{msg ?? "Could not render this PDF."}</div>
}
function ErrorBox({ msg }: { msg: string }) {
  return (
    <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive-foreground text-sm">
      {msg}
    </div>
  )
}
