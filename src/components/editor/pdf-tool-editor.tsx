"use client"

import { useMemo, useRef, useState, useCallback } from "react"
import {
  FileTextIcon,
  DownloadIcon,
  PlayIcon,
  RotateCcwIcon,
  FileIcon,
  XIcon,
  PlusIcon,
  CheckCircle2Icon,
  KeyRoundIcon,
  GripVerticalIcon,
  InfoIcon,
  Loader2Icon,
  PackageIcon,
  FilesIcon,
  MergeIcon,
} from "lucide-react"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Badge } from "../ui/badge"
import { cn } from "../../lib/utils"
import { TOOLS, findTool, type ToolDef } from "../../lib/tools"
import * as pdf from "../../lib/pdf-engine"
import { execute, type Result } from "../../lib/pdf-runner"
import { ToolEditorLayout, EditorDropzone, PanelSection, type NavTool } from "./tool-editor-layout"
import { InputPreview, OutputPreview, ImageThumbStrip } from "../previews"
import { RedactPanel } from "../redact-panel"
import { AiCenter, AiKeyGate, AiSidebar } from "../ai-panel"
import { getApiKey } from "../../lib/gemini"
import { PdfPageManager } from "./pdf-page-manager"
import { PdfCropEditor } from "./crop-editor"
import { WatermarkEditor, PageNumberEditor } from "./stamp-editor"

const NAV: NavTool[] = TOOLS.map((t) => ({ slug: t.slug, title: t.title, icon: t.icon, category: t.category }))

const PAGE_TOOLS = ["organize", "rotate", "remove-pages", "extract-pages"] as const
type PageMode = (typeof PAGE_TOOLS)[number]

export function PdfToolEditor({ slug }: { slug: string }) {
  const tool = findTool(slug)
  if (!tool) {
    return (
      <ToolEditorLayout
        hubHref="/pdf"
        hubBasePath="/pdf"
        brandLabel="Modi Tools"
        brandIcon={<FileTextIcon className="size-3.5 text-primary-foreground" />}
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

function Editor({ tool }: { tool: ToolDef }) {
  const [files, setFiles] = useState<File[]>([])
  const [sigImage, setSigImage] = useState<File | null>(null)
  const [opts, setOpts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [progress, setProgress] = useState<{ note: string; pct: number } | null>(null)
  const addRef = useRef<HTMLInputElement>(null)
  const sigRef = useRef<HTMLInputElement>(null)
  const [hasKey, setHasKey] = useState(() => getApiKey().length > 0)

  const setOpt = (k: string, v: string) => setOpts((o) => ({ ...o, [k]: v }))

  const isRedact = tool.slug === "redact"
  const isCrop = tool.slug === "crop"
  const isStamp = tool.slug === "watermark" || tool.slug === "page-numbers"
  const isAi = tool.status === "byok"
  const isPageManager = (PAGE_TOOLS as readonly string[]).includes(tool.slug)
  const isInteractive = isRedact || isCrop || isStamp || isAi || isPageManager
  const needsFiles = tool.slug !== "html-to-pdf"
  const hasFiles = files.length > 0

  const canRun =
    (!needsFiles || hasFiles) &&
    (tool.slug !== "merge" || files.length >= 2) &&
    (tool.slug !== "compare" || files.length >= 2) &&
    (tool.slug !== "sign" || !!sigImage)

  function addFiles(picked: File[]) {
    setFiles((prev) => (tool.multiple ? [...prev, ...picked] : picked.slice(0, 1)))
    setResult(null)
    setError(null)
  }

  async function run() {
    setBusy(true)
    setError(null)
    setResult(null)
    setProgress({ note: "Starting", pct: 0 })
    try {
      const res = await execute(tool, files, opts, sigImage, (pct, note) => setProgress({ note, pct }))
      setResult(res)
    } catch (e: any) {
      setError(e?.message ?? "Something went wrong.")
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  function reset() {
    setFiles([])
    setSigImage(null)
    setOpts({})
    setResult(null)
    setError(null)
  }

  const downloadAll = () => {
    if (result?.kind === "files") pdf.downloadAll(result.files)
    else if (result?.kind === "ocr") pdf.downloadFile(result.files[0])
  }

  // ----- top bar actions -----
  const actions = (
    <>
      {hasFiles && (
        <Button size="sm" variant="ghost" onClick={reset} className="gap-1.5">
          <RotateCcwIcon className="size-3.5" /> Reset
        </Button>
      )}
      {!isInteractive && (
        <>
          {result && (result.kind === "files" || result.kind === "ocr") ? (
            <Button size="sm" onClick={downloadAll} className="gap-1.5 bg-emerald-600 text-white shadow-sm hover:bg-emerald-700">
              <DownloadIcon className="size-3.5" /> Download{result.kind === "files" && result.files.length > 1 ? " all" : ""}
            </Button>
          ) : (
            <Button size="sm" onClick={run} disabled={!canRun || busy} loading={busy} className="gap-1.5 shadow-sm">
              <PlayIcon className="size-3.5" /> {busy ? "Working" : "Run"}
            </Button>
          )}
        </>
      )}
    </>
  )

  const statusBadge = (
    <Badge variant="outline" className="hidden gap-1 border-border/50 text-[10px] sm:inline-flex">
      {tool.status === "byok" ? <KeyRoundIcon className="size-2.5" /> : <CheckCircle2Icon className="size-2.5" />}
      {tool.category}
    </Badge>
  )

  // ----- settings panel -----
  const settings = (
    <div className="flex flex-col gap-6">
      {result ? (
        <PanelSection label="Results">
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2Icon className="size-4 shrink-0" />
              Processing complete
            </div>
            
            {result.kind === "files" && (
              <div className="flex flex-col gap-2">
                {result.files.map((f, i) => (
                  <div key={i} className="flex items-center gap-3 rounded-lg border border-border/50 bg-card/40 p-2.5 transition-all hover:border-border hover:bg-card hover:shadow-sm">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <FileTextIcon className="size-4" />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">{f.name}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{(f.bytes.byteLength / 1024).toFixed(0)} KB</span>
                    </div>
                    <Button size="icon-sm" variant="ghost" onClick={() => pdf.downloadFile(f)} className="shrink-0 text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400">
                      <DownloadIcon className="size-4" />
                    </Button>
                  </div>
                ))}

                {/* Split-specific download toolbar: all-at-once + merge-into-one */}
                {tool.slug === "split" && result.files.length > 1 && (
                  <SplitDownloadToolbar files={result.files} />
                )}
              </div>
            )}
            {result.kind === "ocr" && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-3 rounded-lg border border-border/50 bg-card/40 p-2.5 transition-all hover:border-border hover:bg-card hover:shadow-sm">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <FileTextIcon className="size-4" />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium text-foreground">{result.files[0].name}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">{(result.files[0].bytes.byteLength / 1024).toFixed(0)} KB</span>
                  </div>
                  <Button size="icon-sm" variant="ghost" onClick={() => pdf.downloadFile(result.files[0])} className="shrink-0 text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400">
                    <DownloadIcon className="size-4" />
                  </Button>
                </div>
              </div>
            )}
            
            <Button variant="outline" onClick={() => {
              setResult(null)
              if (tool.slug === "merge") setFiles([])
            }} className="w-full">
              Start new task
            </Button>
          </div>
        </PanelSection>
      ) : (
        <>
          {/* File list */}
          {hasFiles && needsFiles && tool.slug !== "merge" && (
        <PanelSection label={`Files (${files.length})`}>
          <ul className="flex flex-col gap-1.5">
            {files.map((f, i) => (
              <li
                key={i}
                className="group/file flex items-center gap-2.5 rounded-lg border border-border/50 bg-card/50 px-3 py-2.5 text-sm transition-all duration-200 hover:border-border hover:bg-card hover:shadow-sm"
              >
                <GripVerticalIcon className="size-3 shrink-0 text-muted-foreground/30" />
                <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-red-500/10 text-red-600 dark:text-red-400">
                  <FileIcon className="size-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{f.name}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {(f.size / 1024).toFixed(0)} KB
                  </span>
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
              <PlusIcon className="size-3.5" /> Add more files
            </Button>
          )}
          <input
            ref={addRef}
            type="file"
            accept={tool.accept || undefined}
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
            <PdfOptions
              tool={tool}
              opts={opts}
              setOpt={setOpt}
              sigImage={sigImage}
              onPickSig={() => sigRef.current?.click()}
            />
          </div>
        </PanelSection>
      )}

      {/* Interactive tool hints */}
      {isPageManager && hasFiles && (
        <HintCard>
          Use the visual page grid to reorder, rotate, delete or select pages, then save.
        </HintCard>
      )}
      {isCrop && hasFiles && (
        <HintCard>
          Drag a crop rectangle on the page; it applies to every page.
        </HintCard>
      )}
      {isStamp && hasFiles && (
        <HintCard>
          Adjust the stamp in the live preview, then apply it to all pages.
        </HintCard>
      )}

      <input
        ref={sigRef}
        type="file"
        accept="image/png,image/jpeg"
        hidden
        onChange={(e) => setSigImage(e.target.files?.[0] ?? null)}
      />

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-destructive-foreground text-sm animate-in fade-in slide-in-from-top-1">
          <div className="flex items-start gap-2">
            <XIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Run button in sidebar */}
      {!isInteractive && tool.slug !== "merge" && (
        <Button
          onClick={run}
          disabled={!canRun || busy}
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
      hubHref="/pdf"
      hubBasePath="/pdf"
      brandLabel="Modi Tools"
      brandIcon={<FileTextIcon className="size-3.5 text-primary-foreground" />}
      activeSlug={tool.slug}
      navTools={NAV}
      title={tool.title}
      blurb={tool.blurb}
      statusBadge={statusBadge}
      actions={actions}
      settings={isAi ? <AiSidebar tool={tool} file={files[0] ?? null} hasKey={hasKey} onForget={() => setHasKey(false)} /> : settings}
      settingsTitle={isAi ? "Assistant" : "Settings"}
      centerVariant={isAi && hasFiles ? "flush" : "default"}
    >
      {isAi && hasFiles ? (
        hasKey ? (
          <AiCenter tool={tool} file={files[0]} />
        ) : (
          <AiKeyGate onSaved={() => setHasKey(true)} />
        )
      ) : (
        <CenterArea
          tool={tool}
          files={files}
          setFiles={setFiles}
          run={run}
          canRun={canRun}
          isRedact={isRedact}
          isCrop={isCrop}
          isStamp={isStamp}
          isPageManager={isPageManager}
          needsFiles={needsFiles}
          busy={busy}
          progress={progress}
          result={result}
          onPick={addFiles}
        />
      )}
    </ToolEditorLayout>
  )
}

// ─── Hint card for interactive tools ───
function HintCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/15 bg-blue-500/5 px-4 py-3 text-sm text-blue-700 dark:text-blue-300">
      <InfoIcon className="mt-0.5 size-3.5 shrink-0 opacity-70" />
      <span>{children}</span>
    </div>
  )
}

function CenterArea({
  tool,
  files,
  setFiles,
  run,
  canRun,
  isRedact,
  isCrop,
  isStamp,
  isPageManager,
  needsFiles,
  busy,
  progress,
  result,
  onPick,
}: {
  tool: ToolDef
  files: File[]
  setFiles: (f: File[]) => void
  run: () => void
  canRun: boolean
  isRedact: boolean
  isCrop: boolean
  isStamp: boolean
  isPageManager: boolean
  needsFiles: boolean
  busy: boolean
  progress: { note: string; pct: number } | null
  result: Result | null
  onPick: (files: File[]) => void
}) {
  const hasFiles = files.length > 0

  if (needsFiles && !hasFiles) {
    return (
      <EditorDropzone
        accept={tool.accept}
        multiple={tool.multiple}
        hint={tool.accept || "PDF"}
        label={tool.multiple ? "Drop your PDFs here" : "Drop your PDF here"}
        onPick={onPick}
      />
    )
  }

  if (tool.slug === "merge" && hasFiles && !result) {
    return (
      <div className="relative mx-auto w-full max-w-2xl p-5">
        {busy && <ProgressOverlay progress={progress} />}
        <MergeEditor files={files} setFiles={setFiles} run={run} busy={busy} canRun={canRun} onPick={onPick} />
      </div>
    )
  }

  if (isPageManager && files[0]) {
    return (
      <div className="mx-auto w-full max-w-5xl">
        <PdfPageManager file={files[0]} mode={tool.slug as PageMode} />
      </div>
    )
  }
  if (isCrop && files[0]) {
    return (
      <div className="mx-auto w-full max-w-3xl p-5">
        <PdfCropEditor file={files[0]} />
      </div>
    )
  }
  if (isStamp && files[0]) {
    return (
      <div className="mx-auto w-full max-w-2xl p-5">
        {tool.slug === "watermark" ? <WatermarkEditor file={files[0]} /> : <PageNumberEditor file={files[0]} />}
      </div>
    )
  }
  if (isRedact && files[0]) {
    return (
      <div className="mx-auto w-full max-w-3xl p-5">
        <RedactPanel file={files[0]} />
      </div>
    )
  }

  return (
    <div className="relative mx-auto w-full max-w-4xl p-5">
      {busy && <ProgressOverlay progress={progress} />}

      {result ? (
        <ResultArea result={result} />
      ) : (
        <div className="flex flex-col gap-3 animate-in fade-in">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/60">
              Preview {files.length > 1 ? `· ${files[0].name}` : ""}
            </span>
          </div>
          {files[0] && <InputPreview key={`${files[0].name}-${files[0].size}`} file={files[0]} />}
        </div>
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

function ResultArea({ result }: { result: Result }) {
  if (result.kind === "files") {
    const images = result.files.filter((f) => f.type.startsWith("image/"))
    const pdfs = result.files.filter((f) => !f.type.startsWith("image/"))
    return (
      <div className="flex flex-col gap-4 animate-editor-success">
        <SuccessHeader text={`Done — ${result.files.length} file${result.files.length > 1 ? "s" : ""} ready`} />
        {images.length > 1 ? <ImageThumbStrip files={images} /> : (
          <div className="flex flex-col gap-8">
            {pdfs.map((f, i) => (
              <div key={i} className="flex flex-col gap-3">
                {result.files.length > 1 && (
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground px-1">
                    <FileTextIcon className="size-4 text-emerald-600 dark:text-emerald-500" />
                    {f.name}
                  </div>
                )}
                <div className="overflow-hidden rounded-xl border border-emerald-500/20 shadow-sm shadow-emerald-500/5">
                  <OutputPreview file={f} />
                </div>
              </div>
            ))}
            {images.length === 1 && (
              <div className="overflow-hidden rounded-xl border border-emerald-500/20 shadow-sm shadow-emerald-500/5">
                <OutputPreview file={images[0]} />
              </div>
            )}
          </div>
        )}
      </div>
    )
  }
  if (result.kind === "ocr") {
    return (
      <div className="flex flex-col gap-4 animate-editor-success">
        <SuccessHeader text="OCR complete — searchable PDF ready" />
        <OutputPreview file={result.files[0]} />
        <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-border/40 bg-card/50 p-4 font-mono text-xs text-muted-foreground">
          {result.text}
        </pre>
      </div>
    )
  }
  if (result.kind === "text") {
    return (
      <div className="flex flex-col gap-3 animate-editor-success">
        <SuccessHeader text={result.title} />
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-xl border border-border/40 bg-card/50 p-4 font-mono text-xs text-muted-foreground">
          {result.body}
        </pre>
      </div>
    )
  }
  if (result.kind === "diff") {
    return (
      <div className="flex flex-col gap-3 animate-editor-success">
        <SuccessHeader text="Comparison" />
        <div className="max-h-[60vh] overflow-auto rounded-xl border border-border/40 bg-card/50 p-4 font-mono text-xs">
          {result.lines.map((l, i) => (
            <div
              key={i}
              className={cn(
                "rounded-sm px-1",
                l.type === "added" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                l.type === "removed" && "bg-destructive/10 text-destructive-foreground line-through",
              )}
            >
              <span className="select-none opacity-50">
                {l.type === "added" ? "+ " : l.type === "removed" ? "- " : "  "}
              </span>
              {l.text}
            </div>
          ))}
        </div>
      </div>
    )
  }
  return null
}

function SuccessHeader({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-7 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
        <CheckCircle2Icon className="size-4" />
      </div>
      <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{text}</span>
    </div>
  )
}

// ─── Options ───

function PdfOptions({
  tool,
  opts,
  setOpt,
  sigImage,
  onPickSig,
}: {
  tool: ToolDef
  opts: Record<string, string>
  setOpt: (k: string, v: string) => void
  sigImage: File | null
  onPickSig: () => void
}) {
  switch (tool.slug) {
    case "split":
      return <OptionField label="Page ranges" desc="Each range becomes a separate file (use commas or semicolons to separate)" value={opts.ranges} onChange={(v) => setOpt("ranges", v)} placeholder="e.g. 1-3, 4-10" />
    case "remove-pages":
      return <OptionField label="Pages to remove" desc="Specify individual pages or ranges" value={opts.spec} onChange={(v) => setOpt("spec", v)} placeholder="e.g. 2, 5-7" />
    case "extract-pages":
      return <OptionField label="Pages to extract" desc="Pull these pages into a new PDF" value={opts.spec} onChange={(v) => setOpt("spec", v)} placeholder="e.g. 1, 3-4" />
    case "organize":
      return <OptionField label="New page order" desc="Define the sequence of page numbers" value={opts.order} onChange={(v) => setOpt("order", v)} placeholder="e.g. 3, 1, 2, 4" />
    case "rotate":
      return <SegmentedChoice label="Rotation angle" value={opts.deg ?? "90"} onChange={(v) => setOpt("deg", v)} options={[["90", "90°"], ["180", "180°"], ["270", "270°"]]} />
    case "page-numbers":
      return <SegmentedChoice label="Position" value={opts.pos ?? "bottom-center"} onChange={(v) => setOpt("pos", v)} options={[["bottom-center", "Bottom center"], ["bottom-right", "Bottom right"], ["bottom-left", "Bottom left"], ["top-center", "Top center"], ["top-right", "Top right"], ["top-left", "Top left"]]} />
    case "watermark":
      return (
        <div className="flex flex-col gap-4">
          <OptionField label="Watermark text" value={opts.text} onChange={(v) => setOpt("text", v)} placeholder="CONFIDENTIAL" />
          <OptionField label="Opacity" desc="A value between 0 and 1" value={opts.opacity} onChange={(v) => setOpt("opacity", v)} placeholder="0.3" />
        </div>
      )
    case "crop":
      return <OptionField label="Inset (points)" desc="Uniform margin to trim from each edge" value={opts.inset} onChange={(v) => setOpt("inset", v)} placeholder="24" />
    case "ocr":
      return <SegmentedChoice label="OCR language" value={opts.lang ?? "eng"} onChange={(v) => setOpt("lang", v)} options={[["eng", "English"], ["spa", "Spanish"], ["fra", "French"], ["deu", "German"], ["ita", "Italian"], ["por", "Portuguese"]]} />
    case "compress":
      return <OptionField label="Quality (Image Compression)" desc="Lower values = smaller files (0.1 – 1.0)" value={opts.quality} onChange={(v) => setOpt("quality", v)} placeholder="0.6" />
    case "pdf-to-jpg":
    case "pdf-to-png":
      return <OptionField label="Render scale" desc="Higher = sharper output (1 – 4)" value={opts.scale} onChange={(v) => setOpt("scale", v)} placeholder="2" />
    case "unlock":
      return <OptionField label="Password" desc="Enter the PDF password if known" value={opts.password} onChange={(v) => setOpt("password", v)} placeholder="••••••" />
    case "html-to-pdf":
      return (
        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium text-foreground">Paste HTML</label>
          <p className="text-xs text-muted-foreground/70">Your HTML will be converted to a PDF document</p>
          <textarea
            value={opts.html ?? ""}
            onChange={(e) => setOpt("html", e.target.value)}
            placeholder="<h1>Hello</h1><p>Your content…</p>"
            className="min-h-40 w-full rounded-lg border border-input/60 bg-background px-3 py-2.5 font-mono text-xs outline-none transition-all duration-200 focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring/20"
          />
        </div>
      )
    case "protect":
      return (
        <div className="flex flex-col gap-4">
          <OptionField label="Password" desc="Required to open the protected PDF" value={opts.password} onChange={(v) => setOpt("password", v)} placeholder="••••••••" />
          <OptionField label="Owner password" desc="Controls permissions (optional)" value={opts.owner} onChange={(v) => setOpt("owner", v)} placeholder="defaults to the password above" />
        </div>
      )
    case "sign":
      return (
        <div className="flex flex-col gap-4">
          <OptionField label="Page number" desc="Which page to stamp the signature on" value={opts.page} onChange={(v) => setOpt("page", v)} placeholder="1" />
          <Button variant="outline" size="sm" onClick={onPickSig} className="gap-1.5 border-dashed">
            {sigImage ? `✓ ${sigImage.name}` : "Choose signature image (PNG/JPG)"}
          </Button>
        </div>
      )
    case "merge":
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-foreground">Ready to merge</p>
          <p className="text-xs text-muted-foreground/70">
            Arrange your files in the center area and click <strong>Run Merge PDF</strong> to combine them into a single PDF.
          </p>
        </div>
      )
    default:
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-foreground">Ready to go</p>
          <p className="text-xs text-muted-foreground/70">
            Upload your file and click <strong>Run {tool.title}</strong> to process it.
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

function MergeEditor({
  files,
  setFiles,
  run,
  busy,
  canRun,
  onPick,
}: {
  files: File[]
  setFiles: (f: File[]) => void
  run: () => void
  busy: boolean
  canRun: boolean
  onPick: (files: File[]) => void
}) {
  const [dragged, setDragged] = useState<number | null>(null)
  const addRef = useRef<HTMLInputElement>(null)

  return (
    <div className="flex flex-col gap-6 animate-in fade-in">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold tracking-tight">Arrange files</h2>
        <span className="text-sm text-muted-foreground">{files.length} file{files.length !== 1 && "s"}</span>
      </div>
      <div className="flex flex-col gap-2">
        {files.map((f, i) => (
          <div
            key={`${f.name}-${f.size}-${i}`}
            draggable
            onDragStart={(e) => {
              setDragged(i)
              e.dataTransfer.effectAllowed = "move"
            }}
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = "move"
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (dragged !== null && dragged !== i) {
                const newFiles = [...files]
                const [item] = newFiles.splice(dragged, 1)
                newFiles.splice(i, 0, item)
                setFiles(newFiles)
              }
              setDragged(null)
            }}
            className={cn(
              "group flex cursor-move items-center gap-4 rounded-xl border border-border/50 bg-card p-4 shadow-sm transition-all hover:border-primary/40 hover:shadow-md",
              dragged === i && "opacity-40"
            )}
          >
            <GripVerticalIcon className="size-5 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-primary/60" />
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-red-500/10 text-red-600 dark:text-red-400">
              <FileIcon className="size-5" />
            </div>
            <div className="flex-1 overflow-hidden">
              <p className="truncate font-medium">{f.name}</p>
              <p className="text-xs text-muted-foreground">{(f.size / 1024).toFixed(0)} KB</p>
            </div>
            <button
              onClick={() => setFiles(files.filter((_, j) => j !== i))}
              className="shrink-0 rounded-md p-2 text-muted-foreground/40 hover:bg-destructive/10 hover:text-destructive transition-colors"
            >
              <XIcon className="size-4" />
            </button>
          </div>
        ))}
      </div>
      <Button variant="outline" onClick={() => addRef.current?.click()} className="w-full gap-1.5 border-dashed">
        <PlusIcon className="size-4" />
        Add more files
      </Button>
      <input
        ref={addRef}
        type="file"
        accept="application/pdf"
        multiple
        hidden
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? [])
          if (picked.length) onPick(picked)
          e.currentTarget.value = ""
        }}
      />
      {files.length < 2 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/15 bg-amber-500/5 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0 opacity-70" />
          <span>Add at least <strong>2 PDF files</strong> to merge them together.</span>
        </div>
      )}
      <Button onClick={run} disabled={files.length < 2 || busy} className="h-12 w-full text-base shadow-sm">
        {busy ? <span className="animate-pulse">Processing…</span> : `Merge ${files.length} PDF${files.length !== 1 ? "s" : ""}`}
      </Button>
    </div>
  )
}

import JSZip from "jszip"

// ─── Split download toolbar ───
function SplitDownloadToolbar({ files }: { files: pdf.OutFile[] }) {
  const [merging, setMerging] = useState(false)

  const handleDownloadAll = useCallback(() => {
    pdf.downloadAll(files)
  }, [files])

  const handleDownloadMerged = useCallback(async () => {
    setMerging(true)
    try {
      const merged = await pdf.mergeSplitFiles(files)
      pdf.downloadFile(merged)
    } finally {
      setMerging(false)
    }
  }, [files])

  const [zipping, setZipping] = useState(false)
  const handleDownloadZip = useCallback(async () => {
    setZipping(true)
    try {
      const zip = new JSZip()
      files.forEach((f) => {
        zip.file(f.name, f.bytes)
      })
      const content = await zip.generateAsync({ type: "blob" })
      const url = URL.createObjectURL(content)
      const a = document.createElement("a")
      a.href = url
      a.download = `split_pages_${new Date().getTime()}.zip`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } finally {
      setZipping(false)
    }
  }, [files])

  return (
    <div className="flex flex-col gap-2 mt-2 pt-3 border-t border-border/40">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/60">
        Bulk download
      </span>
      <div className="grid grid-cols-1 gap-1.5">
        <Button
          size="sm"
          variant="outline"
          onClick={handleDownloadAll}
          className="gap-2 justify-start text-left"
        >
          <FilesIcon className="size-3.5 shrink-0" />
          <div className="flex flex-col items-start min-w-0">
            <span className="text-xs font-medium">Download all separately</span>
            <span className="text-[10px] text-muted-foreground">Each part as its own file</span>
          </div>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={handleDownloadMerged}
          disabled={merging || zipping}
          className="gap-2 justify-start text-left"
        >
          <MergeIcon className="size-3.5 shrink-0" />
          <div className="flex flex-col items-start min-w-0">
            <span className="text-xs font-medium">{merging ? "Merging…" : "Download as one PDF"}</span>
            <span className="text-[10px] text-muted-foreground">All parts combined in order</span>
          </div>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={handleDownloadZip}
          disabled={merging || zipping}
          className="gap-2 justify-start text-left"
        >
          <PackageIcon className="size-3.5 shrink-0" />
          <div className="flex flex-col items-start min-w-0">
            <span className="text-xs font-medium">{zipping ? "Zipping…" : "Download as ZIP"}</span>
            <span className="text-[10px] text-muted-foreground">All parts packed in a .zip file</span>
          </div>
        </Button>
      </div>
    </div>
  )
}
