// Social media resolver for Instagram, TikTok, Twitter/X, Facebook, Pinterest,
// and Threads. No separate server and no login/cookies for public links.
//
// The third-party resolver is run in a child Node process (scripts/social-runner.mjs)
// so it is NEVER bundled into the Vite/Nitro server graph (doing so crashes the
// Nitro worker). Platform responses are normalized into a common shape.
import { spawn } from "node:child_process"
import path from "node:path"

function runSocialFetch(fnName: string, url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const script = path.join(process.cwd(), "scripts", "social-runner.mjs")
    const p = spawn(process.execPath, [script, fnName, url], { windowsHide: true })
    let stdout = ""
    let stderr = ""
    const timer = setTimeout(() => {
      p.kill()
      reject(new Error("Social fetch timed out"))
    }, 60000)
    p.stdout.on("data", (d) => (stdout += d.toString()))
    p.stderr.on("data", (d) => (stderr += d.toString()))
    p.on("error", (e) => {
      clearTimeout(timer)
      reject(e)
    })
    p.on("close", () => {
      clearTimeout(timer)
      try {
        const parsed = JSON.parse(stdout.trim())
        if (parsed.ok) resolve(parsed.data)
        else reject(new Error(parsed.error || "Social fetch failed"))
      } catch {
        reject(new Error(`Social fetch parse error: ${(stderr || stdout).slice(0, 200)}`))
      }
    })
  })
}

export type SocialFormat = {
  id: string
  label: string
  url: string
  kind: "video" | "audio" | "image"
  height: number | null
}

export type SocialItem = {
  index: number
  title: string
  thumbnail: string | null
  isImage: boolean
  formats: SocialFormat[]
}

type Handler = { re: RegExp; fn: string; name: string }

const HANDLERS: Handler[] = [
  { re: /(instagram\.com|instagr\.am|ig\.me)/i, fn: "igdl", name: "Instagram" },
  { re: /(tiktok\.com|vt\.tiktok|vm\.tiktok)/i, fn: "ttdl", name: "TikTok" },
  { re: /(facebook\.com|fb\.watch|fb\.com)/i, fn: "fbdown", name: "Facebook" },
  { re: /(twitter\.com|x\.com|t\.co)/i, fn: "twitter", name: "Twitter" },
  { re: /(pinterest\.|pin\.it)/i, fn: "pinterest", name: "Pinterest" },
  { re: /threads\.(net|com)/i, fn: "threads", name: "Threads" },
]

export function socialMatch(url: string): Handler | null {
  return HANDLERS.find((h) => h.re.test(url)) || null
}

export function socialSupported(url: string): boolean {
  return socialMatch(url) != null
}

function isImageUrl(u: string): boolean {
  return /\.(jpg|jpeg|png|webp|gif|heic|avif)(\?|$)/i.test(u)
}

// Probe a media URL's content-type with a tiny ranged request so we can tell
// images from videos when the platform doesn't say.
async function probeIsImage(url: string): Promise<boolean> {
  if (isImageUrl(url)) return true
  try {
    const r = await fetch(url, { headers: { Range: "bytes=0-1" }, signal: AbortSignal.timeout(8000) })
    const ct = r.headers.get("content-type") || ""
    try {
      await r.body?.cancel()
    } catch {
      /* ignore */
    }
    if (/image\//i.test(ct)) return true
    if (/video\//i.test(ct)) return false
  } catch {
    /* ignore */
  }
  return false
}

function firstString(...vals: any[]): string | null {
  for (const v of vals) if (typeof v === "string" && v.startsWith("http")) return v
  return null
}

// Recursively find the first http(s) URL string in a nested object/array.
function deepFindUrl(obj: any, depth = 0): string | null {
  if (depth > 5 || obj == null) return null
  if (typeof obj === "string") return obj.startsWith("http") ? obj : null
  if (Array.isArray(obj)) {
    for (const v of obj) {
      const u = deepFindUrl(v, depth + 1)
      if (u) return u
    }
    return null
  }
  if (typeof obj === "object") {
    for (const v of Object.values(obj)) {
      const u = deepFindUrl(v, depth + 1)
      if (u) return u
    }
  }
  return null
}

async function normalize(name: string, data: any): Promise<SocialItem[]> {
  if (!data || data.status === false || data.status === "error") {
    throw new Error(`${name}: no media found`)
  }
  // Some providers nest the payload (e.g. Pinterest: result.result.{...}).
  const inner = data?.result?.result ?? data?.result ?? data
  if (inner?.status === "error" || inner?.type === "error" || inner?.status === 500) {
    throw new Error(`${name}: ${inner?.message || "request failed"}`)
  }

  const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : name

  // Pinterest-style nested object result (single image or video).
  if (inner && typeof inner === "object" && !Array.isArray(inner) && (inner.image || inner.images || inner.video_url || inner.videos)) {
    const nestedTitle = inner.title?.trim() || inner.description?.trim() || title
    const videoUrl = firstString(inner.video_url) || (inner.videos ? deepFindUrl(inner.videos) : null)
    const imageUrl = inner.images?.orig?.url || firstString(inner.image) || deepFindUrl(inner.images)
    const thumb = inner.images?.["236x"]?.url || inner.image || null
    if (videoUrl) {
      return [
        {
          index: 0,
          title: nestedTitle,
          thumbnail: typeof thumb === "string" ? thumb : null,
          isImage: false,
          formats: [{ id: "video", label: "Best quality", url: videoUrl, kind: "video", height: null }],
        },
      ]
    }
    if (imageUrl) {
      return [
        {
          index: 0,
          title: nestedTitle,
          thumbnail: typeof thumb === "string" ? thumb : null,
          isImage: true,
          formats: [{ id: "image", label: "Image", url: imageUrl, kind: "image", height: null }],
        },
      ]
    }
  }

  // Instagram / Threads: { result: [{ thumbnail, url }, ...] }
  if (Array.isArray(data.result)) {
    const items: SocialItem[] = []
    for (let i = 0; i < data.result.length; i++) {
      const r = data.result[i]
      const url = firstString(r?.url, r?.videoUrl, r?.downloadUrl)
      if (!url) continue
      const isImage = await probeIsImage(url)
      items.push({
        index: i,
        title: data.result.length > 1 ? `${title} (${i + 1})` : title,
        thumbnail: typeof r?.thumbnail === "string" ? r.thumbnail : null,
        isImage,
        formats: [
          {
            id: isImage ? "image" : "video",
            label: isImage ? "Image" : "Best quality",
            url,
            kind: isImage ? "image" : "video",
            height: null,
          },
        ],
      })
    }
    if (items.length) return items
  }

  // TikTok: { title, thumbnail, video: [url], audio: [url] }
  if (Array.isArray(data.video) && data.video.length) {
    const formats: SocialFormat[] = [
      { id: "video", label: "Video (no watermark)", url: data.video[0], kind: "video", height: null },
    ]
    return [{ index: 0, title, thumbnail: data.thumbnail || null, isImage: false, formats }]
  }

  // Twitter/X: { title, url: [{ hd }, { sd }] }
  if (Array.isArray(data.url)) {
    const formats: SocialFormat[] = []
    for (const entry of data.url) {
      if (entry?.hd) formats.push({ id: "hd", label: "HD", url: entry.hd, kind: "video", height: 720 })
      if (entry?.sd) formats.push({ id: "sd", label: "SD", url: entry.sd, kind: "video", height: 360 })
      if (typeof entry === "string") formats.push({ id: `v${formats.length}`, label: "Video", url: entry, kind: "video", height: null })
    }
    if (formats.length) return [{ index: 0, title, thumbnail: data.thumbnail || null, isImage: false, formats }]
  }

  // Facebook & generic: look for known single-url keys.
  const hd = firstString(data.HD, data.hd, data.high)
  const sd = firstString(data.Normal_video, data.SD, data.sd, data.low, data.normal, data.url)
  const formats: SocialFormat[] = []
  if (hd) formats.push({ id: "hd", label: "HD", url: hd, kind: "video", height: 720 })
  if (sd && sd !== hd) formats.push({ id: "sd", label: "SD", url: sd, kind: "video", height: 360 })
  if (formats.length) {
    return [{ index: 0, title, thumbnail: firstString(data.thumbnail, data.thumb), isImage: false, formats }]
  }

  // Last resort: a single image/video url somewhere in the payload.
  const any = firstString(data.url, data.image, data.images, data.media)
  if (any) {
    const isImage = await probeIsImage(any)
    return [
      {
        index: 0,
        title,
        thumbnail: firstString(data.thumbnail, data.thumb),
        isImage,
        formats: [{ id: isImage ? "image" : "video", label: isImage ? "Image" : "Best quality", url: any, kind: isImage ? "image" : "video", height: null }],
      },
    ]
  }

  throw new Error(`${name}: could not parse media`)
}

/** Resolve a URL into normalized downloadable items. */
export async function socialInfo(url: string): Promise<{ items: SocialItem[]; source: string }> {
  const h = socialMatch(url)
  if (!h) throw new Error("Unsupported URL for social engine")
  const data = await runSocialFetch(h.fn, url)
  const items = await normalize(h.name, data)
  return { items, source: h.name }
}
