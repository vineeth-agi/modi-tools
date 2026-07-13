"use client"

import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import * as Icons from "lucide-react"
import { ArrowLeftIcon, UploadCloudIcon, SparklesIcon } from "lucide-react"
import { cn } from "../../lib/utils"

// Shared full-page tool editor chrome — coss-inspired premium design.
// Top bar (back + title + actions), left tool rail, center working area,
// right settings panel.

export function LucideIcon({ name, className }: { name: string; className?: string }) {
  const Cmp = (Icons as any)[name] ?? Icons.FileIcon
  return <Cmp className={className} />
}

export interface NavTool {
  slug: string
  title: string
  icon: string
  category: string
}

export function ToolEditorLayout({
  hubHref,
  hubBasePath,
  brandLabel,
  brandIcon,
  activeSlug,
  navTools,
  title,
  blurb,
  statusBadge,
  actions,
  settings,
  settingsTitle = "Settings",
  centerVariant = "default",
  children,
}: {
  hubHref: string
  hubBasePath: string
  brandLabel: string
  brandIcon: ReactNode
  activeSlug: string
  navTools: NavTool[]
  title: string
  blurb?: string
  statusBadge?: ReactNode
  actions?: ReactNode
  settings?: ReactNode
  settingsTitle?: string
  centerVariant?: "default" | "flush"
  children: ReactNode
}) {
  // Group tools by category, preserving first-seen order.
  const groups: { category: string; tools: NavTool[] }[] = []
  for (const t of navTools) {
    let g = groups.find((x) => x.category === t.category)
    if (!g) {
      g = { category: t.category, tools: [] }
      groups.push(g)
    }
    g.tools.push(t)
  }

  return (
    <div className="grid h-svh grid-rows-[auto_1fr] overflow-hidden bg-background text-foreground">
      {/* ─── Top bar ─── */}
      <header className="relative flex items-center gap-3 border-b border-border/40 bg-gradient-to-r from-background via-background to-card/80 px-4 py-2.5 shadow-[0_1px_3px_-1px_rgba(0,0,0,0.06)]">
        {/* Subtle top-edge highlight */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/10 to-transparent" />

        <Link
          to={hubHref as any}
          className="group inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-all duration-200 hover:bg-accent hover:text-foreground hover:shadow-sm"
        >
          <ArrowLeftIcon className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
          <span className="hidden font-medium sm:inline">{brandLabel}</span>
        </Link>

        <div className="h-5 w-px bg-border/50" />

        <div className="flex min-w-0 items-center gap-3">
          <div className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary/80 to-primary/40 shadow-sm ring-1 ring-primary/20 sm:flex">
            {brandIcon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="truncate font-semibold text-sm tracking-tight">{title}</h1>
              {statusBadge}
            </div>
            {blurb && (
              <p className="truncate text-xs text-muted-foreground/80">{blurb}</p>
            )}
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2">{actions}</div>
      </header>

      <div className="grid min-h-0 grid-cols-1 lg:grid-cols-[240px_1fr_360px]">
        {/* ─── Left tool rail ─── */}
        <aside className="hidden min-h-0 flex-col border-r border-border/40 bg-gradient-to-b from-card/50 to-background lg:flex">
          {/* Brand header */}
          <div className="flex items-center gap-3 border-b border-border/40 px-4 py-3.5">
            <div className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary/80 to-primary/40 shadow-sm ring-1 ring-primary/20">
              {brandIcon}
            </div>
            <span className="truncate font-semibold text-sm tracking-tight">{brandLabel}</span>
          </div>

          {/* Scrollable nav */}
          <nav className="relative min-h-0 flex-1 overflow-y-auto px-3 py-4">
            {/* Top fade */}
            <div className="pointer-events-none sticky top-0 -mt-4 h-4 bg-gradient-to-b from-card/50 to-transparent" />

            {groups.map((g) => (
              <div key={g.category} className="mb-5">
                <div className="mb-2 flex items-center gap-2 px-2">
                  <div className="h-px flex-1 bg-gradient-to-r from-border/60 to-transparent" />
                  <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/60">
                    {g.category}
                  </span>
                  <div className="h-px flex-1 bg-gradient-to-l from-border/60 to-transparent" />
                </div>
                <ul className="flex flex-col gap-0.5">
                  {g.tools.map((t) => {
                    const active = t.slug === activeSlug
                    return (
                      <li key={t.slug}>
                        <Link
                          to={`${hubBasePath}/$slug` as any}
                          params={{ slug: t.slug } as any}
                          className={cn(
                            "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-all duration-200",
                            active
                              ? "bg-primary/[0.08] font-medium text-foreground shadow-sm ring-1 ring-primary/15"
                              : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
                          )}
                        >
                          {/* Active indicator bar */}
                          {active && (
                            <div className="absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary/70" />
                          )}
                          <LucideIcon
                            name={t.icon}
                            className={cn(
                              "size-4 shrink-0 transition-all duration-200",
                              active ? "text-primary/80" : "opacity-60 group-hover:opacity-90",
                            )}
                          />
                          <span className="truncate">{t.title}</span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}

            {/* Bottom fade */}
            <div className="pointer-events-none sticky bottom-0 -mb-4 h-4 bg-gradient-to-t from-background to-transparent" />
          </nav>
        </aside>

        {/* ─── Center working area ─── */}
        <main
          className={cn(
            "min-h-0",
            centerVariant === "flush" ? "overflow-hidden" : "overflow-y-auto",
          )}
          style={
            centerVariant === "flush"
              ? undefined
              : {
                  backgroundImage:
                    "radial-gradient(circle, color-mix(in oklch, var(--color-foreground) 5%, transparent) 1px, transparent 1px)",
                  backgroundSize: "24px 24px",
                }
          }
        >
          {children}
        </main>

        {/* ─── Right settings panel ─── */}
        <aside className="flex min-h-0 flex-col border-border/40 bg-gradient-to-b from-card/30 to-background lg:border-l">
          <div className="flex items-center gap-2 border-y border-border/40 px-5 py-3 lg:border-t-0">
            <SparklesIcon className="size-3.5 text-primary/50" />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70">
              {settingsTitle}
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{settings}</div>
        </aside>
      </div>
    </div>
  )
}

// ─── Premium upload dropzone ───
export function EditorDropzone({
  accept,
  multiple,
  onPick,
  hint,
  label,
}: {
  accept?: string
  multiple?: boolean
  onPick: (files: File[]) => void
  hint?: string
  label?: string
}) {
  return (
    <label
      className="group flex min-h-[60vh] cursor-pointer flex-col items-center justify-center gap-4 p-8 text-center"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const dropped = Array.from(e.dataTransfer.files ?? [])
        if (dropped.length) onPick(multiple ? dropped : dropped.slice(0, 1))
      }}
    >
      <div className="relative flex flex-col items-center gap-5 rounded-2xl border-2 border-dashed border-border/70 px-16 py-16">
        {/* Icon */}
        <div className="relative">
          <div className="flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-primary/5 text-primary shadow-sm ring-1 ring-primary/10">
            <UploadCloudIcon className="size-7" />
          </div>
        </div>

        <div className="relative z-10 flex flex-col items-center gap-2">
          <p className="text-base font-semibold tracking-tight">
            {label ?? (multiple ? "Drop your files here" : "Drop a file here")}
          </p>
          <p className="text-sm text-muted-foreground/70">
            or click to browse
          </p>
          {/* File type pills */}
          {hint && (
            <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
              {hint.split(/[·,]/).map((type, i) => (
                <span
                  key={i}
                  className="inline-flex rounded-md bg-foreground/[0.04] px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground/70 ring-1 ring-border/40"
                >
                  {type.trim()}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <input
        type="file"
        data-testid="tool-file-input"
        accept={accept || undefined}
        multiple={multiple}
        // Keep focusable for automation; visually hide without display:none so
        // Playwright / assistive tech can still target it reliably.
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? [])
          if (picked.length) onPick(picked)
          e.currentTarget.value = ""
        }}
      />
    </label>
  )
}

// ─── Settings panel section ───
export function PanelSection({
  label,
  children,
  className,
  collapsible,
}: {
  label?: string
  children: ReactNode
  className?: string
  collapsible?: boolean
}) {
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {label && (
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
            {label}
          </span>
          <div className="h-px flex-1 bg-gradient-to-r from-border/50 to-transparent" />
        </div>
      )}
      {children}
    </div>
  )
}
