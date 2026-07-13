"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  DownloadIcon,
  Loader2Icon,
  RotateCcwIcon,
  RotateCwIcon,
  FlipHorizontal2Icon,
  FlipVertical2Icon,
  RefreshCwIcon,
  EraserIcon,
  BrushIcon,
} from "lucide-react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { cn } from "../lib/utils"
import * as img from "../lib/image-engine"
import type { ImageFormat } from "../lib/image-engine"
import { BgRemoveEditor } from "./editor/bg-remove-editor"

type BgMode = "transparent" | "color"

const COLOR_PRESETS = ["#ffffff", "#000000", "#f1f5f9", "#1e293b", "#2563eb", "#16a34a", "#dc2626", "#f59e0b", "#db2777"]

const DEFAULTS = {
  bgMode: "transparent" as BgMode,
  bgColor: "#ffffff",
  brightness: 100,
  contrast: 100,
  saturation: 100,
  blur: 0,
  grayscale: false,
  rotation: 0,
  flipH: false,
  flipV: false,
  format: "png" as ImageFormat,
  quality: 0.92,
}

export function BgRemovePanel({ file }: { file: File }) {
  const [cutout, setCutout] = useState<ImageBitmap | null>(null)
  const [originalBmp, setOriginalBmp] = useState<ImageBitmap | null>(null)
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState<{ note: string; pct: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [isEditingMask, setIsEditingMask] = useState(false)

  // editor state
  const [bgMode, setBgMode] = useState<BgMode>(DEFAULTS.bgMode)
  const [bgColor, setBgColor] = useState(DEFAULTS.bgColor)
  const [brightness, setBrightness] = useState(DEFAULTS.brightness)
  const [contrast, setContrast] = useState(DEFAULTS.contrast)
  const [saturation, setSaturation] = useState(DEFAULTS.saturation)
  const [blur, setBlur] = useState(DEFAULTS.blur)
  const [grayscale, setGrayscale] = useState(DEFAULTS.grayscale)
  const [rotation, setRotation] = useState(DEFAULTS.rotation)
  const [flipH, setFlipH] = useState(DEFAULTS.flipH)
  const [flipV, setFlipV] = useState(DEFAULTS.flipV)
  const [format, setFormat] = useState<ImageFormat>(DEFAULTS.format)
  const [quality, setQuality] = useState(DEFAULTS.quality)
  const [filename, setFilename] = useState("")

  const previewRef = useRef<HTMLCanvasElement>(null)

  // Run background removal once when the file is provided.
  useEffect(() => {
    let cancelled = false
    setCutout(null)
    setError(null)
    setProcessing(true)
    setProgress({ note: "Starting", pct: 0 })
    setFilename(`${img.baseNameOf(file.name)}-no-bg`)
    ;(async () => {
      try {
        const [bmp, orig] = await Promise.all([
          img.removeBackgroundBitmap(file, (note, pct) => {
            if (!cancelled) setProgress({ note, pct })
          }),
          createImageBitmap(file)
        ])
        if (!cancelled) {
          setCutout(bmp)
          setOriginalBmp(orig)
        }
      } catch (e: any) {
        if (!cancelled) setError(e?.message ?? "Background removal failed.")
      } finally {
        if (!cancelled) {
          setProcessing(false)
          setProgress(null)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [file])

  const draw = useCallback(
    (canvas: HTMLCanvasElement, forExport: boolean) => {
      if (!cutout) return
      const swap = rotation === 90 || rotation === 270
      const w = swap ? cutout.height : cutout.width
      const h = swap ? cutout.width : cutout.height
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext("2d")
      if (!ctx) return
      ctx.clearRect(0, 0, w, h)
      if (bgMode === "color") {
        ctx.fillStyle = bgColor
        ctx.fillRect(0, 0, w, h)
      } else if (forExport && format === "jpg") {
        // JPEG has no alpha — flatten transparent areas onto white.
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, w, h)
      }
      ctx.save()
      ctx.translate(w / 2, h / 2)
      ctx.rotate((rotation * Math.PI) / 180)
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
      const filters = [`brightness(${brightness}%)`, `contrast(${contrast}%)`, `saturate(${saturation}%)`]
      if (grayscale) filters.push("grayscale(100%)")
      if (blur > 0) filters.push(`blur(${blur}px)`)
      ctx.filter = filters.join(" ")
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(cutout, -cutout.width / 2, -cutout.height / 2)
      ctx.restore()
    },
    [cutout, bgMode, bgColor, brightness, contrast, saturation, blur, grayscale, rotation, flipH, flipV, format],
  )

  // Re-render the live preview whenever the cutout or any setting changes.
  useEffect(() => {
    if (cutout && previewRef.current) draw(previewRef.current, false)
  }, [draw, cutout])

  function reset() {
    setBgMode(DEFAULTS.bgMode)
    setBgColor(DEFAULTS.bgColor)
    setBrightness(DEFAULTS.brightness)
    setContrast(DEFAULTS.contrast)
    setSaturation(DEFAULTS.saturation)
    setBlur(DEFAULTS.blur)
    setGrayscale(DEFAULTS.grayscale)
    setRotation(DEFAULTS.rotation)
    setFlipH(DEFAULTS.flipH)
    setFlipV(DEFAULTS.flipV)
  }

  async function download() {
    if (!cutout) return
    setDownloading(true)
    try {
      const c = document.createElement("canvas")
      draw(c, true)
      const safe = (filename.trim() || `${img.baseNameOf(file.name)}-no-bg`).replace(/[\\/:*?"<>|]+/g, "_")
      const out = await img.canvasToOutFile(c, format, quality, safe)
      img.downloadFile(out)
    } catch (e: any) {
      setError(e?.message ?? "Could not export the image.")
    } finally {
      setDownloading(false)
    }
  }

  if (processing) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border/60 bg-foreground/[0.02] py-12">
        <Loader2Icon className="size-6 animate-spin text-muted-foreground" />
        <div className="text-center">
          <p className="text-sm font-medium">{progress?.note ?? "Removing background"}…</p>
          <p className="mt-0.5 text-xs text-muted-foreground">First run downloads the AI model, then it's cached.</p>
        </div>
        <div className="h-1.5 w-48 overflow-hidden rounded-full bg-input">
          <div
            className={cn("h-full rounded-full bg-primary transition-all", !progress?.pct && "w-1/3 animate-pulse")}
            style={progress?.pct ? { width: `${progress.pct}%` } : undefined}
          />
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-3 text-destructive-foreground text-sm">
        {error}
      </div>
    )
  }

  if (!cutout) return null

  if (isEditingMask && originalBmp) {
    return (
      <BgRemoveEditor
        original={originalBmp}
        cutout={cutout}
        onComplete={(newCutout) => {
          setCutout(newCutout)
          setIsEditingMask(false)
        }}
        onCancel={() => setIsEditingMask(false)}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Live preview */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Section label="Preview"><></></Section>
          <Button onClick={() => setIsEditingMask(true)} size="sm" variant="secondary" className="h-8 gap-1.5 shadow-sm">
            <BrushIcon className="size-3.5" /> Refine Cutout
          </Button>
        </div>
        <div
          className="flex max-h-[42vh] items-center justify-center overflow-hidden rounded-xl border border-border/60 p-3"
          style={{
            backgroundImage:
              "linear-gradient(45deg,#80808022 25%,transparent 25%),linear-gradient(-45deg,#80808022 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#80808022 75%),linear-gradient(-45deg,transparent 75%,#80808022 75%)",
            backgroundSize: "18px 18px",
            backgroundPosition: "0 0,0 9px,9px -9px,-9px 0",
          }}
        >
          <canvas ref={previewRef} className="max-h-[38vh] max-w-full object-contain" style={{ imageRendering: "auto" }} />
        </div>
      </div>

      {/* Background */}
      <Section label="Background">
        <div className="flex flex-wrap items-center gap-2">
          <Toggle active={bgMode === "transparent"} onClick={() => setBgMode("transparent")}>
            Transparent
          </Toggle>
          <Toggle active={bgMode === "color"} onClick={() => setBgMode("color")}>
            Solid color
          </Toggle>
        </div>
        {bgMode === "color" && (
          <div className="flex flex-wrap items-center gap-1.5">
            {COLOR_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setBgColor(c)}
                aria-label={c}
                className={cn(
                  "size-6 rounded-md border ring-offset-2 ring-offset-background transition-shadow",
                  bgColor.toLowerCase() === c.toLowerCase() ? "ring-2 ring-primary" : "border-border/60",
                )}
                style={{ backgroundColor: c }}
              />
            ))}
            <label className="flex items-center gap-1.5 rounded-md border border-border/60 px-2 py-1">
              <input
                type="color"
                value={bgColor}
                onChange={(e) => setBgColor(e.target.value)}
                className="size-5 cursor-pointer rounded bg-transparent"
              />
              <span className="font-mono text-[11px] text-muted-foreground">{bgColor}</span>
            </label>
          </div>
        )}
      </Section>

      {/* Transform */}
      <Section label="Transform">
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setRotation((r) => (r + 270) % 360)}>
            <RotateCcwIcon /> Left
          </Button>
          <Button variant="outline" size="sm" onClick={() => setRotation((r) => (r + 90) % 360)}>
            <RotateCwIcon /> Right
          </Button>
          <Button variant={flipH ? "default" : "outline"} size="sm" onClick={() => setFlipH((v) => !v)}>
            <FlipHorizontal2Icon /> Flip H
          </Button>
          <Button variant={flipV ? "default" : "outline"} size="sm" onClick={() => setFlipV((v) => !v)}>
            <FlipVertical2Icon /> Flip V
          </Button>
        </div>
      </Section>

      {/* Adjust */}
      <Section label="Adjust">
        <Range label="Brightness" min={0} max={200} value={brightness} onChange={setBrightness} suffix="%" />
        <Range label="Contrast" min={0} max={200} value={contrast} onChange={setContrast} suffix="%" />
        <Range label="Saturation" min={0} max={200} value={saturation} onChange={setSaturation} suffix="%" />
        <Range label="Blur" min={0} max={20} value={blur} onChange={setBlur} suffix="px" />
        <Toggle active={grayscale} onClick={() => setGrayscale((v) => !v)}>
          Grayscale
        </Toggle>
      </Section>

      {/* Output */}
      <Section label="Output">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["png", "webp", "jpg"] as ImageFormat[]).map((f) => (
            <Toggle key={f} active={format === f} onClick={() => setFormat(f)}>
              {f.toUpperCase()}
              {f === "jpg" || f === "webp" ? "" : " · transparent"}
            </Toggle>
          ))}
        </div>
        {format !== "png" && (
          <Range
            label="Quality"
            min={5}
            max={100}
            value={Math.round(quality * 100)}
            onChange={(v) => setQuality(v / 100)}
            suffix="%"
          />
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">File name</span>
          <div className="flex items-center gap-2">
            <Input value={filename} onChange={(e) => setFilename(e.target.value)} placeholder="my-image" />
            <span className="shrink-0 font-mono text-xs text-muted-foreground">.{format}</span>
          </div>
        </label>
      </Section>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
        <Button variant="ghost" size="sm" onClick={reset}>
          <RefreshCwIcon /> Reset edits
        </Button>
        <Button onClick={download} loading={downloading} className="min-w-44">
          <DownloadIcon /> Download .{format}
        </Button>
      </div>
    </div>
  )
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground/80">{label}</span>
      {children}
    </div>
  )
}

function Toggle({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-md border px-2.5 py-1 text-sm transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border text-muted-foreground hover:bg-foreground/[0.04]",
      )}
    >
      {children}
    </button>
  )
}

function Range({
  label,
  min,
  max,
  value,
  onChange,
  suffix,
}: {
  label: string
  min: number
  max: number
  value: number
  onChange: (v: number) => void
  suffix?: string
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span className="font-mono tabular-nums">
          {value}
          {suffix}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-input accent-primary"
      />
    </label>
  )
}
