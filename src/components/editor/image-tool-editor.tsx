"use client"

import { useEffect, useRef, useState } from "react"
import {
  ImageIcon,
  DownloadIcon,
  PlayIcon,
  RotateCcwIcon,
  FileIcon,
  XIcon,
  PlusIcon,
  CheckCircle2Icon,
  GripVerticalIcon,
  InfoIcon,
  Loader2Icon,
} from "lucide-react"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { cn } from "../../lib/utils"
import { IMAGE_TOOLS, findImageTool, type ImageToolDef } from "../../lib/image-tools"
import * as img from "../../lib/image-engine"
import type { ImageFormat, OutFile } from "../../lib/image-engine"
import { runOne, defaultFormat, formatFromFile } from "../../lib/image-runner"
import { ToolEditorLayout, EditorDropzone, PanelSection, type NavTool } from "./tool-editor-layout"
import { InputPreview, OutputPreview, ImageThumbStrip } from "../previews"
import { BgRemovePanel } from "../bg-remove-panel"
import { ImageCropEditor } from "./crop-editor"

const NAV: NavTool[] = IMAGE_TOOLS.map((t) => ({ slug: t.slug, title: t.title, icon: t.icon, category: t.category }))

export function ImageToolEditor({ slug }: { slug: string }) {
  const tool = findImageTool(slug)
  if (!tool) {
    return (
      <ToolEditorLayout
        hubHref="/image"
        hubBasePath="/image"
        brandLabel="Modi Tools"
        brandIcon={<ImageIcon className="size-3.5 text-primary-foreground" />}
        activeSlug={slug}
        navTools={NAV}
        title="Tool not found"
      >
        <div className="p-10 text-center text-muted-foreground">No tool matches "{slug}".</div>
      </ToolEditorLayout>
    )
  }
  return <Editor key={tool.slug} tool={tool} />
}

interface Result {
  files: OutFile[]
  originalBytes: number
  original: File | null
}

function Editor({ tool }: { tool: ImageToolDef }) {
  const [files, setFiles] = useState<File[]>([])
  const [opts, setOpts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [progress, setProgress] = useState<{ note: string; pct: number } | null>(null)

  // Live single-image preview (auto-recomputed as options change).
  const [livePreview, setLivePreview] = useState<OutFile | null>(null)
  const [livePending, setLivePending] = useState(false)

  const addRef = useRef<HTMLInputElement>(null)

  const setOpt = (k: string, v: string) => setOpts((o) => ({ ...o, [k]: v }))
  const isBgRemove = tool.slug === "remove-bg"
  const isCrop = tool.slug === "crop"
  const isInteractive = isBgRemove || isCrop
  const hasFiles = files.length > 0

  function addFiles(picked: File[]) {
    setFiles((prev) => (tool.multiple ? [...prev, ...picked] : picked.slice(0, 1)))
    setResult(null)
    setError(null)
  }

  // Debounced live preview for the first file whenever options or file change.
  useEffect(() => {
    if (isInteractive || !files[0]) {
      setLivePreview(null)
      return
    }
    let cancelled = false
    setLivePending(true)
    const handle = setTimeout(async () => {
      try {
        const out = await runOne(tool, files[0], opts)
        if (!cancelled) setLivePreview(out)
      } catch {
        if (!cancelled) setLivePreview(null)
      } finally {
        if (!cancelled) setLivePending(false)
      }
    }, 320)
    return () => {
      cancelled = true
      clearTimeout(handle)
    }
  }, [tool, files, opts, isInteractive])

  async function run() {
    setBusy(true)
    setError(null)
    setResult(null)
    setProgress({ note: "Starting", pct: 0 })
    try {
      const out: OutFile[] = []
      let originalBytes = 0
      for (let i = 0; i < files.length; i++) {
        const label = files.length > 1 ? ` (${i + 1}/${files.length})` : ""
        originalBytes += files[i].size
        out.push(
          await runOne(tool, files[i], opts, (note, pct) => setProgress({ note: `${note}${label}`, pct })),
        )
      }
      setResult({ files: out, originalBytes, original: files[0] ?? null })
    } catch (e: any) {
      setError(e?.message ?? "Something went wrong.")
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  function reset() {
    setFiles([])
    setOpts({})
    setResult(null)
    setError(null)
    setLivePreview(null)
  }

  const actions = (
    <>
      {hasFiles && (
        <Button size="sm" variant="ghost" onClick={reset} className="gap-1.5">
          <RotateCcwIcon className="size-3.5" /> Reset
        </Button>
      )}
      {!isInteractive && (
        <>
          {result ? (
            <Button size="sm" onClick={() => img.downloadAll(result.files)} className="gap-1.5 bg-emerald-600 text-white shadow-sm hover:bg-emerald-700">
              <DownloadIcon className="size-3.5" /> Download{result.files.length > 1 ? " all" : ""}
            </Button>
          ) : (
            <Button size="sm" onClick={run} disabled={!hasFiles || busy} loading={busy} className="gap-1.5 shadow-sm">
              <PlayIcon className="size-3.5" /> {busy ? "Working" : `Run${files.length > 1 ? ` (${files.length})` : ""}`}
            </Button>
          )}
        </>
      )}
    </>
  )

  const settings = (
    <div className="flex flex-col gap-6">
      {result ? (
        <PanelSection label="Results">
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2Icon className="size-4 shrink-0" />
              Processing complete
            </div>
            
            <div className="flex flex-col gap-2">
              {result.files.map((f, i) => (
                <div key={i} className="flex items-center gap-3 rounded-lg border border-border/50 bg-card/40 p-2.5 transition-all hover:border-border hover:bg-card hover:shadow-sm">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <FileIcon className="size-4" />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium text-foreground">{f.name}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">{img.fmtBytes(f.bytes.byteLength)}</span>
                  </div>
                  <Button size="icon-sm" variant="ghost" onClick={() => img.downloadFile(f)} className="shrink-0 text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400">
                    <DownloadIcon className="size-4" />
                  </Button>
                </div>
              ))}
            </div>

            <Button variant="outline" onClick={() => {
              setResult(null)
              setFiles([])
            }} className="w-full">
              Start new task
            </Button>
          </div>
        </PanelSection>
      ) : (
        <>
          {/* File list */}
          {hasFiles && (
        <PanelSection label={`Images (${files.length})`}>
          <ul className="flex flex-col gap-1.5">
            {files.map((f, i) => (
              <li
                key={i}
                className="group/file flex items-center gap-2.5 rounded-lg border border-border/50 bg-card/50 px-3 py-2.5 text-sm transition-all duration-200 hover:border-border hover:bg-card hover:shadow-sm"
              >
                <GripVerticalIcon className="size-3 shrink-0 text-muted-foreground/30" />
                <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-violet-500/10 text-violet-600 dark:text-violet-400">
                  <FileIcon className="size-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{f.name}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{img.fmtBytes(f.size)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                  className="shrink-0 rounded-md p-1 text-muted-foreground/40 transition-all duration-200 hover:bg-destructive/10 hover:text-destructive"
                >
                  <XIcon className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
          {tool.multiple && (
            <Button size="sm" variant="outline" onClick={() => addRef.current?.click()} className="gap-1.5 border-dashed">
              <PlusIcon className="size-3.5" /> Add more images
            </Button>
          )}
          <input
            ref={addRef}
            type="file"
            accept={tool.accept || "image/*"}
            multiple={tool.multiple}
            hidden
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? [])
              if (picked.length) addFiles(picked)
              e.currentTarget.value = ""
            }}
          />
        </PanelSection>
      )}

      {/* Tool options */}
      {!isInteractive && (
        <PanelSection label="Options">
          <div className="rounded-xl border border-border/40 bg-card/40 p-4">
            <ImageOptions tool={tool} opts={opts} setOpt={setOpt} file={files[0] ?? null} />
          </div>
        </PanelSection>
      )}

      {isCrop && hasFiles && (
        <HintCard>Drag a rectangle on the image to set the crop area.</HintCard>
      )}

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-destructive-foreground text-sm animate-in fade-in">
          <div className="flex items-start gap-2">
            <XIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Run button in sidebar */}
      {!isInteractive && (
        <Button
          onClick={run}
          disabled={!hasFiles || busy}
          className="mt-1 gap-2 shadow-sm"
        >
          {busy ? (
            <span className="animate-pulse">Processing…</span>
          ) : (
            <>
              <PlayIcon className="size-4" />
              Run {tool.title}
            </>
          )}
        </Button>
      )}
        </>
      )}
    </div>
  )

  return (
    <ToolEditorLayout
      hubHref="/image"
      hubBasePath="/image"
      brandLabel="Modi Tools"
      brandIcon={<ImageIcon className="size-3.5 text-primary-foreground" />}
      activeSlug={tool.slug}
      navTools={NAV}
      title={tool.title}
      blurb={tool.blurb}
      actions={actions}
      settings={settings}
    >
      {!hasFiles ? (
        <EditorDropzone
          accept={tool.accept || "image/*"}
          multiple={tool.multiple}
          hint="JPG · PNG · WebP · AVIF · GIF"
          label={tool.multiple ? "Drop your images here" : "Drop an image here"}
          onPick={addFiles}
        />
      ) : isBgRemove ? (
        <div className="mx-auto w-full max-w-3xl p-5">
          <BgRemovePanel key={`${files[0].name}-${files[0].size}`} file={files[0]} />
        </div>
      ) : isCrop ? (
        <div className="mx-auto w-full max-w-3xl p-5">
          <ImageCropEditor key={`${files[0].name}-${files[0].size}`} file={files[0]} />
        </div>
      ) : (
        <div className="relative mx-auto w-full max-w-4xl p-5">
          {busy && <ProgressOverlay progress={progress} />}
          {result ? (
            <ResultArea result={result} />
          ) : (
            <LiveArea
              original={files[0]}
              preview={livePreview}
              pending={livePending}
              multiCount={files.length}
            />
          )}
        </div>
      )}
    </ToolEditorLayout>
  )
}

// ─── Hint card ───
function HintCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/15 bg-blue-500/5 px-4 py-3 text-sm text-blue-700 dark:text-blue-300">
      <InfoIcon className="mt-0.5 size-3.5 shrink-0 opacity-70" />
      <span>{children}</span>
    </div>
  )
}

// ─── Live preview with before/after ───
function LiveArea({
  original,
  preview,
  pending,
  multiCount,
}: {
  original: File
  preview: OutFile | null
  pending: boolean
  multiCount: number
}) {
  return (
    <div className="flex flex-col gap-4 animate-in fade-in">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/60">
          Live preview {multiCount > 1 ? `· first of ${multiCount}` : ""}
        </span>
        {pending && (
          <span className="flex items-center gap-1.5 font-mono text-[10px] text-primary/70">
            <Loader2Icon className="size-3 animate-spin" /> updating…
          </span>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {/* Before */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <div className="size-2 rounded-full bg-muted-foreground/30" />
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground/60">
              Before · {img.fmtBytes(original.size)}
            </span>
          </div>
          <div className="overflow-hidden rounded-xl border border-border/40 shadow-sm">
            <InputPreview file={original} />
          </div>
        </div>

        {/* After */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <div className="size-2 rounded-full bg-emerald-500/60" />
            <span className="font-mono text-[10px] uppercase tracking-widest text-emerald-700/60 dark:text-emerald-400/60">
              After {preview ? `· ${img.fmtBytes(preview.bytes.byteLength)}` : ""}
            </span>
          </div>
          {preview ? (
            <div className="overflow-hidden rounded-xl border border-emerald-500/20 shadow-sm shadow-emerald-500/5">
              <OutputPreview file={preview} />
            </div>
          ) : (
            <div className="flex min-h-40 items-center justify-center rounded-xl border border-border/40 bg-card/30 text-sm text-muted-foreground/50">
              {pending ? (
                <span className="animate-pulse font-medium">Rendering…</span>
              ) : (
                "Adjust settings to preview"
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Result area ───
function ResultArea({ result }: { result: Result }) {
  const totalOut = result.files.reduce((s, f) => s + f.bytes.byteLength, 0)
  const saved = result.originalBytes - totalOut
  const pct = result.originalBytes > 0 ? Math.round((saved / result.originalBytes) * 100) : 0
  return (
    <div className="flex flex-col gap-4 animate-editor-success">
      <div className="flex items-center gap-2.5">
        <div className="flex size-7 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2Icon className="size-4" />
        </div>
        <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
          Done — {result.files.length} file{result.files.length > 1 ? "s" : ""} ready
          {saved > 0 ? ` · ${pct}% smaller (${img.fmtBytes(saved)} saved)` : ""}
        </span>
      </div>

      {result.files.length > 1 ? (
        <ImageThumbStrip files={result.files} />
      ) : result.original ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <div className="size-2 rounded-full bg-muted-foreground/30" />
              <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground/60">
                Before · {img.fmtBytes(result.originalBytes)}
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border border-border/40 shadow-sm">
              <InputPreview file={result.original} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <div className="size-2 rounded-full bg-emerald-500/60" />
              <span className="font-mono text-[10px] uppercase tracking-widest text-emerald-700/60 dark:text-emerald-400/60">
                After · {img.fmtBytes(result.files[0].bytes.byteLength)}
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border border-emerald-500/20 shadow-sm shadow-emerald-500/5">
              <OutputPreview file={result.files[0]} />
            </div>
          </div>
        </div>
      ) : (
        <OutputPreview file={result.files[0]} />
      )}
    </div>
  )
}

// ─── Progress overlay ───
function ProgressOverlay({ progress }: { progress: { note: string; pct: number } | null }) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-xl bg-background/60 backdrop-blur-md animate-in fade-in">
      <div className="editor-glass flex flex-col items-center gap-5 rounded-2xl px-10 py-8 shadow-xl">
        <div className="flex flex-col items-center gap-1">
          <span className="text-sm font-semibold animate-pulse">{progress?.note ?? "Working"}…</span>
          <div className="h-1.5 w-48 overflow-hidden rounded-full bg-input/50 mt-2">
            <div
              className={cn(
                "h-full rounded-full bg-gradient-to-r from-primary/80 to-primary transition-all duration-500",
                !progress?.pct && "w-1/3 animate-pulse",
              )}
              style={progress?.pct ? { width: `${progress.pct}%` } : undefined}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Options ───

function ImageOptions({
  tool,
  opts,
  setOpt,
  file,
}: {
  tool: ImageToolDef
  opts: Record<string, string>
  setOpt: (k: string, v: string) => void
  file: File | null
}) {
  const preserveSource =
    tool.slug === "compress" ||
    tool.slug === "resize" ||
    tool.slug === "rotate" ||
    tool.slug === "flip" ||
    tool.slug === "grayscale"
  const fmt =
    opts.format ??
    (file && preserveSource ? formatFromFile(file, defaultFormat(tool.slug)) : defaultFormat(tool.slug))
  const formatChoice = (
    <FormatPills
      label="Output format"
      value={fmt}
      onChange={(v) => setOpt("format", v)}
      options={[["jpg", "JPG"], ["png", "PNG"], ["webp", "WebP"]]}
    />
  )
  const qualitySupported = fmt !== "png"
  const qualityField = qualitySupported && (
    <PremiumRange
      label="Quality"
      min={5}
      max={100}
      value={Math.round((parseFloat(opts.quality ?? "") || (tool.slug === "compress" ? 0.7 : 0.85)) * 100)}
      onChange={(v) => setOpt("quality", String(v / 100))}
      suffix="%"
    />
  )

  switch (tool.slug) {
    case "compress":
      return <div className="flex flex-col gap-5">{formatChoice}{qualityField}</div>
    case "to-jpg":
    case "to-webp":
      return <div className="flex flex-col gap-5">{qualityField}</div>
    case "to-png":
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-foreground">Lossless format</p>
          <p className="text-xs text-muted-foreground/70">PNG preserves full quality — no compression settings needed.</p>
        </div>
      )
    case "resize":
      return (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3">
            <OptionField label="Width (px)" value={opts.width} onChange={(v) => setOpt("width", v)} placeholder="1280" />
            <OptionField label="Height (px)" value={opts.height} onChange={(v) => setOpt("height", v)} placeholder="auto" />
          </div>
          <SegmentedChoice label="Aspect ratio" value={opts.keep ?? "1"} onChange={(v) => setOpt("keep", v)} options={[["1", "Keep ratio"], ["0", "Stretch"]]} />
          {formatChoice}
          {qualityField}
        </div>
      )
    case "crop":
      return (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3">
            <OptionField label="Width (px)" value={opts.width} onChange={(v) => setOpt("width", v)} placeholder="800" />
            <OptionField label="Height (px)" value={opts.height} onChange={(v) => setOpt("height", v)} placeholder="800" />
          </div>
          {formatChoice}
          {qualityField}
        </div>
      )
    case "rotate":
      return (
        <div className="flex flex-col gap-5">
          <SegmentedChoice label="Rotation" value={opts.deg ?? "90"} onChange={(v) => setOpt("deg", v)} options={[["90", "90°"], ["180", "180°"], ["270", "270°"]]} />
          {formatChoice}
          {qualityField}
        </div>
      )
    case "flip":
      return (
        <div className="flex flex-col gap-5">
          <SegmentedChoice label="Direction" value={opts.dir ?? "horizontal"} onChange={(v) => setOpt("dir", v)} options={[["horizontal", "Horizontal"], ["vertical", "Vertical"]]} />
          {formatChoice}
          {qualityField}
        </div>
      )
    case "grayscale":
      return <div className="flex flex-col gap-5">{formatChoice}{qualityField}</div>
    default:
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-foreground">Ready to go</p>
          <p className="text-xs text-muted-foreground/70">
            Upload your image and click <strong>Run {tool.title}</strong> to process it.
          </p>
        </div>
      )
  }
}

// ─── Enhanced form components ───

function OptionField({
  label,
  desc,
  value,
  onChange,
  placeholder,
}: {
  label: string
  desc?: string
  value?: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <label className="flex flex-col gap-2">
      <div>
        <span className="text-sm font-medium text-foreground">{label}</span>
        {desc && <p className="mt-0.5 text-xs text-muted-foreground/70">{desc}</p>}
      </div>
      <Input
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="border-input/60 bg-background transition-all duration-200 focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring/20"
      />
    </label>
  )
}

function SegmentedChoice({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: [string, string][]
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([val, lbl]) => (
          <button
            key={val}
            type="button"
            onClick={() => onChange(val)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-sm font-medium transition-all duration-200",
              value === val
                ? "border-primary/40 bg-primary/10 text-primary shadow-sm ring-1 ring-primary/15"
                : "border-border/50 bg-card/50 text-muted-foreground hover:border-border hover:bg-card hover:text-foreground",
            )}
          >
            {lbl}
          </button>
        ))}
      </div>
    </div>
  )
}

function FormatPills({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: [string, string][]
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <div className="inline-flex rounded-lg border border-border/50 bg-card/30 p-0.5">
        {options.map(([val, lbl]) => (
          <button
            key={val}
            type="button"
            onClick={() => onChange(val)}
            className={cn(
              "rounded-md px-3.5 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider transition-all duration-200",
              value === val
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {lbl}
          </button>
        ))}
      </div>
    </div>
  )
}

function PremiumRange({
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
  const pct = ((value - min) / (max - min)) * 100
  return (
    <label className="flex flex-col gap-2">
      <span className="flex items-center justify-between text-sm">
        <span className="font-medium text-foreground">{label}</span>
        <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-primary">
          {value}{suffix}
        </span>
      </span>
      <div className="relative">
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-2 w-full cursor-pointer appearance-none rounded-full bg-input/40 accent-primary [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:shadow-md [&::-webkit-slider-thumb]:ring-2 [&::-webkit-slider-thumb]:ring-primary/20 [&::-webkit-slider-thumb]:transition-shadow [&::-webkit-slider-thumb]:hover:shadow-lg [&::-webkit-slider-thumb]:hover:ring-primary/40"
        />
        {/* Gradient fill track */}
        <div
          className="pointer-events-none absolute left-0 top-0 h-2 rounded-full bg-gradient-to-r from-primary/60 to-primary"
          style={{ width: `${pct}%` }}
        />
      </div>
    </label>
  )
}
