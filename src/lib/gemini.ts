// Client-side Google Gemini (AI Studio) helper.
// The API key is stored only in the browser (localStorage) and sent directly
// from the browser to Google's API. It never touches our server.
const STORAGE_KEY = "modi_tools_gemini_key"
export const GEMINI_MODEL = "gemini-3.1-flash-lite"
const BASE = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}`
const ENDPOINT = `${BASE}:generateContent`
const STREAM_ENDPOINT = `${BASE}:streamGenerateContent?alt=sse`

export function getApiKey(): string {
  if (typeof localStorage === "undefined") return ""
  return localStorage.getItem(STORAGE_KEY) ?? ""
}

export function setApiKey(key: string) {
  if (typeof localStorage === "undefined") return
  if (key) localStorage.setItem(STORAGE_KEY, key.trim())
  else localStorage.removeItem(STORAGE_KEY)
}

export function hasApiKey(): boolean {
  return getApiKey().length > 0
}

interface GenerateOpts {
  system?: string
  prompt: string
}

// Calls Gemini generateContent directly from the browser using the user's key.
export async function generate({ system, prompt }: GenerateOpts): Promise<string> {
  const key = getApiKey()
  if (!key) throw new Error("No Gemini API key set.")

  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2 },
  }
  if (system) body.systemInstruction = { parts: [{ text: system }] }

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    let detail = ""
    try {
      const e = await res.json()
      detail = e?.error?.message ?? ""
    } catch {
      /* ignore */
    }
    if (res.status === 400 && /API key not valid/i.test(detail)) {
      throw new Error("Your API key was rejected. Double-check it in Google AI Studio.")
    }
    throw new Error(`Gemini error ${res.status}${detail ? `: ${detail}` : ""}`)
  }

  const data = await res.json()
  const parts = data?.candidates?.[0]?.content?.parts
  const text = Array.isArray(parts) ? parts.map((p: any) => p.text ?? "").join("") : ""
  if (!text) {
    const reason = data?.candidates?.[0]?.finishReason
    throw new Error(reason ? `No text returned (${reason}).` : "No text returned by the model.")
  }
  return text.trim()
}

// ---- streaming / multi-turn chat ----

export type ChatRole = "user" | "model"
export interface ChatTurn {
  role: ChatRole
  text: string
}

interface StreamOpts {
  system?: string
  contents: ChatTurn[]
  temperature?: number
  signal?: AbortSignal
}

async function readError(res: Response): Promise<string> {
  let detail = ""
  try {
    const e = await res.json()
    detail = e?.error?.message ?? ""
  } catch {
    /* ignore */
  }
  if (res.status === 400 && /API key not valid/i.test(detail)) {
    return "Your API key was rejected. Double-check it in Google AI Studio."
  }
  return `Gemini error ${res.status}${detail ? `: ${detail}` : ""}`
}

// Streams a multi-turn completion using server-sent events, yielding text
// deltas as they arrive. Talks directly to Google from the browser (BYOK).
export async function* streamGenerate({
  system,
  contents,
  temperature = 0.3,
  signal,
}: StreamOpts): AsyncGenerator<string, void, unknown> {
  const key = getApiKey()
  if (!key) throw new Error("No Gemini API key set.")

  const body: Record<string, unknown> = {
    contents: contents.map((c) => ({ role: c.role, parts: [{ text: c.text }] })),
    generationConfig: { temperature },
  }
  if (system) body.systemInstruction = { parts: [{ text: system }] }

  const res = await fetch(STREAM_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
    signal,
  })

  if (!res.ok || !res.body) {
    throw new Error(await readError(res))
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let emitted = false

  // Parse server-sent events: frames are newline-delimited; each "data:" line
  // carries a JSON chunk with the next text delta.
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let nl: number
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (!line.startsWith("data:")) continue
      const payload = line.slice(5).trim()
      if (!payload || payload === "[DONE]") continue
      try {
        const json = JSON.parse(payload)
        const parts = json?.candidates?.[0]?.content?.parts
        const text = Array.isArray(parts) ? parts.map((p: any) => p.text ?? "").join("") : ""
        if (text) {
          emitted = true
          yield text
        }
      } catch {
        /* partial frame — wait for more data */
      }
    }
  }

  if (!emitted) throw new Error("No text returned by the model.")
}
