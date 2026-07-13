"use client"

import { useEffect, useMemo, useState } from "react"
import {
  Loader2Icon,
  RotateCwIcon,
  RotateCcwIcon,
  Trash2Icon,
  Undo2Icon,
  DownloadIcon,
  CheckCircle2Icon,
  GripVerticalIcon,
  CheckSquareIcon,
  SquareIcon,
} from "lucide-react"
import { Button } from "../ui/button"
import { cn } from "../../lib/utils"
import * as pdf from "../../lib/pdf-engine"
import type { PagePreview, PagePlan, OutFile } from "../../lib/pdf-engine"

interface PageItem {
  id: string
  srcIndex: number // 0-based original page index
  rotate: number // 0/90/180/270
  deleted: boolean
}

type Mode = "organize" | "rotate" | "remove-pages" | "extract-pages"

const COPY: Record<Mode, { verb: string; suffix: string; hint: string }> = {
  organize: {
    verb: "Save reordered PDF",
    suffix: "organized",
    hint: "Drag pages to reorder. Rotate or delete any page, then save.",
  },
  rotate: {
    verb: "Save rotated PDF",
    suffix: "rotated",
    hint: "Rotate individual pages or all at once, then save.",
  },
  "remove-pages": {
    verb: "Remove pages & save",
    suffix: "cleaned",
    hint: "Mark the pages you don't want, then save the rest.",
  },
  "extract-pages": {
    verb: "Extract selected & save",
    suffix: "extracted",
    hint: "Select the pages to keep — only those go into the new PDF.",
  },
}

export function PdfPageManager({ file, mode }: { file: File; mode: Mode }) {
  const [previews, setPreviews] = useState<PagePreview[] | null>(null)
  const [items, setItems] = useState<PageItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<OutFile | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [dragId, setDragId] = useState<string | null>(null)
  const [rangeInput, setRangeInput] = useState("")

  const copy = COPY[mode]
  const isExtract = mode === "extract-pages"

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setDone(null)
    pdf
      .renderPreviews(file, 1.2)
      .then((p) => {
        if (cancelled) return
        setPreviews(p)
        setItems(p.map((pg) => ({ id: `p${pg.index}`, srcIndex: pg.index - 1, rotate: 0, deleted: false })))
        setLoading(false)
      })
      .catch((e: any) => {
        if (!cancelled) {
          setError(e?.message ?? "Could not render this PDF.")
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [file])

  const previewById = useMemo(() => {
    const m = new Map<number, PagePreview>()
    previews?.forEach((p) => m.set(p.index - 1, p))
    return m
  }, [previews])

  function toggleSelect(id: string) {
    setSelected((s) => {
      const next = new Set(s)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }
  function selectAll() {
    setSelected(new Set(items.filter((i) => !i.deleted).map((i) => i.id)))
  }
  function selectNone() {
    setSelected(new Set())
  }

  function applyRangeSelection() {
    const next = new Set<string>(isExtract ? selected : undefined)
    const total = items.length
    for (const partRaw of rangeInput.split(",")) {
      const part = partRaw.trim()
      if (!part) continue
      const m = part.match(/^(\d+)\s*-\s*(\d+)$/)
      if (m) {
        let a = parseInt(m[1], 10)
        let b = parseInt(m[2], 10)
        if (a > b) [a, b] = [b, a]
        for (let p = a; p <= b; p++) if (p >= 1 && p <= total) next.add(`p${p}`)
      } else if (/^\d+$/.test(part)) {
        const p = parseInt(part, 10)
        if (p >= 1 && p <= total) next.add(`p${p}`)
      }
    }
    setSelected(next)
    setRangeInput("")
  }

  function rotateItems(ids: string[], dir: 1 | -1) {
    setSelected(selected) // no-op keep
    setItems((arr) =>
      arr.map((it) => (ids.includes(it.id) ? { ...it, rotate: (((it.rotate + dir * 90) % 360) + 360) % 360 } : it)),
    )
  }
  function rotateAll(dir: 1 | -1) {
    rotateItems(items.map((i) => i.id), dir)
  }
  function toggleDeleted(id: string) {
    setItems((arr) => arr.map((it) => (it.id === id ? { ...it, deleted: !it.deleted } : it)))
  }

  function onDrop(targetId: string) {
    if (!dragId || dragId === targetId) return
    setItems((arr) => {
      const from = arr.findIndex((i) => i.id === dragId)
      const to = arr.findIndex((i) => i.id === targetId)
      if (from < 0 || to < 0) return arr
      const copyArr = arr.slice()
      const [moved] = copyArr.splice(from, 1)
      copyArr.splice(to, 0, moved)
      return copyArr
    })
    setDragId(null)
  }

  function buildPlan(): PagePlan[] {
    if (isExtract) {
      return items.filter((i) => selected.has(i.id) && !i.deleted).map((i) => ({ index: i.srcIndex, rotate: i.rotate }))
    }
    return items.filter((i) => !i.deleted).map((i) => ({ index: i.srcIndex, rotate: i.rotate }))
  }

  async function apply() {
    setBusy(true)
    setError(null)
    try {
      const plan = buildPlan()
      if (!plan.length) throw new Error(isExtract ? "Select at least one page to extract." : "Nothing left to save.")
      const out = await pdf.composePages(file, plan, copy.suffix)
      setDone(out)
    } catch (e: any) {
      setError(e?.message ?? "Could not build the PDF.")
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
        <span className="animate-pulse font-medium">Rendering pages…</span>
      </div>
    )
  }
  if (error && !items.length) {
    return <div className="py-10 text-center text-sm text-muted-foreground">{error}</div>
  }

  const keptCount = items.filter((i) => !i.deleted).length
  const planCount = isExtract ? selected.size : keptCount

  return (
    <div className="flex flex-col gap-3 p-5">
      {/* Toolbar */}
      <div className="sticky top-0 z-10 -mx-5 -mt-5 flex flex-wrap items-center gap-2 border-b border-border/60 bg-background/80 px-5 py-2.5 backdrop-blur">
        <p className="mr-auto text-xs text-muted-foreground">{copy.hint}</p>
        {mode === "rotate" && (
          <>
            <Button size="xs" variant="outline" onClick={() => rotateAll(-1)}>
              <RotateCcwIcon /> All left
            </Button>
            <Button size="xs" variant="outline" onClick={() => rotateAll(1)}>
              <RotateCwIcon /> All right
            </Button>
          </>
        )}
        {isExtract && (
          <>
            <Button size="xs" variant="ghost" onClick={selectAll}>
              Select all
            </Button>
            <Button size="xs" variant="ghost" onClick={selectNone} disabled={!selected.size}>
              Clear
            </Button>
            <div className="mx-2 flex items-center gap-1.5 border-l border-border/60 pl-3">
              <input
                type="text"
                value={rangeInput}
                onChange={(e) => setRangeInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && applyRangeSelection()}
                placeholder="e.g. 1-3, 5"
                className="h-7 w-28 rounded-md border border-input bg-background px-2 text-xs placeholder:text-muted-foreground/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/50"
              />
              <Button size="xs" variant="secondary" onClick={applyRangeSelection} disabled={!rangeInput.trim()}>
                Select
              </Button>
            </div>
          </>
        )}
        <span className="font-mono text-[10px] text-muted-foreground">
          {planCount} / {items.length} page{items.length === 1 ? "" : "s"}
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive-foreground text-sm">
          {error}
        </div>
      )}

      {done ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-6 animate-in fade-in">
          <CheckCircle2Icon className="size-7 text-emerald-600 dark:text-emerald-400" />
          <span className="text-sm font-medium">Your PDF is ready.</span>
          <div className="flex gap-2">
            <Button onClick={() => pdf.downloadFile(done)}>
              <DownloadIcon /> Download {done.name}
            </Button>
            <Button variant="outline" onClick={() => setDone(null)}>
              <Undo2Icon /> Keep editing
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((it, pos) => {
            const pv = previewById.get(it.srcIndex)
            const isSel = selected.has(it.id)
            return (
              <div
                key={it.id}
                draggable={mode === "organize"}
                onDragStart={() => setDragId(it.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => onDrop(it.id)}
                onClick={() => isExtract && !it.deleted && toggleSelect(it.id)}
                className={cn(
                  "group relative flex flex-col gap-1.5 rounded-lg border bg-background p-2 transition-all",
                  it.deleted ? "border-destructive/40 opacity-40" : "border-border/60",
                  isExtract && !it.deleted && "cursor-pointer hover:border-primary/60",
                  isExtract && isSel && "border-primary ring-2 ring-primary/40",
                  mode === "organize" && "cursor-grab active:cursor-grabbing",
                  dragId === it.id && "opacity-50",
                )}
              >
                <div className="relative overflow-hidden rounded border border-border/60 bg-foreground/[0.02]">
                  {pv ? (
                    <img
                      src={pv.dataUrl}
                      alt={`Page ${it.srcIndex + 1}`}
                      draggable={false}
                      className="block w-full transition-transform duration-200"
                      style={{ transform: `rotate(${it.rotate}deg)` }}
                    />
                  ) : (
                    <div className="aspect-[3/4]" />
                  )}
                  {mode === "organize" && (
                    <div className="absolute left-1 top-1 rounded bg-background/80 p-0.5 text-muted-foreground opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">
                      <GripVerticalIcon className="size-3.5" />
                    </div>
                  )}
                  {isExtract && (
                    <div className="absolute right-1 top-1 text-primary">
                      {isSel ? <CheckSquareIcon className="size-4" /> : <SquareIcon className="size-4 opacity-50" />}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {pos + 1}
                    {it.srcIndex + 1 !== pos + 1 ? ` · src ${it.srcIndex + 1}` : ""}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {mode !== "extract-pages" && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          rotateItems([it.id], 1)
                        }}
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                        aria-label="Rotate page"
                      >
                        <RotateCwIcon className="size-3.5" />
                      </button>
                    )}
                    {mode !== "extract-pages" && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleDeleted(it.id)
                        }}
                        className={cn(
                          "rounded p-1 transition-colors hover:bg-foreground/[0.06]",
                          it.deleted ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground hover:text-destructive-foreground",
                        )}
                        aria-label={it.deleted ? "Restore page" : "Delete page"}
                      >
                        {it.deleted ? <Undo2Icon className="size-3.5" /> : <Trash2Icon className="size-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {!done && (
        <div className="sticky bottom-0 -mx-5 -mb-5 flex justify-end border-t border-border/60 bg-background/80 px-5 py-2.5 backdrop-blur">
          <Button onClick={apply} disabled={busy || planCount === 0} loading={busy}>
            {copy.verb}
          </Button>
        </div>
      )}
    </div>
  )
}
