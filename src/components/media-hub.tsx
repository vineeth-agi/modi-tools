"use client"

import { useCallback, useMemo, useRef, useState } from "react"
import { Link } from "@tanstack/react-router"
import {
  ArrowLeftIcon,
  CheckIcon,
  DownloadIcon,
  FileTextIcon,
  ImageIcon,
  LinkIcon,
  Music2Icon,
  SearchIcon,
  VolumeXIcon,
} from "lucide-react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Badge } from "./ui/badge"
import { Switch } from "./ui/switch"
import { cn } from "../lib/utils"

const PLATFORMS = [
  "YouTube",
  "Instagram",
  "Facebook",
  "TikTok",
  "X / Twitter",
  "Reddit",
  "Pinterest",
  "Vimeo",
  "+ 1800 more",
]

type MediaFormat = {
  id: string
  height: number | null
  width: number | null
  fps: number | null
  ext: string
  vcodec: string
  label: string
  filesize: number | null
  tbr: number | null
  hasAudio: boolean
  hasVideo: boolean
  url?: string | null
}

type MediaItem = {
  index: number
  title: string
  thumbnail: string | null
  durationSec: number | null
  uploader: string | null
  extractor: string | null
  isImage: boolean
  imageUrl: string | null
  previewUrl: string | null
  videoFormats: MediaFormat[]
  hasAudioTrack: boolean
  engine?: "ytdlp" | "social"
  directUrl?: string | null
}

type InfoResponse = {
  source: string
  webpageUrl: string
  multiple: boolean
  items: MediaItem[]
}

function fmtBytes(n: number | null): string {
  if (!n || n <= 0) return ""
  const u = ["B", "KB", "MB", "GB"]
  let i = 0
  let v = n
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`
}

function fmtDuration(sec: number | null): string {
  if (!sec || sec <= 0) return ""
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  const mm = String(m).padStart(h ? 2 : 1, "0")
  const sss = String(ss).padStart(2, "0")
  return h ? `${h}:${mm}:${sss}` : `${mm}:${sss}`
}

// Route social-engine preview media through our proxy so the browser isn't
// blocked by hotlink/referer protection (Pinterest, Instagram CDN, etc.).
function previewSrc(url: string | null | undefined, engine?: string): string | undefined {
  if (!url) return undefined
  return engine === "social" ? `/api/media/proxy?url=${encodeURIComponent(url)}` : url
}

export function MediaHub() {
  const [url, setUrl] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<InfoResponse | null>(null)

  const fetchInfo = useCallback(async () => {
    const value = url.trim()
    if (!value) return
    setLoading(true)
    setError(null)
    setInfo(null)
    try {
      const res = await fetch("/api/media/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: value }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error || "Could not read this link.")
        return
      }
      setInfo(data as InfoResponse)
    } catch {
      setError("Network error. Make sure the dev server is running.")
    } finally {
      setLoading(false)
    }
  }, [url])

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <header className="border-b border-border/60 px-6 py-5 sm:px-10">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary/70 to-primary/30 ring-1 ring-border/60">
                <DownloadIcon className="size-4 text-primary-foreground" />
              </div>
              <div>
                <h1 className="font-semibold text-lg tracking-tight leading-none">Modi Tools</h1>
                <p className="mt-1 font-mono text-[10px] text-muted-foreground uppercase tracking-[0.2em]">
                  Media · social video & image downloader
                </p>
              </div>
            </div>
            <Button render={<Link to="/" />} variant="ghost" size="sm">
              <ArrowLeftIcon />
              Home
            </Button>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex w-full items-center gap-2 rounded-lg border border-border/60 bg-background/60 px-3">
              <LinkIcon className="size-4 shrink-0 opacity-50" />
              <Input
                value={url}
                onChange={(e) => setUrl(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") fetchInfo()
                }}
                placeholder="Paste a link — YouTube, Instagram, TikTok, X, Facebook…"
                className="h-auto border-0 bg-transparent shadow-none before:hidden focus-visible:ring-0"
              />
            </div>
            <Button onClick={fetchInfo} loading={loading} disabled={!url.trim()} className="sm:w-36">
              <SearchIcon />
              Fetch media
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {PLATFORMS.map((p) => (
              <Badge key={p} variant="outline" size="sm" className="font-normal">
                {p}
              </Badge>
            ))}
          </div>
        </div>
      </header>

      <main className="flex-1 px-6 py-8 sm:px-10">
        <div className="mx-auto w-full max-w-5xl">
          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-destructive-foreground text-sm">
              {error}
            </div>
          )}

          {!info && !error && !loading && <EmptyState />}

          {loading && <SkeletonCard />}

          {info && (
            <div className="flex flex-col gap-6">
              {info.multiple && (
                <p className="text-muted-foreground text-sm">
                  Found {info.items.length} media items in this {info.source} link. Download any of them below.
                </p>
              )}
              {info.items.map((item) => (
                <MediaItemCard
                  key={`${item.index}-${item.title}`}
                  item={item}
                  sourceUrl={info.webpageUrl}
                  multiple={info.multiple}
                />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/60 py-20 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-foreground/[0.04] ring-1 ring-border/60">
        <DownloadIcon className="size-5 opacity-70" />
      </div>
      <h2 className="mt-4 font-medium text-base">Paste a link to get started</h2>
      <p className="mt-1 max-w-md text-muted-foreground text-sm">
        Fetch videos, reels, stories, and images in their original resolution. Preview before you download, pick a
        quality, or mute the audio.
      </p>
    </div>
  )
}

function SkeletonCard() {
  return (
    <div className="grid gap-5 rounded-xl border border-border/60 p-4 sm:grid-cols-[320px_1fr]">
      <div className="aspect-video w-full animate-pulse rounded-lg bg-foreground/[0.06]" />
      <div className="flex flex-col gap-3">
        <div className="h-5 w-2/3 animate-pulse rounded bg-foreground/[0.06]" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-foreground/[0.06]" />
        <div className="mt-2 grid grid-cols-3 gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-foreground/[0.06]" />
          ))}
        </div>
      </div>
    </div>
  )
}

type Choice =
  | { kind: "video"; height: number | null; label: string; formatId: string; needsAudio: boolean; url?: string | null }
  | { kind: "audio" }
  | { kind: "transcribe" }
  | { kind: "image" }

function MediaItemCard({
  item,
  sourceUrl,
  multiple,
}: {
  item: MediaItem
  sourceUrl: string
  multiple: boolean
}) {
  const defaultChoice: Choice = item.isImage
    ? { kind: "image" }
    : item.videoFormats[0]
      ? {
          kind: "video",
          height: item.videoFormats[0].height,
          label: item.videoFormats[0].label,
          formatId: item.videoFormats[0].id,
          needsAudio: !item.videoFormats[0].hasAudio,
          url: item.videoFormats[0].url ?? null,
        }
      : { kind: "audio" }

  const [choice, setChoice] = useState<Choice>(defaultChoice)
  const [mute, setMute] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [stage, setStage] = useState<string | null>(null)
  const [speed, setSpeed] = useState<string | null>(null)
  const [eta, setEta] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [dlError, setDlError] = useState<string | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const [transcriptText, setTranscriptText] = useState<string | null>(null)

  const isAudio = choice.kind === "audio"
  const isTranscribe = choice.kind === "transcribe"
  const muteDisabled = item.isImage || isAudio || isTranscribe

  // Group every available format by resolution so each row lists its codec
  // variants (e.g. 1080p → H.264 / VP9 / AV1).
  const groupedFormats = useMemo(() => {
    const map = new Map<number, MediaFormat[]>()
    for (const f of item.videoFormats) {
      const h = f.height ?? 0
      const arr = map.get(h) ?? []
      arr.push(f)
      map.set(h, arr)
    }
    return [...map.entries()].sort((a, b) => b[0] - a[0])
  }, [item.videoFormats])

  const triggerSave = useCallback((jobId: string) => {
    // The result endpoint streams the already-prepared file with a
    // Content-Disposition, so a plain navigation triggers the browser download.
    const a = document.createElement("a")
    a.href = `/api/media/result?job=${encodeURIComponent(jobId)}`
    a.rel = "noopener"
    document.body.appendChild(a)
    a.click()
    a.remove()
  }, [])

  const download = useCallback(async () => {
    setDownloading(true)
    setDlError(null)
    setProgress(null)
    setSpeed(null)
    setEta(null)
    setStage("starting")
    setTranscriptText(null)
    
    // Capture the current kind for the interval closure
    const currentKind = choice.kind

    try {
      // For the social engine, send the exact media URL for the chosen option.
      const socialDirectUrl =
        (item as any).engine === "social"
          ? choice.kind === "video"
            ? choice.url ?? item.directUrl ?? null
            : choice.kind === "image"
              ? item.imageUrl ?? item.directUrl ?? null
              : item.directUrl ?? null
          : null

      const res = await fetch("/api/media/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: sourceUrl,
          height: choice.kind === "video" ? choice.height : null,
          formatId: choice.kind === "video" ? choice.formatId : null,
          needsAudio: choice.kind === "video" ? choice.needsAudio : true,
          audioOnly: choice.kind === "audio" || choice.kind === "transcribe",
          isImage: choice.kind === "image",
          mute: mute && !muteDisabled,
          transcribe: choice.kind === "transcribe",
          filename: item.title,
          playlistItem: multiple ? item.index : null,
          engine: item.engine ?? "ytdlp",
          directUrl: socialDirectUrl,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.jobId) {
        setDlError(data?.error || "Could not start the download.")
        setDownloading(false)
        return
      }

      const jobId: string = data.jobId

      // Poll live progress until the job finishes or errors out.
      pollRef.current = setInterval(async () => {
        try {
          const pr = await fetch(`/api/media/progress?job=${encodeURIComponent(jobId)}`)
          if (!pr.ok) return
          const p = await pr.json()
          setStage(p.stage)
          setProgress(p.percent)
          setSpeed(p.speed)
          setEta(p.eta)

          if (p.done) {
            if (pollRef.current) clearInterval(pollRef.current)
            pollRef.current = null
            if (p.error) {
              setDlError(p.error)
              setDownloading(false)
            } else if (currentKind === "transcribe") {
              setTranscriptText(p.transcript || "No speech detected in this audio.")
              setStage("done")
              setDownloading(false)
            } else {
              triggerSave(jobId)
              setProgress(100)
              setStage("done")
              setDownloading(false)
            }
          }
        } catch {
          /* transient poll error, keep trying */
        }
      }, 500)
    } catch {
      setDlError("Network error. Please try again.")
      setDownloading(false)
    }
  }, [choice, mute, muteDisabled, sourceUrl, item.title, item.index, item.engine, item.directUrl, multiple, triggerSave])

  const stageLabel = (() => {
    switch (stage) {
      case "starting":
        return "Starting…"
      case "downloading":
        return progress != null
          ? `Downloading ${progress}%${speed ? ` · ${speed}` : ""}${eta ? ` · ETA ${eta}` : ""}`
          : "Downloading…"
      case "merging":
        return "Merging audio + video…"
      case "muting":
        return "Removing audio…"
      case "transcribing":
        return "Transcribing audio (this may take a minute)…"
      case "done":
        return "Ready"
      default:
        return "Working…"
    }
  })()

  return (
    <div className="grid gap-5 rounded-xl border border-border/60 bg-foreground/[0.01] p-4 sm:grid-cols-[320px_1fr]">
      {/* Preview */}
      <div className="flex flex-col gap-2">
        <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-border/60 bg-black/40">
          {item.isImage && item.imageUrl ? (
            <img
              src={previewSrc(item.imageUrl, item.engine)}
              alt={item.title}
              referrerPolicy="no-referrer"
              className="size-full object-contain"
            />
          ) : item.previewUrl ? (
            <video
              src={previewSrc(item.previewUrl, item.engine)}
              poster={previewSrc(item.thumbnail, item.engine)}
              controls
              playsInline
              className="size-full object-contain"
            />
          ) : item.thumbnail ? (
            <img
              src={previewSrc(item.thumbnail, item.engine)}
              alt={item.title}
              referrerPolicy="no-referrer"
              className="size-full object-cover"
            />
          ) : (
            <div className="flex size-full items-center justify-center text-muted-foreground">
              {item.isImage ? <ImageIcon className="size-8 opacity-50" /> : <FileTextIcon className="size-8 opacity-50" />}
            </div>
          )}
          {item.durationSec ? (
            <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-white">
              {fmtDuration(item.durationSec)}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          {item.extractor && (
            <Badge variant="secondary" size="sm" className="font-normal">
              {item.extractor}
            </Badge>
          )}
          {item.uploader && <span className="truncate">{item.uploader}</span>}
        </div>
        
        {transcriptText && (
          <div className="mt-2 flex animate-in fade-in flex-col gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
            <div className="flex items-center justify-between">
              <span className="font-medium text-primary">Transcript</span>
              <Button 
                variant="outline" 
                size="sm" 
                className="h-8 gap-1.5 border-primary/20 bg-background"
                onClick={() => {
                  const blob = new Blob([transcriptText], { type: "text/plain" })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement("a")
                  a.href = url
                  a.download = `${item.title.replace(/[^\w-]/g, "_")}-transcript.txt`
                  a.click()
                  URL.revokeObjectURL(url)
                }}
              >
                <DownloadIcon className="size-3.5" />
                Save .txt
              </Button>
            </div>
            <pre className="max-h-60 w-full overflow-y-auto whitespace-pre-wrap rounded-md border border-border/50 bg-background/50 p-3 text-sm text-foreground">
              {transcriptText}
            </pre>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h3 className="line-clamp-2 font-medium text-sm leading-snug">{item.title}</h3>
        </div>

        {!item.isImage && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-[0.2em]">
                Quality
              </span>
              {item.videoFormats[0]?.height ? (
                <span className="text-muted-foreground text-xs">
                  Original up to {item.videoFormats[0].label}
                </span>
              ) : null}
            </div>
            <p className="-mt-1 text-[11px] text-muted-foreground/80">
              Every download is saved as an <span className="font-medium text-foreground">.mp4</span>. H.264 plays on any
              device; VP9 / AV1 give higher resolutions at smaller sizes but need a modern player.
            </p>
            <div className="flex flex-col gap-3">
              {groupedFormats.map(([height, fmts]) => (
                <div key={height} className="flex flex-col gap-1.5">
                  <div className="flex items-baseline gap-2">
                    <span className="font-medium text-sm">{fmts[0].label}</span>
                    <span className="font-mono text-[10px] text-muted-foreground/70">
                      {fmts.length} format{fmts.length > 1 ? "s" : ""}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {fmts.map((f) => {
                      const selected = choice.kind === "video" && choice.formatId === f.id
                      return (
                        <QualityButton
                          key={f.id}
                          selected={selected}
                          title={f.vcodec || "Video"}
                          tag={f.vcodec === "H.264" ? "MP4 · plays everywhere" : undefined}
                          subtitle={["MP4", fmtBytes(f.filesize)].filter(Boolean).join(" · ")}
                          onClick={() =>
                            setChoice({
                              kind: "video",
                              height: f.height,
                              label: f.label,
                              formatId: f.id,
                              needsAudio: !f.hasAudio,
                              url: f.url ?? null,
                            })
                          }
                        />
                      )
                    })}
                  </div>
                </div>
              ))}
              {item.hasAudioTrack && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-medium text-sm">Audio & Text</span>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <QualityButton
                      selected={isAudio}
                      title="Audio only"
                      subtitle="MP3"
                      icon={<Music2Icon className="size-3.5" />}
                      onClick={() => setChoice({ kind: "audio" })}
                    />
                    <QualityButton
                      selected={isTranscribe}
                      title="Transcribe (AI)"
                      subtitle="Extract text"
                      icon={<FileTextIcon className="size-3.5" />}
                      onClick={() => setChoice({ kind: "transcribe" })}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {!item.isImage && (
          <label
            data-slot="label"
            className={cn(
              "flex w-fit items-center gap-2.5 rounded-lg border border-border/60 px-3 py-2 text-sm",
              muteDisabled && "opacity-50",
            )}
          >
            <Switch checked={mute} onCheckedChange={setMute} disabled={muteDisabled} />
            <span className="flex items-center gap-1.5">
              <VolumeXIcon className="size-4 opacity-70" />
              Mute audio (download video without sound)
            </span>
          </label>
        )}

        {dlError && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive-foreground text-xs">
            {dlError}
          </div>
        )}

        {downloading && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground text-xs">{stageLabel}</span>
              {progress != null && stage === "downloading" ? (
                <span className="font-mono text-muted-foreground text-xs tabular-nums">{progress}%</span>
              ) : null}
            </div>
            <div className="block h-1.5 w-full overflow-hidden rounded-full bg-input">
              <div
                className={cn(
                  "h-full rounded-full bg-primary transition-all duration-300",
                  progress == null && "w-2/5 animate-pulse",
                )}
                style={progress != null ? { width: `${progress}%` } : undefined}
              />
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button onClick={download} loading={downloading} className="min-w-40">
            {isTranscribe ? (
              <>
                <FileTextIcon /> Generate Transcript
              </>
            ) : (
              <>
                <DownloadIcon />
                {item.isImage
                  ? "Download image"
                  : isAudio
                    ? "Download MP3"
                    : `Download ${choice.kind === "video" ? choice.label : ""}${mute ? " · muted" : ""}`}
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}

function QualityButton({
  selected,
  title,
  subtitle,
  icon,
  tag,
  onClick,
}: {
  selected: boolean
  title: string
  subtitle?: string
  icon?: React.ReactNode
  tag?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors",
        selected
          ? "border-primary/60 bg-primary/10 text-foreground"
          : "border-border/60 text-muted-foreground hover:bg-foreground/[0.03] hover:text-foreground",
      )}
    >
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 font-medium text-sm">
          {icon}
          {title}
          {tag ? (
            <span className="rounded bg-emerald-500/15 px-1 py-px font-mono text-[8px] text-emerald-600 uppercase tracking-wide dark:text-emerald-400">
              {tag}
            </span>
          ) : null}
        </span>
        {subtitle ? <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span> : null}
      </span>
      {selected ? <CheckIcon className="size-4 shrink-0 text-primary" /> : null}
    </button>
  )
}
