// Social media downloader API powered by yt-dlp (via youtube-dl-exec) + ffmpeg.
// Supports YouTube, Facebook, Instagram (reels/posts/stories/profile pics),
// X/Twitter, TikTok and 1800+ other sites that yt-dlp can extract.
//
// Download uses a job model so the UI can show LIVE progress:
//   POST /api/media/info      -> metadata + every available resolution + preview
//   POST /api/media/prepare   -> starts a download job, returns { jobId }
//   GET  /api/media/progress  -> { stage, percent, speed, eta, done, error }
//   GET  /api/media/result    -> streams the finished file (and cleans up)
import { Hono } from "hono"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { createReadStream } from "node:fs"
import { mkdir, readdir, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import youtubedl from "youtube-dl-exec"
import ffmpegPath from "ffmpeg-static"
import { socialInfo, socialSupported, type SocialItem } from "./social-engine"

export const app = new Hono()

const FFMPEG = (ffmpegPath as unknown as string) || "ffmpeg"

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
  engine: "ytdlp" | "social"
  directUrl: string | null
}

// NOTE: youtube-dl-exec turns `someFlag: false` into `--no-some-flag`, so only
// ever pass booleans that are `true`. Omit a flag entirely to leave it unset.
const COMMON = {
  noWarnings: true,
  noCheckCertificates: true,
  addHeader: ["user-agent:Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"],
} as const

const ALLOWED_BROWSERS = new Set([
  "chrome",
  "edge",
  "firefox",
  "brave",
  "opera",
  "vivaldi",
  "chromium",
  "safari",
  "whale",
])

// Build yt-dlp cookie options from a request body. Supports either reading
// cookies straight from an installed browser, or a cookies.txt file path.
function cookieOpts(body: any): Record<string, unknown> {
  const o: Record<string, unknown> = {}
  const browser = String(body?.cookiesFromBrowser || "").trim().toLowerCase()
  const file = String(body?.cookiesFile || "").trim()
  if (browser && ALLOWED_BROWSERS.has(browser)) o.cookiesFromBrowser = browser
  else if (file) o.cookies = file
  return o
}

// Detect errors that mean "you need to be logged in / provide cookies".
function isAuthError(msg: string): boolean {
  return /cookies|log[\s-]?in|logged[\s-]?in|empty media response|sign in|login required|private|rate.?limit|requires authentication|account|HTTP Error 401|HTTP Error 403/i.test(
    msg,
  )
}

function heightLabel(h: number | null, fps: number | null): string {
  if (!h) return "Auto"
  const base = `${h}p`
  return fps && fps >= 50 ? `${base}${Math.round(fps)}` : base
}

function buildFormats(info: any): MediaFormat[] {
  const raw: any[] = Array.isArray(info?.formats) ? info.formats : []
  const duration: number | null = typeof info?.duration === "number" ? info.duration : null

  // Best estimate of a stream's byte size: real filesize > approx > tbr*duration.
  const sizeOf = (f: any): number | null => {
    if (f?.filesize) return f.filesize
    if (f?.filesize_approx) return f.filesize_approx
    if (f?.tbr && duration) return Math.round((f.tbr * 1000) / 8) * duration
    return null
  }

  const videos = raw.filter((f) => f && f.vcodec && f.vcodec !== "none" && (f.height || f.width))

  // Best audio stream size — folded into video-only sizes so the displayed
  // number reflects the final muxed file the user actually receives.
  const audioSizes = raw
    .filter((f) => (!f.vcodec || f.vcodec === "none") && f.acodec && f.acodec !== "none")
    .map((f) => sizeOf(f) ?? 0)
    .filter((n) => n > 0)
  const bestAudioBytes = audioSizes.length ? Math.max(...audioSizes) : 0

  const shortCodec = (v: string): string => {
    const s = String(v || "").toLowerCase()
    if (s.startsWith("avc") || s.startsWith("h264")) return "H.264"
    if (s.startsWith("av01") || s.startsWith("av1")) return "AV1"
    if (s.startsWith("vp9") || s.startsWith("vp09")) return "VP9"
    if (s.startsWith("vp8")) return "VP8"
    if (s.startsWith("hev") || s.startsWith("h265")) return "H.265"
    return v ? v.split(".")[0].toUpperCase() : ""
  }

  // Keep EVERY distinct (resolution + codec) combination, picking the highest
  // bitrate variant within each so the user can choose any available format.
  const byKey = new Map<string, any>()
  for (const f of videos) {
    const codec = shortCodec(f.vcodec)
    const key = `${f.height ?? 0}-${codec}`
    const cur = byKey.get(key)
    if (!cur || (f.tbr ?? 0) > (cur.tbr ?? 0)) byKey.set(key, f)
  }

  // Order by resolution (desc), then by size (desc) within a resolution.
  const codecRank = (c: string) => (c === "H.264" ? 0 : c === "VP9" ? 1 : c === "AV1" ? 2 : 3)

  return [...byKey.values()]
    .map((f) => {
      const hasAudio = Boolean(f.acodec && f.acodec !== "none")
      const videoBytes = sizeOf(f)
      const total = videoBytes != null ? videoBytes + (hasAudio ? 0 : bestAudioBytes) : null
      return {
        id: String(f.format_id),
        height: f.height ?? null,
        width: f.width ?? null,
        fps: f.fps ?? null,
        ext: f.ext ?? "mp4",
        vcodec: shortCodec(f.vcodec),
        label: heightLabel(f.height ?? null, f.fps ?? null),
        filesize: total,
        tbr: f.tbr ?? null,
        hasAudio,
        hasVideo: true,
      }
    })
    .sort((a, b) => {
      if ((b.height ?? 0) !== (a.height ?? 0)) return (b.height ?? 0) - (a.height ?? 0)
      return codecRank(a.vcodec) - codecRank(b.vcodec)
    })
}

function pickPreview(info: any): string | null {
  const raw: any[] = Array.isArray(info?.formats) ? info.formats : []
  const muxed = raw.filter(
    (f) =>
      f?.url &&
      f.vcodec &&
      f.vcodec !== "none" &&
      f.acodec &&
      f.acodec !== "none" &&
      String(f.protocol || "").startsWith("http") &&
      (f.ext === "mp4" || f.ext === "webm"),
  )
  if (muxed.length) {
    const small = muxed.filter((f) => (f.height ?? 9999) <= 720)
    const pool = small.length ? small : muxed
    pool.sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
    return pool[0].url
  }
  if (info?.url && String(info.protocol || "").startsWith("http")) return info.url
  return null
}

function isImageInfo(info: any): boolean {
  const ext = String(info?.ext || "").toLowerCase()
  if (["jpg", "jpeg", "png", "webp", "gif", "heic"].includes(ext)) return true
  if (info?.vcodec === "none" && info?.acodec === "none" && info?.url) return true
  return false
}

function mapItem(info: any, index: number): MediaItem {
  const isImage = isImageInfo(info)
  return {
    index,
    title: info?.title || info?.id || "media",
    thumbnail: info?.thumbnail || info?.thumbnails?.[info.thumbnails.length - 1]?.url || null,
    durationSec: info?.duration ?? null,
    uploader: info?.uploader || info?.uploader_id || info?.channel || null,
    extractor: info?.extractor_key || info?.extractor || null,
    isImage,
    imageUrl: isImage ? info?.url || info?.thumbnail || null : null,
    previewUrl: isImage ? null : pickPreview(info),
    videoFormats: isImage ? [] : buildFormats(info),
    hasAudioTrack: Array.isArray(info?.formats)
      ? info.formats.some((f: any) => f?.acodec && f.acodec !== "none")
      : false,
    engine: "ytdlp",
    directUrl: null,
  }
}

// Build a MediaItem from a social-engine item (Instagram, TikTok, X, etc.).
// Each format carries its own direct media URL so downloads stream it directly.
function mapSocialItem(si: SocialItem, source: string): MediaItem {
  const videoFormats: MediaFormat[] = si.formats
    .filter((f) => f.kind !== "image")
    .map((f) => ({
      id: f.id,
      height: f.height,
      width: null,
      fps: null,
      ext: f.kind === "audio" ? "mp3" : "mp4",
      vcodec: "",
      label: f.label,
      filesize: null,
      tbr: null,
      hasAudio: true,
      hasVideo: f.kind === "video",
      url: f.url,
    }))
  const imageFmt = si.formats.find((f) => f.kind === "image")
  const primary = (videoFormats[0]?.url || imageFmt?.url) ?? null
  return {
    index: si.index,
    title: si.title,
    thumbnail: si.thumbnail,
    durationSec: null,
    uploader: null,
    extractor: source,
    isImage: si.isImage,
    imageUrl: si.isImage ? imageFmt?.url || primary : null,
    previewUrl: si.isImage ? null : videoFormats[0]?.url ?? null,
    videoFormats: si.isImage ? [] : videoFormats,
    hasAudioTrack: !si.isImage,
    engine: "social",
    directUrl: primary,
  }
}

app.post("/api/media/info", async (c) => {
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400)
  }
  const url = String(body?.url || "").trim()
  if (!url || !/^https?:\/\//i.test(url)) {
    return c.json({ error: "Please provide a valid http(s) URL." }, 400)
  }

  // Instagram (and similar) are blocked for anonymous yt-dlp. The in-process
  // social engine handles them without login or a server.
  // Everything else prefers yt-dlp (full quality/format list), falling back to
  // the social engine when yt-dlp can't read the link.
  let host = ""
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    /* ignore */
  }
  const socialFirst = socialSupported(url)

  async function viaSocial(): Promise<Response | null> {
    if (!socialSupported(url)) return null
    try {
      const { items: raw, source } = await socialInfo(url)
      const items = raw.map((si) => mapSocialItem(si, source))
      if (!items.length) return null
      return c.json({ source, webpageUrl: url, multiple: items.length > 1, items })
    } catch {
      return null
    }
  }

  async function viaYtdlp(): Promise<Response> {
    const info: any = await youtubedl(url, { dumpSingleJson: true, ...cookieOpts(body), ...COMMON, addHeader: COMMON.addHeader as unknown as string[] })
    const items: MediaItem[] = Array.isArray(info?.entries)
      ? info.entries.filter(Boolean).map((e: any, i: number) => mapItem(e, i))
      : [mapItem(info, 0)]
    return c.json({
      source: info?.extractor_key || info?.extractor || "unknown",
      webpageUrl: info?.webpage_url || url,
      multiple: items.length > 1,
      items,
    })
  }

  if (socialFirst) {
    const r = await viaSocial()
    if (r) return r
  }

  try {
    return await viaYtdlp()
  } catch (err: any) {
    if (!socialFirst) {
      const r = await viaSocial()
      if (r) return r
    }
    const msg = String(err?.stderr || err?.message || err)
    const needsAuth = isAuthError(msg)
    const isThreads = /threads\.(net|com)/i.test(host)
    return c.json(
      {
        error: isThreads
          ? "Threads couldn't be fetched right now. Threads hides media behind login, so it only works through the social engine when its backend is up — please try again later or use a direct Instagram link instead."
          : needsAuth
            ? "This link appears to be private or login-only, so it can't be downloaded anonymously."
            : "Could not read this link. It may be private, unsupported, or temporarily rate-limited.",
        needsAuth,
        detail: msg.slice(0, 600),
      },
      502,
    )
  }
})

// ---------------------------------------------------------------------------
// Job model for live-progress downloads
// ---------------------------------------------------------------------------

type Stage = "starting" | "downloading" | "merging" | "muting" | "transcribing" | "done" | "error"

type Job = {
  id: string
  dir: string
  stage: Stage
  percent: number | null
  speed: string | null
  eta: string | null
  totalBytes: number | null
  done: boolean
  error: string | null
  filePath: string | null
  filename: string | null
  contentType: string | null
  transcribe: boolean
  transcript: string | null
  createdAt: number
}

const JOBS = new Map<string, Job>()

// Reap abandoned jobs (e.g. user closed tab before downloading) after 15 min.
function reap() {
  const now = Date.now()
  for (const [id, job] of JOBS) {
    if (now - job.createdAt > 15 * 60 * 1000) {
      rm(job.dir, { recursive: true, force: true }).catch(() => {})
      JOBS.delete(id)
    }
  }
}

function safeName(name: string): string {
  return (name || "media").replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 80) || "media"
}

function parseProgressLine(line: string, job: Job) {
  // yt-dlp with --newline prints lines like:
  // [download]  12.3% of 10.00MiB at 1.20MiB/s ETA 00:07
  const pct = /\[download\]\s+([\d.]+)%/.exec(line)
  if (pct) {
    job.stage = "downloading"
    job.percent = Math.min(100, Math.max(0, parseFloat(pct[1])))
    const sp = /at\s+([\d.]+\s*\w+\/s)/.exec(line)
    job.speed = sp ? sp[1].replace(/\s+/g, "") : job.speed
    const eta = /ETA\s+([\d:]+)/.exec(line)
    job.eta = eta ? eta[1] : null
    return
  }
  if (/\[Merger\]/.test(line) || /Merging formats/.test(line)) {
    job.stage = "merging"
    job.percent = null
    job.eta = null
    job.speed = null
  }
}

function ctypeFor(ext: string): string {
  switch (ext) {
    case ".mp3":
      return "audio/mpeg"
    case ".m4a":
      return "audio/mp4"
    case ".webm":
      return "video/webm"
    case ".jpg":
    case ".jpeg":
      return "image/jpeg"
    case ".png":
      return "image/png"
    case ".mp4":
      return "video/mp4"
    default:
      return "application/octet-stream"
  }
}

function ffmpegRun(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, args, { windowsHide: true })
    let stderr = ""
    p.stderr?.on("data", (d) => (stderr += d.toString()))
    p.on("error", reject)
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}: ${stderr.slice(-400)}`))))
  })
}

function extFromContentType(ct: string | null): string {
  const t = String(ct || "").toLowerCase()
  if (t.includes("mp4")) return ".mp4"
  if (t.includes("webm")) return ".webm"
  if (t.includes("mpeg") || t.includes("mp3")) return ".mp3"
  if (t.includes("jpeg") || t.includes("jpg")) return ".jpg"
  if (t.includes("png")) return ".png"
  if (t.includes("gif")) return ".gif"
  return ""
}

// Download a remote URL to a file inside the job dir, reporting live progress.
async function streamUrlToFile(job: Job, fileUrl: string, baseName: string): Promise<{ full: string; name: string }> {
  job.stage = "downloading"
  job.percent = 0
  const res = await fetch(fileUrl, { signal: AbortSignal.timeout(180000) })
  if (!res.ok || !res.body) throw new Error(`Fetch failed (${res.status})`)

  const total =
    Number(res.headers.get("content-length")) || Number(res.headers.get("estimated-content-length")) || 0
  const ext =
    extFromContentType(res.headers.get("content-type")) ||
    (/\.(mp4|webm|mp3|m4a|jpg|jpeg|png|gif)(\?|$)/i.exec(fileUrl)?.[0]?.replace(/\?.*$/, "") ?? ".mp4")
  const name = `${baseName}${ext}`
  const full = path.join(job.dir, name)

  const { createWriteStream } = await import("node:fs")
  const out = createWriteStream(full)
  const reader = res.body.getReader()
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      out.write(Buffer.from(value))
      received += value.length
      if (total) job.percent = Math.min(99, Math.round((received / total) * 100))
    }
  }
  await new Promise<void>((resolve, reject) => out.end((err: any) => (err ? reject(err) : resolve())))
  return { full, name }
}

// Download path for social-engine items (Instagram, TikTok, X, etc.). These
// come as direct media URLs; mute / audio-only are applied locally with ffmpeg.
async function runSocialJob(
  job: Job,
  params: {
    directUrl: string | null
    audioOnly: boolean
    mute: boolean
    isImage: boolean
    transcribe: boolean
    baseName: string
  },
) {
  try {
    if (!params.directUrl) throw new Error("No media URL was provided.")
    const produced = await streamUrlToFile(job, params.directUrl, params.baseName)
    let finalPath = produced.full
    let ext = path.extname(produced.name) || (params.isImage ? ".jpg" : ".mp4")

    if (!params.isImage && params.audioOnly) {
      job.stage = "merging"
      job.percent = null
      const mp3 = path.join(job.dir, `audio-${randomUUID()}.mp3`)
      await ffmpegRun(["-y", "-i", finalPath, "-vn", "-acodec", "libmp3lame", "-q:a", "2", mp3])
      finalPath = mp3
      ext = ".mp3"
    } else if (!params.isImage && params.mute) {
      job.stage = "muting"
      job.percent = null
      const muted = path.join(job.dir, `muted-${randomUUID()}${ext}`)
      await ffmpegRun(["-y", "-i", finalPath, "-c", "copy", "-an", muted])
      finalPath = muted
    }

    if (params.transcribe && !params.isImage) {
      job.stage = "transcribing"
      job.percent = null
      const wav = path.join(job.dir, `audio16k-${randomUUID()}.wav`)
      await ffmpegRun(["-y", "-i", finalPath, "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1", wav])
      const { transcribeAudio } = await import("./transcribe")
      job.transcript = await transcribeAudio(wav)
    }

    job.filePath = finalPath
    job.filename = `${params.baseName}${params.mute && !params.audioOnly && !params.isImage ? " (muted)" : ""}${ext}`
    job.contentType = ctypeFor(ext)
    job.stage = "done"
    job.percent = 100
    job.done = true
  } catch (err: any) {
    job.error = `Download failed. ${String(err?.message || err)}`.slice(0, 400)
    job.stage = "error"
    job.done = true
  }
}

async function runJob(
  job: Job,
  params: {
    url: string
    formatId: string | null
    needsAudio: boolean
    height: number | null
    audioOnly: boolean
    isImage: boolean
    mute: boolean
    transcribe: boolean
    baseName: string
    playlistItem: number | null
    cookies: Record<string, unknown>
  },
) {
  const { url, formatId, needsAudio, height, audioOnly, isImage, mute, transcribe, baseName, playlistItem, cookies } = params
  try {
    // Download the EXACT format the user selected so the file matches what the
    // UI displayed (size + codec). Only fall back to a generic "best" selector
    // when no specific format id was provided.
    let format: string
    if (audioOnly) {
      format = "bestaudio/best"
    } else if (formatId) {
      format = needsAudio
        ? `${formatId}+bestaudio/${formatId}/best[height<=${height ?? 4320}]`
        : `${formatId}/best`
    } else if (height) {
      format = `bestvideo[height<=${height}]+bestaudio/best[height<=${height}]/best`
    } else {
      format = "bestvideo+bestaudio/best"
    }

    const opts: Record<string, unknown> = {
      output: path.join(job.dir, "%(title).80s.%(ext)s"),
      ffmpegLocation: FFMPEG,
      newline: true, // emit progress on its own line so we can parse it live
      ...cookies,
      ...COMMON,
    }
    if (playlistItem == null) opts.noPlaylist = true
    else opts.playlistItems = String(playlistItem)

    if (isImage) {
      // images: grab as-is, no format/merge options
    } else if (audioOnly) {
      opts.format = format
      opts.extractAudio = true
      opts.audioFormat = "mp3"
      opts.audioQuality = 0
    } else {
      opts.format = format
      opts.mergeOutputFormat = "mp4"
    }

    const sub: any = youtubedl.exec(url, opts as any)
    const onData = (buf: Buffer) => {
      for (const line of buf.toString().split(/\r?\n/)) {
        if (line.trim()) parseProgressLine(line, job)
      }
    }
    sub.stdout?.on("data", onData)
    sub.stderr?.on("data", onData)
    await sub

    // Locate produced file (largest non-temp file).
    const files = await readdir(job.dir)
    const candidates = await Promise.all(
      files
        .filter((f) => !f.endsWith(".part") && !f.endsWith(".ytdl"))
        .map(async (f) => {
          const full = path.join(job.dir, f)
          return { full, size: (await stat(full)).size, name: f }
        }),
    )
    candidates.sort((a, b) => b.size - a.size)
    let produced = candidates[0]
    if (!produced) throw new Error("Download produced no file.")

    if (mute && !audioOnly && !isImage) {
      job.stage = "muting"
      job.percent = null
      const ext = path.extname(produced.name) || ".mp4"
      const mutedPath = path.join(job.dir, `muted-${randomUUID()}${ext}`)
      await ffmpegRun(["-y", "-i", produced.full, "-c", "copy", "-an", mutedPath])
      produced = { full: mutedPath, size: (await stat(mutedPath)).size, name: produced.name }
    }

    if (params.transcribe && !audioOnly && !isImage) {
      // In case they transcribe a full video
      job.stage = "transcribing"
      job.percent = null
      const wav = path.join(job.dir, `audio16k-${randomUUID()}.wav`)
      await ffmpegRun(["-y", "-i", produced.full, "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1", wav])
      const { transcribeAudio } = await import("./transcribe")
      job.transcript = await transcribeAudio(wav)
    } else if (params.transcribe && audioOnly) {
      job.stage = "transcribing"
      job.percent = null
      const wav = path.join(job.dir, `audio16k-${randomUUID()}.wav`)
      await ffmpegRun(["-y", "-i", produced.full, "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1", wav])
      const { transcribeAudio } = await import("./transcribe")
      job.transcript = await transcribeAudio(wav)
    }

    const ext = path.extname(produced.name) || (audioOnly ? ".mp3" : isImage ? ".jpg" : ".mp4")
    job.filePath = produced.full
    job.filename = `${baseName}${mute && !audioOnly && !isImage ? " (muted)" : ""}${ext}`
    job.contentType = ctypeFor(ext)
    job.stage = "done"
    job.percent = 100
    job.done = true
  } catch (err: any) {
    const msg = String(err?.stderr || err?.shortMessage || err?.message || err)
    job.error = isAuthError(msg)
      ? "This link needs you to be logged in. Set up “Login & cookies”, then try again."
      : msg.slice(0, 400) || "Download failed."
    job.stage = "error"
    job.done = true
  }
}

app.post("/api/media/prepare", async (c) => {
  reap()
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400)
  }
  const url = String(body?.url || "").trim()
  if (!url || !/^https?:\/\//i.test(url)) return c.json({ error: "Invalid URL." }, 400)

  const id = randomUUID()
  const dir = path.join(os.tmpdir(), `media-${id}`)
  await mkdir(dir, { recursive: true })

  const job: Job = {
    id,
    dir,
    stage: "starting",
    percent: null,
    speed: null,
    eta: null,
    totalBytes: null,
    done: false,
    error: null,
    filePath: null,
    filename: null,
    contentType: null,
    transcribe: Boolean(body?.transcribe),
    transcript: null,
    createdAt: Date.now(),
  }
  JOBS.set(id, job)

  const engine = String(body?.engine || "ytdlp")
  const playlistItem = body?.playlistItem != null && body.playlistItem !== "" ? Number(body.playlistItem) : null

  if (engine === "social") {
    // Fire and forget — progress is polled via /api/media/progress.
    void runSocialJob(job, {
      directUrl: body?.directUrl ? String(body.directUrl) : null,
      audioOnly: Boolean(body?.audioOnly),
      mute: Boolean(body?.mute),
      isImage: Boolean(body?.isImage),
      transcribe: Boolean(body?.transcribe),
      baseName: safeName(body?.filename),
    })
    return c.json({ jobId: id })
  }

  // Fire and forget — progress is polled via /api/media/progress.
  void runJob(job, {
    url,
    formatId: body?.formatId != null && body.formatId !== "" ? String(body.formatId) : null,
    needsAudio: body?.needsAudio !== false, // default true unless told otherwise
    height: body?.height ? Number(body.height) : null,
    audioOnly: Boolean(body?.audioOnly),
    isImage: Boolean(body?.isImage),
    mute: Boolean(body?.mute),
    transcribe: Boolean(body?.transcribe),
    baseName: safeName(body?.filename),
    playlistItem,
    cookies: cookieOpts(body),
  })

  return c.json({ jobId: id })
})

app.get("/api/media/progress", (c) => {
  const id = c.req.query("job") || ""
  const job = JOBS.get(id)
  if (!job) return c.json({ error: "Job not found" }, 404)
  return c.json({
    stage: job.stage,
    percent: job.percent,
    speed: job.speed,
    eta: job.eta,
    done: job.done,
    error: job.error,
    filename: job.filename,
    transcript: job.transcript,
  })
})

app.get("/api/media/result", async (c) => {
  const id = c.req.query("job") || ""
  const job = JOBS.get(id)
  if (!job) return c.json({ error: "Job not found" }, 404)
  if (job.error) return c.json({ error: job.error }, 502)
  if (!job.done || !job.filePath) return c.json({ error: "Not ready yet." }, 409)

  const size = (await stat(job.filePath)).size
  const nodeStream = createReadStream(job.filePath)
  const webStream = Readable.toWeb(nodeStream) as ReadableStream
  nodeStream.on("close", () => {
    rm(job.dir, { recursive: true, force: true }).catch(() => {})
    JOBS.delete(id)
  })

  return new Response(webStream, {
    headers: {
      "Content-Type": job.contentType || "application/octet-stream",
      "Content-Length": String(size),
      "Content-Disposition": `attachment; filename="${encodeURIComponent(job.filename || "media")}"`,
      "Cache-Control": "no-store",
    },
  })
})

// Preview proxy: streams a remote image/video through our server so browser
// previews aren't blocked by hotlink/referer protection (e.g. Pinterest, IG CDN).
app.get("/api/media/proxy", async (c) => {
  const u = c.req.query("url") || ""
  if (!/^https?:\/\//i.test(u)) return c.json({ error: "bad url" }, 400)
  // Basic SSRF guard: refuse localhost / private network targets.
  try {
    const host = new URL(u).hostname
    if (/^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(host)) {
      return c.json({ error: "blocked host" }, 403)
    }
  } catch {
    return c.json({ error: "bad url" }, 400)
  }
  try {
    const range = c.req.header("range")
    const r = await fetch(u, {
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        ...(range ? { range } : {}),
      },
      signal: AbortSignal.timeout(60000),
    })
    if (!r.ok || !r.body) return c.json({ error: `upstream ${r.status}` }, 502)
    const headers: Record<string, string> = {
      "Content-Type": r.headers.get("content-type") || "application/octet-stream",
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
    }
    const len = r.headers.get("content-length")
    if (len) headers["Content-Length"] = len
    const cr = r.headers.get("content-range")
    if (cr) headers["Content-Range"] = cr
    const ar = r.headers.get("accept-ranges")
    if (ar) headers["Accept-Ranges"] = ar
    return new Response(r.body, { status: r.status, headers })
  } catch (e: any) {
    return c.json({ error: String(e?.message || e).slice(0, 200) }, 502)
  }
})
