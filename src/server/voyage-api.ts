// VoyageAI embeddings proxy.
//
// The Voyage API key is a SERVER secret — it is read from the environment
// (VOYAGE_API_KEY) and never sent to the browser. The client posts text chunks
// here and gets back embedding vectors, which it uses for in-browser retrieval
// (RAG) when chatting with a PDF. We use Voyage's latest multimodal model so
// the same pipeline can later embed page images too.
import { Hono } from "hono"

const VOYAGE_URL = "https://api.voyageai.com/v1/multimodalembeddings"
const MODEL = process.env.VOYAGE_MODEL || "voyage-multimodal-3"

// Voyage caps inputs per request; batch conservatively.
const BATCH = 32

interface EmbedBody {
  inputs?: unknown
  inputType?: "document" | "query"
}

function getKey(): string {
  return process.env.VOYAGE_API_KEY?.trim() || ""
}

async function embedBatch(texts: string[], inputType: "document" | "query", key: string): Promise<number[][]> {
  const res = await fetch(VOYAGE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODEL,
      input_type: inputType,
      inputs: texts.map((t) => ({ content: [{ type: "text", text: t }] })),
    }),
  })
  if (!res.ok) {
    let detail = ""
    try {
      const e = await res.json()
      detail = e?.detail || e?.error || JSON.stringify(e)
    } catch {
      detail = await res.text().catch(() => "")
    }
    throw new Error(`Voyage ${res.status}: ${detail || "request failed"}`)
  }
  const data = await res.json()
  const rows: { embedding: number[]; index: number }[] = data?.data ?? []
  // Preserve request order.
  return rows.sort((a, b) => a.index - b.index).map((r) => r.embedding)
}

export const app = new Hono()

// Report whether embeddings are available (key present) + which model.
app.get("/api/embed", (c) => c.json({ configured: getKey().length > 0, model: MODEL }))

app.post("/api/embed", async (c) => {
  const key = getKey()
  if (!key) {
    return c.json({ error: "VOYAGE_API_KEY is not set on the server." }, 503)
  }

  let body: EmbedBody
  try {
    body = (await c.req.json()) as EmbedBody
  } catch {
    return c.json({ error: "Invalid JSON body." }, 400)
  }

  const inputs = Array.isArray(body.inputs) ? (body.inputs as unknown[]).map((x) => String(x ?? "")) : []
  const inputType = body.inputType === "query" ? "query" : "document"
  if (!inputs.length) return c.json({ error: "No inputs provided." }, 400)
  if (inputs.length > 2048) return c.json({ error: "Too many inputs (max 2048)." }, 400)

  try {
    const out: number[][] = []
    for (let i = 0; i < inputs.length; i += BATCH) {
      const batch = inputs.slice(i, i + BATCH)
      out.push(...(await embedBatch(batch, inputType, key)))
    }
    return c.json({ model: MODEL, embeddings: out })
  } catch (e: any) {
    return c.json({ error: e?.message ?? "Embedding failed." }, 502)
  }
})
