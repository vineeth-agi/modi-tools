// Client-side retrieval helpers for "Chat with PDF".
//
// The actual embedding happens on the server (which holds the VoyageAI key);
// this module chunks the document, asks the server to embed chunks/queries,
// and does cosine-similarity retrieval entirely in the browser. When Voyage is
// not configured the chat falls back to sending the full text to Gemini.

export interface Chunk {
  text: string
  embedding?: number[]
  page?: number
}

// Split text into overlapping chunks on paragraph/line boundaries.
export function chunkText(text: string, target = 1200, overlap = 200): string[] {
  const clean = text.replace(/\r\n/g, "\n").trim()
  if (!clean) return []
  const paras = clean.split(/\n{2,}/)
  const chunks: string[] = []
  let buf = ""
  const push = () => {
    const t = buf.trim()
    if (t) chunks.push(t)
    buf = ""
  }
  for (const para of paras) {
    if (para.length > target * 1.5) {
      // Very long paragraph — hard-split it.
      push()
      for (let i = 0; i < para.length; i += target - overlap) {
        chunks.push(para.slice(i, i + target))
      }
      continue
    }
    if ((buf + "\n\n" + para).length > target) {
      push()
      buf = para
    } else {
      buf = buf ? `${buf}\n\n${para}` : para
    }
  }
  push()

  // Add a little overlap between consecutive chunks for context continuity.
  if (overlap > 0 && chunks.length > 1) {
    return chunks.map((c, i) => (i === 0 ? c : `${chunks[i - 1].slice(-overlap)} ${c}`))
  }
  return chunks
}

export async function isEmbeddingConfigured(): Promise<boolean> {
  try {
    const res = await fetch("/api/embed")
    if (!res.ok) return false
    const data = await res.json()
    return Boolean(data?.configured)
  } catch {
    return false
  }
}

export async function embedTexts(
  inputs: string[],
  inputType: "document" | "query",
): Promise<number[][]> {
  const res = await fetch("/api/embed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ inputs, inputType }),
  })
  if (!res.ok) {
    let msg = `Embedding failed (${res.status}).`
    try {
      const e = await res.json()
      if (e?.error) msg = e.error
    } catch {
      /* ignore */
    }
    throw new Error(msg)
  }
  const data = await res.json()
  return data?.embeddings ?? []
}

function cosine(a: number[], b: number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb)
  return denom ? dot / denom : 0
}

// Return the top-k chunk texts most similar to the query embedding.
export function topKChunks(
  chunks: Chunk[],
  queryEmbedding: number[],
  k: number,
): string[] {
  const scored = chunks
    .filter((c) => c.embedding)
    .map((c) => ({ text: c.text, score: cosine(c.embedding!, queryEmbedding) }))
    .sort((a, b) => b.score - a.score)
  return scored.slice(0, k).map((s) => s.text)
}
