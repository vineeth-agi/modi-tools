"use client"

import { useRef, useState } from "react"
import {
  KeyRoundIcon,
  ShieldCheckIcon,
  ExternalLinkIcon,
  Loader2Icon,
  EyeIcon,
  EyeOffIcon,
  Trash2Icon,
  StopCircleIcon,
  CopyIcon,
  CheckIcon,
  SparklesIcon,
  FileTextIcon,
  LanguagesIcon,
} from "lucide-react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import type { ToolDef } from "../lib/tools"
import { extractText } from "../lib/pdf-engine"
import { streamGenerate, getApiKey, setApiKey, GEMINI_MODEL } from "../lib/gemini"
import { Markdown } from "./markdown"
import { ChatPanel } from "./chat-panel"
import { PanelSection } from "./editor/tool-editor-layout"

// ---------------------------------------------------------------------------
// Public surface used by the PDF tool editor.
//   <AiCenter>   → full-height working area (chat / summarize / translate)
//   <AiKeyGate>  → centered BYOK key onboarding shown until a key is saved
//   <AiSidebar>  → right "Assistant" panel (model, key, document, privacy)
// ---------------------------------------------------------------------------

export function AiCenter({ tool, file }: { tool: ToolDef; file: File }) {
  if (tool.slug === "chat") return <ChatPanel file={file} />
  return <AiRunner tool={tool} file={file} />
}

export function AiKeyGate({ onSaved }: { onSaved: () => void }) {
  const [value, setValue] = useState("")
  const [show, setShow] = useState(false)

  function save() {
    if (!value.trim()) return
    setApiKey(value.trim())
    onSaved()
  }

  return (
    <div className="flex h-full min-h-0 items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-md animate-in fade-in slide-in-from-bottom-2">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/20 to-primary/10 text-violet-600 ring-1 ring-violet-500/20 dark:text-violet-400">
            <SparklesIcon className="size-6" />
          </div>
          <div>
            <h2 className="font-semibold text-lg tracking-tight">Connect your AI key</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              These tools run on Google Gemini ({GEMINI_MODEL}). Bring your own free key — it stays in
              your browser.
            </p>
          </div>
        </div>

        <ol className="mt-5 flex flex-col gap-2 rounded-xl border border-border bg-foreground/[0.02] p-4 text-sm text-muted-foreground">
          <li className="flex gap-2">
            <Step n={1} />
            <span>
              Open{" "}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-medium text-foreground underline underline-offset-2"
              >
                Google AI Studio <ExternalLinkIcon className="size-3" />
              </a>{" "}
              and sign in.
            </span>
          </li>
          <li className="flex gap-2">
            <Step n={2} />
            <span>
              Click <span className="font-medium text-foreground">Create API key</span>.
            </span>
          </li>
          <li className="flex gap-2">
            <Step n={3} />
            <span>Copy it and paste below.</span>
          </li>
        </ol>

        <div className="mt-4 flex items-center gap-2">
          <Input
            type={show ? "text" : "password"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="AIza…"
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
          <Button size="icon" variant="outline" onClick={() => setShow((s) => !s)} aria-label="Toggle visibility">
            {show ? <EyeOffIcon /> : <EyeIcon />}
          </Button>
        </div>

        <Button onClick={save} disabled={!value.trim()} className="mt-3 w-full">
          <KeyRoundIcon /> Save key & continue
        </Button>

        <div className="mt-4">
          <PrivacyNote />
        </div>
      </div>
    </div>
  )
}

function Step({ n }: { n: number }) {
  return (
    <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-foreground/[0.06] font-mono text-[10px] text-foreground">
      {n}
    </span>
  )
}

export function AiSidebar({
  tool,
  file,
  hasKey,
  onForget,
}: {
  tool: ToolDef
  file: File | null
  hasKey: boolean
  onForget: () => void
}) {
  const Icon = tool.slug === "summarize" ? SparklesIcon : tool.slug === "translate" ? LanguagesIcon : FileTextIcon
  return (
    <div className="flex flex-col gap-5">
      <PanelSection label="Model">
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-foreground/[0.02] px-3 py-2">
          <span className="inline-flex items-center gap-2 text-sm">
            <SparklesIcon className="size-3.5 text-violet-500" />
            <span className="font-mono text-[11px]">{GEMINI_MODEL}</span>
          </span>
          {hasKey && (
            <Button size="xs" variant="ghost" onClick={onForget}>
              <Trash2Icon /> Forget
            </Button>
          )}
        </div>
        {!hasKey && (
          <p className="text-xs text-muted-foreground">Add your free Gemini key to start.</p>
        )}
      </PanelSection>

      {file && (
        <PanelSection label="Document">
          <div className="flex items-center gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm">
            <Icon className="size-4 shrink-0 opacity-60" />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
              {(file.size / 1024).toFixed(0)} KB
            </span>
          </div>
        </PanelSection>
      )}

      <PanelSection label="Privacy">
        <PrivacyNote />
      </PanelSection>
    </div>
  )
}

function PrivacyNote() {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
      <ShieldCheckIcon className="mt-0.5 size-3.5 shrink-0" />
      <span>
        Your key and documents never leave your browser. Everything runs locally and talks directly
        to Google — nothing touches our servers.
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Summarize / Translate — single-shot streaming generation, full height.
// ---------------------------------------------------------------------------

function AiRunner({ tool, file }: { tool: ToolDef; file: File }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [target, setTarget] = useState("Spanish")
  const [copied, setCopied] = useState(false)
  const textCache = useRef<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const isTranslate = tool.slug === "translate"

  async function getText(): Promise<string> {
    if (textCache.current == null) textCache.current = await extractText(file)
    if (!textCache.current.trim()) throw new Error("No selectable text found in this PDF. Try OCR PDF first.")
    return textCache.current.slice(0, 100000)
  }

  async function runStream(system: string, prompt: string) {
    setBusy(true)
    setError(null)
    setResult("")
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const text = await getText()
      let acc = ""
      for await (const delta of streamGenerate({
        system,
        contents: [{ role: "user", text: prompt.replace("{{TEXT}}", () => text) }],
        signal: controller.signal,
      })) {
        acc += delta
        setResult(acc)
      }
      if (!acc.trim()) setError("The model returned an empty response.")
    } catch (e: any) {
      if (e?.name !== "AbortError") setError(e?.message ?? "Failed.")
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  const runSummarize = () =>
    runStream(
      "You summarize documents into clear, concise Markdown with a short overview and key-takeaway bullet points.",
      "Summarize this document:\n\n{{TEXT}}",
    )

  const runTranslate = () =>
    runStream(
      `Translate the user's text into ${target}. Preserve paragraph breaks and Markdown structure. Output only the translation.`,
      "{{TEXT}}",
    )

  const run = isTranslate ? runTranslate : runSummarize

  async function copy() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Action bar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-border/60 px-4 py-3 sm:px-6">
        {isTranslate ? (
          <>
            <LanguagesIcon className="size-4 text-violet-500" />
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Translate to</span>
              <Input
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="Spanish"
                className="w-40"
                size="sm"
              />
            </label>
          </>
        ) : (
          <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <SparklesIcon className="size-4 text-violet-500" />
            Generate a concise summary of this document.
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {busy ? (
            <Button size="sm" variant="outline" onClick={() => abortRef.current?.abort()}>
              <StopCircleIcon /> Stop
            </Button>
          ) : (
            <>
              {result && (
                <Button size="sm" variant="ghost" onClick={copy}>
                  {copied ? <CheckIcon /> : <CopyIcon />} {copied ? "Copied" : "Copy"}
                </Button>
              )}
              <Button size="sm" onClick={run} disabled={busy}>
                <SparklesIcon /> {result ? "Regenerate" : isTranslate ? "Translate" : "Summarize"}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Output */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
          {error && (
            <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive-foreground text-sm">
              {error}
            </div>
          )}

          {result === null && !error ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                {isTranslate ? <LanguagesIcon className="size-6" /> : <SparklesIcon className="size-6" />}
              </div>
              <p className="max-w-xs text-sm text-muted-foreground">
                {isTranslate
                  ? "Pick a target language and translate the whole document."
                  : "Hit Summarize to get a clean overview with key takeaways."}
              </p>
              <Button onClick={run} disabled={busy} loading={busy}>
                <SparklesIcon /> {isTranslate ? "Translate document" : "Summarize document"}
              </Button>
            </div>
          ) : (
            <div className="animate-in fade-in">
              {busy && !result && (
                <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Loader2Icon className="size-3.5 animate-spin" /> Generating…
                </span>
              )}
              {result && <Markdown content={result} />}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
