"use client"

import { useMemo, useState } from "react"
import * as Icons from "lucide-react"
import {
  SearchIcon,
  FileTextIcon,
  CheckCircle2Icon,
  CircleDashedIcon,
  KeyRoundIcon,
} from "lucide-react"
import { Link } from "@tanstack/react-router"
import { Card } from "./ui/card"
import { Input } from "./ui/input"
import { cn } from "../lib/utils"
import { CATEGORIES, TOOLS, type ToolCategory, type ToolDef, type ToolStatus } from "../lib/tools"

const STATUS_META: Record<ToolStatus, { label: string; cls: string; Icon: typeof CheckCircle2Icon }> = {
  ready: { label: "Ready", cls: "text-emerald-600 dark:text-emerald-400", Icon: CheckCircle2Icon },
  partial: { label: "Partial", cls: "text-amber-600 dark:text-amber-400", Icon: CircleDashedIcon },
  "needs-key": { label: "Needs key", cls: "text-sky-600 dark:text-sky-400", Icon: KeyRoundIcon },
  byok: { label: "Your key", cls: "text-violet-600 dark:text-violet-400", Icon: KeyRoundIcon },
}

function LucideIcon({ name, className }: { name: string; className?: string }) {
  const Cmp = (Icons as any)[name] ?? Icons.FileIcon
  return <Cmp className={className} />
}

export function PdfHub() {
  const [query, setQuery] = useState("")
  const [cat, setCat] = useState<ToolCategory | "All">("All")

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return TOOLS.filter((t) => {
      if (cat !== "All" && t.category !== cat) return false
      if (!q) return true
      return (
        t.title.toLowerCase().includes(q) ||
        t.blurb.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      )
    })
  }, [query, cat])

  const grouped = useMemo(() => {
    const map = new Map<ToolCategory, ToolDef[]>()
    for (const t of filtered) {
      const arr = map.get(t.category) ?? []
      arr.push(t)
      map.set(t.category, arr)
    }
    return map
  }, [filtered])

  const readyCount = TOOLS.filter((t) => t.status === "ready").length

  return (
    <div className="grid min-h-svh grid-cols-[240px_1fr] bg-background text-foreground">
      {/* Sidebar */}
      <aside className="flex h-svh flex-col border-r border-border/60 bg-foreground/[0.02]">
        <div className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-3">
          <div className="flex size-7 items-center justify-center rounded-md bg-gradient-to-br from-primary/70 to-primary/30 ring-1 ring-border/60">
            <FileTextIcon className="size-3.5 text-primary-foreground" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-medium text-sm">Modi Tools</div>
            <div className="truncate font-mono text-[10px] text-muted-foreground uppercase tracking-[0.2em]">
              PDF · {TOOLS.length} tools · {readyCount} ready
            </div>
          </div>
        </div>

        <nav className="mt-3 flex-1 overflow-y-auto px-2 pb-4">
          <ul className="flex flex-col gap-0.5">
            <CatItem label="All tools" active={cat === "All"} onClick={() => setCat("All")} count={TOOLS.length} />
            {CATEGORIES.map((c) => (
              <CatItem
                key={c}
                label={c}
                active={cat === c}
                onClick={() => setCat(c)}
                count={TOOLS.filter((t) => t.category === c).length}
              />
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2 border-t border-border/60 px-3 py-2.5">
          <div className="flex size-7 items-center justify-center rounded-full bg-foreground font-medium text-[11px] text-background">
            P
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium text-sm">Modi Tools</div>
            <div className="flex items-center gap-1.5 truncate text-muted-foreground text-xs">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Local & private
            </div>
          </div>
        </div>
      </aside>

      {/* Main */}
      <main className="flex h-svh flex-col overflow-hidden">
        <header className="flex flex-col gap-4 border-b border-border/60 px-8 py-6">
          <div>
            <h1 className="font-semibold text-2xl tracking-tight">Every tool you need to work with PDFs</h1>
            <p className="mt-1 text-muted-foreground text-sm">
              Merge, split, convert, edit, secure and analyze PDFs. Files are processed in your browser.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 max-w-md">
            <SearchIcon className="size-4 opacity-50" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tools…"
              className="h-auto border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
            />
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-8 py-6">
          {[...grouped.keys()].length === 0 && (
            <div className="py-20 text-center text-muted-foreground text-sm">No tools match "{query}".</div>
          )}
          {[...grouped.entries()].map(([category, tools]) => (
            <section key={category} className="mb-8">
              <div className="mb-3 flex items-center gap-2">
                <h2 className="font-mono text-[11px] uppercase tracking-[0.25em] text-muted-foreground">
                  {category}
                </h2>
                <span className="font-mono text-[10px] text-muted-foreground/60">{tools.length}</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tools.map((t) => (
                  <ToolCard key={t.slug} tool={t} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  )
}

function CatItem({ label, active, onClick, count }: { label: string; active: boolean; onClick: () => void; count: number }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
          active
            ? "bg-foreground/[0.06] text-foreground"
            : "text-muted-foreground hover:bg-foreground/[0.03] hover:text-foreground",
        )}
      >
        <span className="truncate">{label}</span>
        <span className="font-mono text-[10px] text-muted-foreground/60">{count}</span>
      </button>
    </li>
  )
}

function ToolCard({ tool }: { tool: ToolDef }) {
  const s = STATUS_META[tool.status]
  return (
    <Card
      render={
        <Link
          to="/pdf/$slug"
          params={{ slug: tool.slug }}
          className="cursor-pointer text-left transition-shadow hover:shadow-sm"
        />
      }
    >
      <div className="flex items-start gap-3 p-4">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.04] ring-1 ring-border/60">
          <LucideIcon name={tool.icon} className="size-4.5 opacity-80" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="truncate font-medium text-sm">{tool.title}</h3>
            <span className={cn("flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider", s.cls)}>
              <s.Icon className="size-3" />
              {s.label}
            </span>
          </div>
          <p className="mt-0.5 line-clamp-2 text-muted-foreground text-xs">{tool.blurb}</p>
        </div>
      </div>
    </Card>
  )
}
