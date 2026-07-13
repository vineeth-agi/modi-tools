"use client"

import { useEffect, useRef, useState } from "react"
import {
  SendIcon,
  Loader2Icon,
  Trash2Icon,
  SparklesIcon,
  CopyIcon,
  CheckIcon,
  StopCircleIcon,
  FileTextIcon,
  DatabaseIcon,
  AlertTriangleIcon,
} from "lucide-react"
import { Button } from "./ui/button"
import { Markdown } from "./markdown"
import { cn } from "../lib/utils"
import { extractText } from "../lib/pdf-engine"
import { streamGenerate, type ChatTurn } from "../lib/gemini"
import {
  chunkText,
  embedTexts,
  isEmbeddingConfigured,
  topKChunks,
  type Chunk,
} from "../lib/embeddings"

interface Message {
  role: "user" | "assistant"
  content: string
}

type IndexState =
  | { mode: "loading" }
  | { mode: "fulltext"; text: string }
  | { mode: "rag"; chunks: Chunk[] }

const SUGGESTIONS = [
  "Summarize this document in a few bullet points",
  "What are the key dates or numbers mentioned?",
  "Explain the main argument in simple terms",
  "List any action items or next steps",
]

const SYSTEM =
  "You are a helpful assistant answering questions about a document the user has provided. " +
  "Use only the provided document context to answer. If the answer is not in the context, say so clearly. " +
  "Format answers in concise Markdown (use bullet points and bold for key terms where helpful)."

const FULLTEXT_CAP = 600_000 // chars sent to Gemini in fallback mode

export function ChatPanel({ file }: { file: File }) {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState("")
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [index, setIndex] = useState<IndexState>({ mode: "loading" })
  const [indexNote, setIndexNote] = useState("Reading document…")
  const [docError, setDocError] = useState<string | null>(null)
  const [copied, setCopied] = useState<number | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  // Read the document, then build a retrieval index (Voyage embeddings if the
  // server has a key, otherwise full-text mode).
  useEffect(() => {
    let cancelled = false
    setIndex({ mode: "loading" })
    setIndexNote("Reading document…")
    setDocError(null)
    setMessages([])

    ;(async () => {
      try {
        const text = await extractText(file)
        if (cancelled) return
        if (!text.trim()) {
          setDocError("No selectable text found in this PDF. It may be a scan — try OCR PDF first.")
          return
        }

        const chunks = chunkText(text)
        let configured = false
        try {
          configured = await isEmbeddingConfigured()
        } catch {
          configured = false
        }
        if (cancelled) return

        if (configured && chunks.length > 1) {
          setIndexNote(`Indexing ${chunks.length} chunks…`)
          try {
            const vectors = await embedTexts(chunks, "document")
            if (cancelled) return
            const indexed: Chunk[] = chunks.map((t, i) => ({ text: t, embedding: vectors[i] }))
            setIndex({ mode: "rag", chunks: indexed })
            setIndexNote(`${chunks.length} chunks · semantic retrieval`)
            return
          } catch {
            // Fall through to full-text mode on any embedding error.
          }
        }
        if (cancelled) return
        setIndex({ mode: "fulltext", text })
        setIndexNote(
          text.length > FULLTEXT_CAP
            ? `Full-text · first ${(FULLTEXT_CAP / 1000) | 0}k chars`
            : "Full-text · whole document loaded",
        )
      } catch (e: any) {
        if (!cancelled) setDocError(e?.message ?? "Could not read this PDF.")
      }
    })()

    return () => {
      cancelled = true
    }
  }, [file])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, streaming])

  useEffect(() => () => abortRef.current?.abort(), [])

  // Auto-grow the composer textarea.
  function autosize() {
    const el = taRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }

  // Build the document context for a question (RAG retrieval or full text).
  async function buildContext(question: string): Promise<string> {
    if (index.mode === "rag") {
      const [qEmb] = await embedTexts([question], "query")
      const top = topKChunks(index.chunks, qEmb, 6)
      return `Relevant excerpts from the document:\n\n${top.join("\n\n---\n\n")}`
    }
    if (index.mode === "fulltext") {
      return `Document content:\n\n${index.text.slice(0, FULLTEXT_CAP)}`
    }
    return ""
  }

  async function send(text: string) {
    const q = text.trim()
    if (!q || streaming || index.mode === "loading") return
    setError(null)
    setInput("")
    requestAnimationFrame(autosize)

    const history = messages
    setMessages([...history, { role: "user", content: q }, { role: "assistant", content: "" }])
    setStreaming(true)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const context = await buildContext(q)
      const contents: ChatTurn[] = [
        ...history.map<ChatTurn>((m) => ({ role: m.role === "user" ? "user" : "model", text: m.content })),
        { role: "user", text: `${context}\n\nQuestion: ${q}` },
      ]

      let acc = ""
      for await (const delta of streamGenerate({ system: SYSTEM, contents, signal: controller.signal })) {
        acc += delta
        setMessages((m) => {
          const copy = m.slice()
          copy[copy.length - 1] = { role: "assistant", content: acc }
          return copy
        })
      }
      if (!acc.trim()) {
        setMessages((m) => m.slice(0, -1))
        setError("The model returned an empty response. Try rephrasing.")
      }
    } catch (e: any) {
      if (e?.name === "AbortError") {
        setMessages((m) => (m[m.length - 1]?.content ? m : m.slice(0, -1)))
      } else {
        setMessages((m) => m.slice(0, -1))
        setError(e?.message ?? "Something went wrong.")
      }
    } finally {
      setStreaming(false)
      abortRef.current = null
    }
  }

  function stop() {
    abortRef.current?.abort()
  }
  function clear() {
    if (streaming) stop()
    setMessages([])
    setError(null)
  }
  async function copy(idx: number, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(idx)
      setTimeout(() => setCopied((c) => (c === idx ? null : c)), 1500)
    } catch {
      /* ignore */
    }
  }

  const loading = index.mode === "loading"
  const empty = messages.length === 0

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Context strip */}
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-2 sm:px-6">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          {loading ? (
            <Loader2Icon className="size-3 shrink-0 animate-spin" />
          ) : index.mode === "rag" ? (
            <DatabaseIcon className="size-3 shrink-0" />
          ) : (
            <FileTextIcon className="size-3 shrink-0" />
          )}
          <span className="truncate">{indexNote}</span>
        </span>
        {!empty && (
          <Button size="xs" variant="ghost" onClick={clear}>
            <Trash2Icon /> Clear
          </Button>
        )}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6">
          {docError ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              <span>{docError}</span>
            </div>
          ) : empty ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-center">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/20 to-violet-500/10 text-primary">
                <SparklesIcon className="size-6" />
              </div>
              <div>
                <p className="font-medium text-base">
                  {loading ? "Preparing your document…" : "Ask anything about this PDF"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {loading ? "Reading and indexing the content." : "Pick a starter or type your own question."}
                </p>
              </div>
              {!loading && (
                <div className="mt-1 grid w-full max-w-lg gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className="rounded-xl border border-border bg-foreground/[0.02] px-3 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:bg-foreground/[0.04] hover:text-foreground"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            messages.map((m, i) =>
              m.role === "user" ? (
                <div
                  key={i}
                  className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground shadow-xs animate-in fade-in slide-in-from-bottom-1"
                >
                  {m.content}
                </div>
              ) : (
                <div key={i} className="group flex w-full gap-3 animate-in fade-in">
                  <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/20 to-violet-500/10 text-primary">
                    <SparklesIcon className="size-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {m.content ? (
                      <Markdown content={m.content} />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-muted-foreground text-sm">
                        <Loader2Icon className="size-3.5 animate-spin" /> Thinking…
                      </span>
                    )}
                    {m.content && (
                      <button
                        type="button"
                        onClick={() => copy(i, m.content)}
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                        aria-label="Copy answer"
                      >
                        {copied === i ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
                        {copied === i ? "Copied" : "Copy"}
                      </button>
                    )}
                  </div>
                </div>
              ),
            )
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-border/60 bg-background/60 px-4 py-3 sm:px-6">
        <div className="mx-auto w-full max-w-3xl">
          {error && (
            <div className="mb-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive-foreground text-sm">
              {error}
            </div>
          )}
          <div className="flex items-end gap-2 rounded-2xl border border-input bg-background px-2 py-1.5 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/24">
            <textarea
              ref={taRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                autosize()
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  send(input)
                }
              }}
              placeholder={loading ? "Preparing document…" : "Ask about this document…"}
              rows={1}
              disabled={loading || !!docError}
              className="max-h-40 min-h-9 w-full flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground/72 disabled:opacity-60"
            />
            {streaming ? (
              <Button size="icon" variant="outline" onClick={stop} aria-label="Stop">
                <StopCircleIcon />
              </Button>
            ) : (
              <Button
                size="icon"
                onClick={() => send(input)}
                disabled={loading || !!docError || !input.trim()}
                aria-label="Send"
              >
                <SendIcon />
              </Button>
            )}
          </div>
          <p className="mt-1.5 text-center text-[11px] text-muted-foreground/70">
            Press Enter to send · Shift+Enter for a new line · runs in your browser
          </p>
        </div>
      </div>
    </div>
  )
}
