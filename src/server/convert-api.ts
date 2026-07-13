// Server-side media conversion powered by native ffmpeg (ffmpeg-static).
// Unlike the in-browser ffmpeg.wasm engine (capped at ~2 GB of WASM memory and
// single/limited threads), native ffmpeg streams to disk, uses all CPU cores
// and has no practical file-size ceiling — so it handles very large files
// (tens to hundreds of GB, disk permitting). Designed for LOCAL use: the file
// is streamed to a temp file, transcoded, then streamed back; it never leaves
// the machine the app runs on.
//
//   POST /api/convert/upload?name=...  -> streams the body to disk { uploadId, size }
//   POST /api/convert/start            -> starts an ffmpeg job { jobId }
//   GET  /api/convert/progress?job=    -> { stage, percent, speed, fps, done, error }
//   GET  /api/convert/result?job=      -> streams the output, then cleans up
import { Hono } from "hono"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import { mkdir, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import ffmpegPath from "ffmpeg-static"

export const app = new Hono()

const FFMPEG = (ffmpegPath as unknown as string) || "ffmpeg"

type Op = "convert" | "audio" | "compress" | "trim" | "gif" | "mute"

type Upload = { id: string; dir: string; path: string; name: string; size: number; createdAt: number }
type Job = {
  id: string
  dir: string
  stage: "starting" | "probing" | "processing" | "done" | "error"
  percent: number | null
  speed: string | null
  fps: string | null
  done: boolean
  error: string | null
  filePath: string | null
  filename: string | null
  contentType: string | null
  createdAt: number
  proc: ReturnType<typeof spawn> | null
}

const UPLOADS = new Map<string, Upload>()
const JOBS = new Map<string, Job>()

function reap() {
  const now = Date.now()
  const TTL = 60 * 60 * 1000 // 1h
  for (const [id, u] of UPLOADS) {
    if (now - u.createdAt > TTL) {
      rm(u.dir, { recursive: true, force: true }).catch(() => {})
      UPLOADS.delete(id)
    }
  }
  for (const [id, j] of JOBS) {
    if (now - j.createdAt > TTL) {
      rm(j.dir, { recursive: true, force: true }).catch(() => {})
      JOBS.delete(id)
    }
  }
}

function safeName(name: string): string {
  return (name || "media").replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "media"
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "")
}

function ext(name: string): string {
  const m = name.match(/\.([^.]+)$/)
  return m ? m[1].toLowerCase() : "bin"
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
const mimeFor = (f: string) => MIME[f] ?? "application/octet-stream"

// ---------- upload: stream request body straight to a temp file ----------

app.post("/api/convert/upload", async (c) => {
  reap()
  const name = safeName(c.req.query("name") || "input")
  const id = randomUUID()
  const dir = path.join(os.tmpdir(), `conv-up-${id}`)
  await mkdir(dir, { recursive: true })
  const filePath = path.join(dir, `input.${ext(name)}`)

  const body = c.req.raw.body
  if (!body) return c.json({ error: "No file body received." }, 400)

  const out = createWriteStream(filePath)
  const reader = (body as ReadableStream<Uint8Array>).getReader()
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        size += value.byteLength
        // Respect backpressure so a 100 GB upload never buffers in memory.
        if (!out.write(Buffer.from(value))) {
          await new Promise<void>((resolve) => out.once("drain", resolve))
        }
      }
    }
    await new Promise<void>((resolve, reject) => out.end((err: any) => (err ? reject(err) : resolve())))
  } catch (e: any) {
    out.destroy()
    await rm(dir, { recursive: true, force: true }).catch(() => {})
    return c.json({ error: `Upload failed: ${String(e?.message || e)}` }, 500)
  }

  UPLOADS.set(id, { id, dir, path: filePath, name, size, createdAt: Date.now() })
  return c.json({ uploadId: id, size })
})

// ---------- probe duration (for percent) ----------

function probeDuration(input: string): Promise<number | null> {
  return new Promise((resolve) => {
    const p = spawn(FFMPEG, ["-hide_banner", "-i", input], { windowsHide: true })
    let err = ""
    p.stderr?.on("data", (d) => (err += d.toString()))
    p.on("error", () => resolve(null))
    p.on("close", () => {
      const m = /Duration:\s*(\d+):(\d+):(\d+\.?\d*)/.exec(err)
      if (!m) return resolve(null)
      const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
      resolve(Number.isFinite(secs) ? secs : null)
    })
  })
}

// ---------- build ffmpeg args per operation ----------

function buildArgs(op: Op, input: string, output: string, p: any): string[] {
  const pre: string[] = ["-hide_banner", "-y"]
  switch (op) {
    case "convert":
      return [...pre, "-i", input, output]
    case "audio": {
      const target = p.target || "mp3"
      const codec: Record<string, string[]> = {
        mp3: ["-vn", "-c:a", "libmp3lame", "-q:a", "2"],
        wav: ["-vn"],
        aac: ["-vn", "-c:a", "aac", "-b:a", "192k"],
        m4a: ["-vn", "-c:a", "aac", "-b:a", "192k"],
        ogg: ["-vn", "-c:a", "libvorbis", "-q:a", "5"],
        flac: ["-vn", "-c:a", "flac"],
      }
      return [...pre, "-i", input, ...(codec[target] ?? ["-vn"]), output]
    }
    case "compress": {
      const args = [...pre, "-i", input, "-c:v", "libx264", "-crf", String(p.crf ?? 26), "-preset", "veryfast"]
      if (p.scale) args.push("-vf", `scale=-2:${p.scale}`)
      args.push("-c:a", "aac", "-b:a", "128k", output)
      return args
    }
    case "trim": {
      const args = [...pre]
      if (p.start) args.push("-ss", String(p.start))
      if (p.end) args.push("-to", String(p.end))
      args.push("-i", input, "-c", "copy", output)
      return args
    }
    case "gif": {
      const args = [...pre]
      if (p.start) args.push("-ss", String(p.start))
      if (p.duration) args.push("-t", String(p.duration))
      args.push("-i", input, "-vf", `fps=${p.fps ?? 12},scale=${p.width ?? 480}:-1:flags=lanczos`, output)
      return args
    }
    case "mute":
      return [...pre, "-i", input, "-an", "-c:v", "copy", output]
    default:
      return [...pre, "-i", input, output]
  }
}

function outFormatFor(op: Op, p: any, inputName: string): string {
  if (op === "audio") return p.target || "mp3"
  if (op === "gif") return "gif"
  if (op === "compress") return "mp4"
  if (op === "convert") return p.target || "mp4"
  if (op === "trim") return ext(inputName)
  if (op === "mute") return ext(inputName) === "webm" ? "webm" : "mp4"
  return "mp4"
}

async function runJob(job: Job, upload: Upload, op: Op, params: any) {
  try {
    job.stage = "probing"
    const duration = await probeDuration(upload.path)

    const outFmt = outFormatFor(op, params, upload.name)
    const outPath = path.join(job.dir, `output.${outFmt}`)
    const args = ["-progress", "pipe:1", "-nostats", ...buildArgs(op, upload.path, outPath, params)]

    job.stage = "processing"
    job.percent = duration ? 0 : null
    const proc = spawn(FFMPEG, args, { windowsHide: true })
    job.proc = proc

    let stderrTail = ""
    proc.stderr?.on("data", (d) => {
      stderrTail = (stderrTail + d.toString()).slice(-2000)
      const sp = /speed=\s*([\d.]+x)/.exec(stderrTail)
      if (sp) job.speed = sp[1]
      const fps = /fps=\s*([\d.]+)/.exec(stderrTail)
      if (fps) job.fps = fps[1]
    })
    proc.stdout?.on("data", (d) => {
      // -progress pipe:1 emits key=value lines including out_time_us / out_time_ms.
      const text = d.toString()
      const m = /out_time_us=(\d+)/.exec(text) || /out_time_ms=(\d+)/.exec(text)
      if (m && duration) {
        const us = /out_time_us/.test(text) ? Number(m[1]) : Number(m[1]) * 1000
        const secs = us / 1_000_000
        job.percent = Math.min(99, Math.max(0, Math.round((secs / duration) * 100)))
      }
    })

    const code: number = await new Promise((resolve, reject) => {
      proc.on("error", reject)
      proc.on("close", (c) => resolve(c ?? 0))
    })
    job.proc = null
    if ((job.stage as string) === "error") return // canceled
    if (code !== 0) throw new Error(`ffmpeg exited ${code}. ${stderrTail.slice(-400)}`)

    const sz = (await stat(outPath)).size
    if (!sz) throw new Error("No output was produced.")
    job.filePath = outPath
    job.filename = `${baseName(upload.name)}.${outFmt}`
    job.contentType = mimeFor(outFmt)
    job.percent = 100
    job.stage = "done"
    job.done = true
    // Input no longer needed.
    rm(upload.dir, { recursive: true, force: true }).catch(() => {})
    UPLOADS.delete(upload.id)
  } catch (e: any) {
    job.error = String(e?.message || e).slice(0, 500)
    job.stage = "error"
    job.done = true
  }
}

app.post("/api/convert/start", async (c) => {
  reap()
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400)
  }
  const upload = UPLOADS.get(String(body?.uploadId || ""))
  if (!upload) return c.json({ error: "Upload not found or expired." }, 404)
  const op = String(body?.op || "convert") as Op

  const id = randomUUID()
  const dir = path.join(os.tmpdir(), `conv-job-${id}`)
  await mkdir(dir, { recursive: true })
  const job: Job = {
    id,
    dir,
    stage: "starting",
    percent: null,
    speed: null,
    fps: null,
    done: false,
    error: null,
    filePath: null,
    filename: null,
    contentType: null,
    createdAt: Date.now(),
    proc: null,
  }
  JOBS.set(id, job)
  void runJob(job, upload, op, body?.params ?? {})
  return c.json({ jobId: id })
})

app.get("/api/convert/progress", (c) => {
  const job = JOBS.get(c.req.query("job") || "")
  if (!job) return c.json({ error: "Job not found" }, 404)
  return c.json({
    stage: job.stage,
    percent: job.percent,
    speed: job.speed,
    fps: job.fps,
    done: job.done,
    error: job.error,
    filename: job.filename,
  })
})

app.post("/api/convert/cancel", async (c) => {
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: "bad body" }, 400)
  }
  const job = JOBS.get(String(body?.jobId || ""))
  if (!job) return c.json({ ok: true })
  job.stage = "error"
  job.error = "Canceled"
  job.done = true
  try {
    job.proc?.kill("SIGKILL")
  } catch {
    /* ignore */
  }
  rm(job.dir, { recursive: true, force: true }).catch(() => {})
  JOBS.delete(job.id)
  return c.json({ ok: true })
})

app.get("/api/convert/result", async (c) => {
  const job = JOBS.get(c.req.query("job") || "")
  if (!job) return c.json({ error: "Job not found" }, 404)
  if (job.error) return c.json({ error: job.error }, 502)
  if (!job.done || !job.filePath) return c.json({ error: "Not ready yet." }, 409)

  const size = (await stat(job.filePath)).size
  const nodeStream = createReadStream(job.filePath)
  const webStream = Readable.toWeb(nodeStream) as ReadableStream
  nodeStream.on("close", () => {
    rm(job.dir, { recursive: true, force: true }).catch(() => {})
    JOBS.delete(job.id)
  })
  return new Response(webStream, {
    headers: {
      "Content-Type": job.contentType || "application/octet-stream",
      "Content-Length": String(size),
      "Content-Disposition": `attachment; filename="${encodeURIComponent(job.filename || "output")}"`,
      "Cache-Control": "no-store",
    },
  })
})
