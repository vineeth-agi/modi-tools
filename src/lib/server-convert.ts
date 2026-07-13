// Client driver for the server-side (native ffmpeg) conversion pipeline.
// Streams the upload with progress, starts the job, polls progress, then
// streams the result straight to disk. Used for large files that exceed the
// in-browser ffmpeg.wasm memory ceiling.

export interface UploadResult {
  uploadId: string
  size: number
}

export function uploadFile(
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", `/api/convert/upload?name=${encodeURIComponent(file.name)}`)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText))
        } catch {
          reject(new Error("Bad upload response"))
        }
      } else {
        let msg = `Upload failed (${xhr.status})`
        try {
          msg = JSON.parse(xhr.responseText).error || msg
        } catch {
          /* ignore */
        }
        reject(new Error(msg))
      }
    }
    xhr.onerror = () => reject(new Error("Upload failed (network error)."))
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"))
    if (signal) {
      if (signal.aborted) {
        xhr.abort()
        return
      }
      signal.addEventListener("abort", () => xhr.abort(), { once: true })
    }
    xhr.send(file)
  })
}

export async function startJob(uploadId: string, op: string, params: Record<string, unknown>): Promise<string> {
  const res = await fetch("/api/convert/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ uploadId, op, params }),
  })
  const data = await res.json()
  if (!res.ok || !data?.jobId) throw new Error(data?.error || "Could not start conversion.")
  return data.jobId
}

export interface JobProgress {
  stage: string
  percent: number | null
  speed: string | null
  fps: string | null
  done: boolean
  error: string | null
  filename: string | null
}

export function pollProgress(
  jobId: string,
  onUpdate: (p: JobProgress) => void,
  signal?: AbortSignal,
): Promise<JobProgress> {
  return new Promise((resolve, reject) => {
    const tick = async () => {
      if (signal?.aborted) {
        clearInterval(timer)
        reject(new DOMException("Aborted", "AbortError"))
        return
      }
      try {
        const res = await fetch(`/api/convert/progress?job=${encodeURIComponent(jobId)}`)
        if (!res.ok) return
        const p = (await res.json()) as JobProgress
        onUpdate(p)
        if (p.done) {
          clearInterval(timer)
          if (p.error) reject(new Error(p.error))
          else resolve(p)
        }
      } catch {
        /* transient — keep polling */
      }
    }
    const timer = setInterval(tick, 700)
    tick()
  })
}

export function downloadResult(jobId: string) {
  const a = document.createElement("a")
  a.href = `/api/convert/result?job=${encodeURIComponent(jobId)}`
  a.rel = "noopener"
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export function cancelJob(jobId: string) {
  fetch("/api/convert/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobId }),
  }).catch(() => {})
}
