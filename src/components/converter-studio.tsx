"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Link } from "@tanstack/react-router"
import {
  ArrowLeftIcon,
  CpuIcon,
  DownloadIcon,
  FilmIcon,
  Loader2Icon,
  MonitorIcon,
  Music2Icon,
  TriangleAlertIcon,
  UploadCloudIcon,
  XIcon,
} from "lucide-react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { cn } from "../lib/utils"
import * as conv from "../lib/converter-engine"
import * as server from "../lib/server-convert"
import type { OutFile, SizeVerdict } from "../lib/converter-engine"

type Op = "convert" | "audio" | "compress" | "trim" | "gif" | "mute"
type Engine = "browser" | "server"

const OPS: { id: Op; label: string }[] = [
  { id: "convert", label: "Convert" },
  { id: "audio", label: "Extract audio" },
  { id: "compress", label: "Compress" },
  { id: "trim", label: "Trim" },
  { id: "gif", label: "To GIF" },
  { id: "mute", label: "Mute" },
]

const VIDEO_TARGETS = ["mp4", "webm", "mov", "mkv", "avi"]
const AUDIO_TARGETS = ["mp3", "wav", "aac", "m4a", "ogg", "flac"]

export function ConverterStudio() {
  const [file, setFile] = useState<File | null>(null)
  const [verdict, setVerdict] = useState<SizeVerdict | null>(null)
  const [engine, setEngine] = useState<Engine>("browser")
  const [op, setOp] = useState<Op>("convert")

  const [convertTarget, setConvertTarget] = useState("mp4")
  const [audioTarget, setAudioTarget] = useState("mp3")
  const [crf, setCrf] = useState(26)
  const [scale, setScale] = useState<string>("0")
  const [trimStart, setTrimStart] = useState("00:00:00")
  const [trimEnd, setTrimEnd] = useState("")
  const [gifFps, setGifFps] = useState(12)
  const [gifWidth, setGifWidth] = useState(480)
  const [gifStart, setGifStart] = useState("")
  const [gifDuration, setGifDuration] = useState("")

  const [running, setRunning] = useState(false)
  const [phase, setPhase] = useState<"uploading" | "processing" | null>(null)
  const [uploadPct, setUploadPct] = useState(0)
  const [progress, setProgress] = useState<{ stage: string; percent: number | null; speed?: string | null; fps?: string | null } | null>(null)
  const [logs, setLogs] = useState<string[]>([])
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const [result, setResult] = useState<OutFile | null>(null) // browser result
  const [resultUrl, setResultUrl] = useState<string | null>(null)
  const [serverReady, setServerReady] = useState<{ jobId: string; filename: string } | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const serverJobRef = useRef<string | null>(null)
  const startRef = useRef(0)

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setElapsed(Math.round((Date.now() - startRef.current) / 1000)), 500)
    return () => clearInterval(id)
  }, [running])

  useEffect(() => {
    return () => {
      if (resultUrl) URL.revokeObjectURL(resultUrl)
    }
  }, [resultUrl])

  const onPick = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    setFile(f)
    const v = conv.checkSize(f)
    setVerdict(v)
    // Auto-route: large files → native (server) engine; small → in-browser.
    setEngine(f.size > conv.SIZE_WARN ? "server" : "browser")
    setResult(null)
    setResultUrl(null)
    setServerReady(null)
    setError(null)
    setLogs([])
  }, [])

  const browserBlocked = engine === "browser" && verdict?.level === "block"

  function paramsForOp(): Record<string, unknown> {
    switch (op) {
      case "convert":
        return { target: convertTarget }
      case "audio":
        return { target: audioTarget }
      case "compress":
        return { crf, scale: scale === "0" ? null : Number(scale) }
      case "trim":
        return { start: trimStart, end: trimEnd }
      case "gif":
        return { fps: gifFps, width: gifWidth, start: gifStart, duration: gifDuration }
      default:
        return {}
    }
  }

  const runBrowser = useCallback(
    async (signal: AbortSignal) => {
      if (!file) return
      const opts: conv.RunOpts = {
        signal,
        onProgress: (info) => setProgress(info),
        onLog: (line) => setLogs((prev) => (prev.length > 300 ? [...prev.slice(-300), line] : [...prev, line])),
      }
      let out: OutFile
      switch (op) {
        case "convert": out = await conv.convert(file, convertTarget, opts); break
        case "audio": out = await conv.extractAudio(file, audioTarget, opts); break
        case "compress": out = await conv.compressVideo(file, { crf, scale: scale === "0" ? null : Number(scale), target: "mp4" }, opts); break
        case "trim": out = await conv.trim(file, { start: trimStart, end: trimEnd, target: file.name.split(".").pop() || "mp4" }, opts); break
        case "gif": out = await conv.toGif(file, { fps: gifFps, width: gifWidth, start: gifStart, duration: gifDuration }, opts); break
        case "mute": out = await conv.mute(file, opts); break
        default: throw new Error("Unknown operation")
      }
      setResult(out)
      setResultUrl(conv.blobUrl(out))
    },
    [file, op, convertTarget, audioTarget, crf, scale, trimStart, trimEnd, gifFps, gifWidth, gifStart, gifDuration],
  )

  const runServer = useCallback(
    async (signal: AbortSignal) => {
      if (!file) return
      setPhase("uploading")
      setUploadPct(0)
      const { uploadId } = await server.uploadFile(file, (frac) => setUploadPct(Math.round(frac * 100)), signal)
      setPhase("processing")
      setProgress({ stage: "Starting", percent: null })
      const jobId = await server.startJob(uploadId, op, paramsForOp())
      serverJobRef.current = jobId
      const final = await server.pollProgress(
        jobId,
        (p) => setProgress({ stage: p.stage, percent: p.percent, speed: p.speed, fps: p.fps }),
        signal,
      )
      setServerReady({ jobId, filename: final.filename || "output" })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [file, op, convertTarget, audioTarget, crf, scale, trimStart, trimEnd, gifFps, gifWidth, gifStart, gifDuration],
  )

  const run = useCallback(async () => {
    if (!file || browserBlocked) return
    const controller = new AbortController()
    abortRef.current = controller
    serverJobRef.current = null
    startRef.current = Date.now()
    setRunning(true)
    setError(null)
    setResult(null)
    setResultUrl(null)
    setServerReady(null)
    setLogs([])
    setElapsed(0)
    setUploadPct(0)
    setProgress({ stage: "Starting", percent: null })
    try {
      if (engine === "server") await runServer(controller.signal)
      else await runBrowser(controller.signal)
    } catch (e: any) {
      if (conv.isCanceled(e) || e?.name === "AbortError") setError(null)
      else setError(e?.message ?? "Conversion failed.")
    } finally {
      setRunning(false)
      setPhase(null)
      setProgress(null)
      abortRef.current = null
    }
  }, [file, browserBlocked, engine, runServer, runBrowser])

  const cancel = useCallback(() => {
    abortRef.current?.abort()
    if (engine === "server") {
      if (serverJobRef.current) server.cancelJob(serverJobRef.current)
    } else {
      conv.cancelEngine()
    }
  }, [engine])

  const progressLabel = (() => {
    if (phase === "uploading") return `Uploading to this computer — ${uploadPct}%`
    if (!progress) return ""
    const sp = progress.speed ? ` · ${progress.speed}` : ""
    const fps = progress.fps ? ` · ${progress.fps} fps` : ""
    return `${progress.stage}${progress.percent != null ? ` — ${progress.percent}%` : "…"}${sp}${fps}`
  })()

  const shownPct = phase === "uploading" ? uploadPct : progress?.percent ?? null

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <header className="border-b border-border/60 px-6 py-5 sm:px-10">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary/70 to-primary/30 ring-1 ring-border/60">
              <FilmIcon className="size-4 text-primary-foreground" />
            </div>
            <div>
              <h1 className="font-semibold text-lg tracking-tight leading-none">Modi Tools</h1>
              <p className="mt-1 font-mono text-[10px] text-muted-foreground uppercase tracking-[0.2em]">
                Convert · audio & video — in-browser or native
              </p>
            </div>
          </div>
          <Button render={<Link to="/" />} variant="ghost" size="sm">
            <ArrowLeftIcon />
            Home
          </Button>
        </div>
      </header>

      <main className="flex-1 px-6 py-8 sm:px-10">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          {/* Upload */}
          <div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-10 text-muted-foreground transition-colors hover:border-foreground/40 hover:bg-foreground/[0.02]"
            >
              <UploadCloudIcon className="size-6" />
              <span className="text-sm">{file ? "Choose a different file" : "Select an audio or video file"}</span>
              <span className="font-mono text-[10px] uppercase tracking-widest opacity-60">
                MP4 · MOV · WEBM · MKV · MP3 · WAV · AAC · …
              </span>
            </button>
            <input
              ref={inputRef}
              type="file"
              data-testid="tool-file-input"
              accept="video/*,audio/*,.mp4,.webm,.mov,.mkv,.avi,.mp3,.wav,.aac,.m4a,.ogg,.flac"
              className="sr-only"
              onChange={onPick}
            />
            {file && (
              <div className="mt-2 flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-sm">
                <Music2Icon className="size-3.5 shrink-0 opacity-60" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{conv.fmtBytes(file.size)}</span>
                <button type="button" onClick={() => { setFile(null); setVerdict(null) }} className="shrink-0 text-muted-foreground hover:text-foreground">
                  <XIcon className="size-3.5" />
                </button>
              </div>
            )}
          </div>

          {file && (
            <>
              {/* Engine selector */}
              <div className="flex flex-col gap-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground/80">Engine</span>
                <div className="grid gap-2 sm:grid-cols-2">
                  <EngineCard
                    active={engine === "browser"}
                    disabled={running}
                    icon={<CpuIcon className="size-4" />}
                    title="In-browser"
                    desc="100% private, no upload. Best up to ~2 GB."
                    onClick={() => setEngine("browser")}
                  />
                  <EngineCard
                    active={engine === "server"}
                    disabled={running}
                    icon={<MonitorIcon className="size-4" />}
                    title="This computer"
                    desc="Native ffmpeg — fast, all cores, any size."
                    onClick={() => setEngine("server")}
                  />
                </div>
              </div>

              {/* Size / engine notes */}
              {engine === "browser" && verdict?.message && (
                <Banner level={verdict.level === "block" ? "error" : "warn"}>{verdict.message}</Banner>
              )}
              {engine === "server" && (
                <Banner level="info">
                  Processed by native ffmpeg on the machine running this app — nothing is sent to the internet. The file
                  is uploaded to the local server and needs roughly 2× its size in free disk space. Large files take a
                  while.
                </Banner>
              )}

              {/* Operation */}
              <div className="flex flex-wrap gap-1.5">
                {OPS.map((o) => (
                  <Toggle key={o.id} active={op === o.id} onClick={() => setOp(o.id)} disabled={running}>
                    {o.label}
                  </Toggle>
                ))}
              </div>

              {/* Options */}
              <div className="rounded-xl border border-border/60 bg-foreground/[0.01] p-4">
                {op === "convert" && (
                  <FormatPicker label="Convert to" groups={[["Video", VIDEO_TARGETS], ["Audio", AUDIO_TARGETS]]} value={convertTarget} onChange={setConvertTarget} />
                )}
                {op === "audio" && (
                  <FormatPicker label="Audio format" groups={[["Audio", AUDIO_TARGETS]]} value={audioTarget} onChange={setAudioTarget} />
                )}
                {op === "compress" && (
                  <div className="flex flex-col gap-4">
                    <Field label={`Quality (CRF ${crf} — lower = better quality, larger file)`}>
                      <input type="range" min={18} max={35} value={crf} onChange={(e) => setCrf(Number(e.target.value))} className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-input accent-primary" />
                    </Field>
                    <Field label="Resolution">
                      <div className="flex flex-wrap gap-1.5">
                        {[["0", "Original"], ["1080", "1080p"], ["720", "720p"], ["480", "480p"], ["360", "360p"]].map(([v, l]) => (
                          <Toggle key={v} active={scale === v} onClick={() => setScale(v)}>{l}</Toggle>
                        ))}
                      </div>
                    </Field>
                  </div>
                )}
                {op === "trim" && (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Start (HH:MM:SS)"><Input value={trimStart} onChange={(e) => setTrimStart(e.target.value)} placeholder="00:00:00" /></Field>
                    <Field label="End (HH:MM:SS)"><Input value={trimEnd} onChange={(e) => setTrimEnd(e.target.value)} placeholder="00:00:30" /></Field>
                  </div>
                )}
                {op === "gif" && (
                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={`Frame rate (${gifFps} fps)`}>
                        <input type="range" min={5} max={30} value={gifFps} onChange={(e) => setGifFps(Number(e.target.value))} className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-input accent-primary" />
                      </Field>
                      <Field label={`Width (${gifWidth}px)`}>
                        <input type="range" min={160} max={1080} step={20} value={gifWidth} onChange={(e) => setGifWidth(Number(e.target.value))} className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-input accent-primary" />
                      </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Start (optional)"><Input value={gifStart} onChange={(e) => setGifStart(e.target.value)} placeholder="00:00:02" /></Field>
                      <Field label="Duration sec (optional)"><Input value={gifDuration} onChange={(e) => setGifDuration(e.target.value)} placeholder="5" /></Field>
                    </div>
                  </div>
                )}
                {op === "mute" && <p className="text-sm text-muted-foreground">Removes the audio track and keeps the video as-is.</p>}
              </div>

              {error && (
                <div className="flex flex-col gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive-foreground text-sm">
                  <span className="font-medium">Conversion failed</span>
                  <pre className="max-h-32 overflow-auto whitespace-pre-wrap font-mono text-[11px] opacity-90">{error}</pre>
                </div>
              )}

              {/* Progress */}
              {running && (
                <div className="flex flex-col gap-2 rounded-lg border border-border/60 bg-foreground/[0.02] p-3">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                      <Loader2Icon className="size-4 shrink-0 animate-spin" />
                      <span className="truncate">{progressLabel}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{elapsed}s</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-input">
                    <div
                      className={cn("h-full rounded-full bg-primary transition-all", shownPct == null && "w-1/3 animate-pulse")}
                      style={shownPct != null ? { width: `${shownPct}%` } : undefined}
                    />
                  </div>
                  {engine === "browser" ? (
                    <p className="text-[11px] text-muted-foreground/70">First run loads the engine (~31 MB, one-time). Runs locally; large files are slow.</p>
                  ) : (
                    <p className="text-[11px] text-muted-foreground/70">Uploading to the local server, then converting with native ffmpeg.</p>
                  )}
                  {logs.length > 0 && (
                    <details className="mt-1">
                      <summary className="cursor-pointer select-none text-[11px] text-muted-foreground hover:text-foreground">ffmpeg log</summary>
                      <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-foreground/[0.04] p-2 font-mono text-[10px] text-muted-foreground">{logs.slice(-40).join("\n")}</pre>
                    </details>
                  )}
                </div>
              )}

              {/* Browser result */}
              {result && resultUrl && (
                <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                  <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                    Done — {result.name} · {conv.fmtBytes(result.bytes.byteLength)}{file ? ` (was ${conv.fmtBytes(file.size)})` : ""}
                  </span>
                  <ResultPreview file={result} url={resultUrl} />
                  <Button onClick={() => conv.downloadFile(result)} className="w-fit"><DownloadIcon /> Download {result.name}</Button>
                </div>
              )}

              {/* Server result */}
              {serverReady && (
                <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                  <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                    Done — {serverReady.filename} is ready on the server.
                  </span>
                  <Button onClick={() => server.downloadResult(serverReady.jobId)} className="w-fit">
                    <DownloadIcon /> Download {serverReady.filename}
                  </Button>
                  <p className="text-[11px] text-muted-foreground/70">Streams straight to disk. The temp file is removed after download.</p>
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center justify-end gap-2">
                {running ? (
                  <Button variant="destructive-outline" onClick={cancel}><XIcon /> Cancel</Button>
                ) : (
                  <Button onClick={run} disabled={browserBlocked} className="min-w-40">Run {OPS.find((o) => o.id === op)?.label}</Button>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function EngineCard({
  active,
  disabled,
  icon,
  title,
  desc,
  onClick,
}: {
  active: boolean
  disabled?: boolean
  icon: React.ReactNode
  title: string
  desc: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors disabled:opacity-50",
        active ? "border-primary bg-primary/10" : "border-border/60 hover:bg-foreground/[0.03]",
      )}
    >
      <span className={cn("mt-0.5 flex size-7 items-center justify-center rounded-md", active ? "bg-primary/20 text-primary" : "bg-foreground/[0.05] text-muted-foreground")}>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-[11px] text-muted-foreground">{desc}</span>
      </span>
    </button>
  )
}

function Banner({ level, children }: { level: "info" | "warn" | "error"; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm",
        level === "error"
          ? "border-destructive/30 bg-destructive/10 text-destructive-foreground"
          : level === "warn"
            ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
            : "border-border/60 bg-foreground/[0.02] text-muted-foreground",
      )}
    >
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  )
}

function ResultPreview({ file, url }: { file: OutFile; url: string }) {
  if (file.type.startsWith("video/")) return <video src={url} controls playsInline className="max-h-64 w-full rounded-lg bg-black/40" />
  if (file.type === "image/gif") return <img src={url} alt={file.name} className="max-h-64 rounded-lg object-contain" />
  if (file.type.startsWith("audio/")) return <audio src={url} controls className="w-full" />
  return null
}

function FormatPicker({
  label,
  groups,
  value,
  onChange,
}: {
  label: string
  groups: [string, string[]][]
  value: string
  onChange: (v: string) => void
}) {
  return (
    <Field label={label}>
      <div className="flex flex-col gap-2">
        {groups.map(([group, formats]) => (
          <div key={group} className="flex flex-wrap items-center gap-1.5">
            <span className="w-12 font-mono text-[10px] uppercase tracking-wider text-muted-foreground/70">{group}</span>
            {formats.map((f) => (
              <Toggle key={f} active={value === f} onClick={() => onChange(f)}>{f.toUpperCase()}</Toggle>
            ))}
          </div>
        ))}
      </div>
    </Field>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

function Toggle({
  active,
  onClick,
  disabled,
  children,
}: {
  active: boolean
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "rounded-md border px-2.5 py-1 text-sm transition-colors disabled:opacity-50",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-foreground/[0.04]",
      )}
    >
      {children}
    </button>
  )
}
