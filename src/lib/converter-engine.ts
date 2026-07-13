// Audio/Video converter engine — powered by ffmpeg.wasm, running entirely in
// the browser. The wrapper is dynamically imported and the core is self-hosted
// from /public/ffmpeg (no CDN dependency). The input file is mounted via
// WORKERFS so it is read lazily in chunks instead of being copied whole into
// the WASM heap — this is what lets us handle files beyond the ~2 GB
// ArrayBuffer limit. Media never leaves the device.

export interface OutFile {
  name: string
  bytes: Uint8Array
  type: string
}

// ffmpeg.wasm runs in a 32-bit WebAssembly sandbox: usable memory is capped at
// ~2 GB (4 GB max). Re-encoding needs the source plus decode/encode buffers in
// that space, so large/long 4K sources reliably fail. We guard accordingly.
export const SIZE_WARN = 500 * 1024 * 1024 // 500 MB — works but may be slow
export const SIZE_MAX = 2 * 1024 * 1024 * 1024 // 2 GB — beyond this it cannot work in-browser

export type SizeVerdict = { level: "ok" | "warn" | "block"; message: string | null }

export function checkSize(file: File): SizeVerdict {
  if (file.size > SIZE_MAX) {
    return {
      level: "block",
      message: `This file is ${fmtBytes(file.size)}. In-browser conversion runs in a memory-limited sandbox (~2 GB) and can't process files this large. For files over ~2 GB use a desktop app such as HandBrake or the FFmpeg command line.`,
    }
  }
  if (file.size > SIZE_WARN) {
    return {
      level: "warn",
      message: `This file is ${fmtBytes(file.size)}. Large files are slow in the browser and may run out of memory, especially 4K/long videos. If it fails, trim it first or use a desktop tool.`,
    }
  }
  return { level: "ok", message: null }
}

const CORE_BASE = "/ffmpeg"

type FFmpegInstance = any
let ffmpegPromise: Promise<FFmpegInstance> | null = null
let logBuffer: string[] = []

export type LoadProgress = (note: string) => void

async function getFFmpeg(onStatus?: LoadProgress): Promise<FFmpegInstance> {
  if (ffmpegPromise) return ffmpegPromise
  ffmpegPromise = (async () => {
    onStatus?.("Loading converter engine")
    const { FFmpeg } = await import("@ffmpeg/ffmpeg")
    const { toBlobURL } = await import("@ffmpeg/util")
    const ffmpeg = new FFmpeg()
    ffmpeg.on("log", ({ message }: { message: string }) => {
      logBuffer.push(message)
      if (logBuffer.length > 200) logBuffer = logBuffer.slice(-200)
    })
    const [coreURL, wasmURL] = await Promise.all([
      toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, "text/javascript"),
      toBlobURL(`${CORE_BASE}/ffmpeg-core.wasm`, "application/wasm"),
    ])
    await ffmpeg.load({ coreURL, wasmURL })
    return ffmpeg
  })()
  try {
    return await ffmpegPromise
  } catch (e) {
    ffmpegPromise = null // allow a retry on failure
    throw e
  }
}

/** Cancel any in-flight job and tear down the engine (it reloads on next run). */
export function cancelEngine() {
  if (!ffmpegPromise) return
  ffmpegPromise
    .then((ff) => {
      try {
        ff.terminate()
      } catch {
        /* ignore */
      }
    })
    .catch(() => {})
  ffmpegPromise = null
}

export function recentLog(lines = 14): string {
  return logBuffer.slice(-lines).join("\n")
}

export type RunProgress = (info: { stage: string; percent: number | null }) => void

export interface RunOpts {
  onProgress?: RunProgress
  onLog?: (line: string) => void
  signal?: AbortSignal
}

function ext(name: string): string {
  const m = name.match(/\.([^.]+)$/)
  return m ? m[1].toLowerCase() : "bin"
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "")
}

const MIME: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  gif: "image/gif",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  aac: "audio/aac",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
}

function mimeFor(format: string): string {
  return MIME[format] ?? "application/octet-stream"
}

class CanceledError extends Error {
  constructor() {
    super("Canceled")
    this.name = "CanceledError"
  }
}
export function isCanceled(e: unknown): boolean {
  return e instanceof CanceledError || (e as any)?.name === "AbortError"
}

/** Low-level: run ffmpeg with explicit args; returns the named output file. */
export async function runFFmpeg(
  file: File,
  buildArgs: (input: string, output: string) => string[],
  outFormat: string,
  opts: RunOpts = {},
): Promise<OutFile> {
  const { onProgress, onLog, signal } = opts
  if (signal?.aborted) throw new CanceledError()

  logBuffer = []
  const ffmpeg = await getFFmpeg((note) => onProgress?.({ stage: note, percent: null }))
  const { FFFSType } = await import("@ffmpeg/ffmpeg")

  const inDir = "/in"
  const inName = `input.${ext(file.name)}`
  const inputPath = `${inDir}/${inName}`
  const outName = `output.${outFormat}`

  const onProg = (e: any) => {
    const raw = typeof e?.progress === "number" ? e.progress : null
    const pct = raw == null ? null : Math.max(0, Math.min(100, Math.round(raw * 100)))
    onProgress?.({ stage: "Processing", percent: pct })
  }
  const onLogLine = (e: any) => onLog?.(e?.message ?? "")
  ffmpeg.on("progress", onProg)
  if (onLog) ffmpeg.on("log", onLogLine)

  const abort = () => {
    try {
      ffmpeg.terminate()
    } catch {
      /* ignore */
    }
    ffmpegPromise = null
  }
  signal?.addEventListener("abort", abort, { once: true })

  try {
    onProgress?.({ stage: "Mounting file", percent: null })
    // Mount the File lazily via WORKERFS (chunked reads, no full memory copy).
    try {
      await ffmpeg.createDir(inDir)
    } catch {
      /* dir may already exist from a previous run */
    }
    await ffmpeg.mount(FFFSType.WORKERFS, { blobs: [{ name: inName, data: file }] }, inDir)

    onProgress?.({ stage: "Processing", percent: 0 })
    const code: number = await ffmpeg.exec(buildArgs(inputPath, outName), -1, signal ? { signal } : undefined)
    if (signal?.aborted) throw new CanceledError()
    if (code !== 0) {
      throw new Error(friendlyFfmpegError(code, outFormat))
    }

    const data = await ffmpeg.readFile(outName)
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer)
    if (!bytes.byteLength) {
      throw new Error(`No output was produced.\n${recentLog(12)}`)
    }
    return { name: `${baseName(file.name)}.${outFormat}`, bytes, type: mimeFor(outFormat) }
  } finally {
    ffmpeg.off?.("progress", onProg)
    if (onLog) ffmpeg.off?.("log", onLogLine)
    signal?.removeEventListener("abort", abort)
    // Best-effort cleanup so repeated runs don't accumulate state.
    try {
      await ffmpeg.deleteFile(outName)
    } catch {
      /* ignore */
    }
    try {
      await ffmpeg.unmount(inDir)
    } catch {
      /* ignore */
    }
  }
}

// ---------- high-level operations ----------

export function convert(file: File, target: string, opts?: RunOpts): Promise<OutFile> {
  return runFFmpeg(file, (i, o) => ["-i", i, o], target, opts)
}

export function extractAudio(file: File, target: string, opts?: RunOpts): Promise<OutFile> {
  const codecArgs: Record<string, string[]> = {
    mp3: ["-vn", "-c:a", "libmp3lame", "-q:a", "2"],
    wav: ["-vn"],
    aac: ["-vn", "-c:a", "aac", "-b:a", "192k"],
    m4a: ["-vn", "-c:a", "aac", "-b:a", "192k"],
    ogg: ["-vn", "-c:a", "libvorbis", "-q:a", "5"],
    flac: ["-vn", "-c:a", "flac"],
  }
  const args = codecArgs[target] ?? ["-vn"]
  // -map 0:a:0? fails clearly when there is no audio instead of a vague exit code.
  return runFFmpeg(
    file,
    (i, o) => ["-i", i, "-map", "0:a:0", ...args, o],
    target,
    opts,
  )
}

/** Map raw ffmpeg failures to actionable messages for the UI. */
function friendlyFfmpegError(code: number, outFormat: string): string {
  const log = recentLog(20)
  const lower = log.toLowerCase()
  if (
    /does not contain any stream|stream map.*matches no streams|output file does not contain|no audio|matches no streams/i.test(
      lower,
    )
  ) {
    return "This file has no audio track to extract. Try Mute, Convert, or a video that includes sound."
  }
  if (/unknown encoder|encoder .* not found/i.test(lower)) {
    return `This build of ffmpeg cannot encode ${outFormat}. Try another format (e.g. WAV or MP3).`
  }
  if (/invalid data found|could not find codec/i.test(lower)) {
    return "Could not read this media file. It may be corrupt or an unsupported codec."
  }
  const tail = log.trim() ? `\n${log.slice(-500)}` : ""
  return `Conversion failed (ffmpeg exit ${code}).${tail}`
}

export function compressVideo(
  file: File,
  o: { crf: number; scale: number | null; target: string },
  opts?: RunOpts,
): Promise<OutFile> {
  return runFFmpeg(
    file,
    (i, out) => {
      const args = ["-i", i, "-c:v", "libx264", "-crf", String(o.crf), "-preset", "veryfast"]
      if (o.scale) args.push("-vf", `scale=-2:${o.scale}`)
      args.push("-c:a", "aac", "-b:a", "128k", out)
      return args
    },
    o.target || "mp4",
    opts,
  )
}

export function trim(
  file: File,
  o: { start: string; end: string; target: string },
  opts?: RunOpts,
): Promise<OutFile> {
  return runFFmpeg(
    file,
    (i, out) => {
      const args: string[] = []
      if (o.start) args.push("-ss", o.start)
      if (o.end) args.push("-to", o.end)
      args.push("-i", i, "-c", "copy", out)
      return args
    },
    o.target || ext(file.name),
    opts,
  )
}

export function toGif(
  file: File,
  o: { fps: number; width: number; start: string; duration: string },
  opts?: RunOpts,
): Promise<OutFile> {
  return runFFmpeg(
    file,
    (i, out) => {
      const args: string[] = []
      if (o.start) args.push("-ss", o.start)
      if (o.duration) args.push("-t", o.duration)
      args.push("-i", i, "-vf", `fps=${o.fps},scale=${o.width}:-1:flags=lanczos`, out)
      return args
    },
    "gif",
    opts,
  )
}

export function mute(file: File, opts?: RunOpts): Promise<OutFile> {
  const target = ext(file.name) === "webm" ? "webm" : "mp4"
  return runFFmpeg(file, (i, o) => ["-i", i, "-an", "-c:v", "copy", o], target, opts)
}

// ---------- helpers ----------

export function downloadFile(f: OutFile) {
  const blob = new Blob([f.bytes as BlobPart], { type: f.type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = f.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function fmtBytes(n: number): string {
  if (!n || n <= 0) return "0 B"
  const u = ["B", "KB", "MB", "GB"]
  let i = 0
  let v = n
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`
}

export function blobUrl(f: OutFile): string {
  return URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.type }))
}
