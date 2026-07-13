"use client"

import type React from "react"
import { cn } from "../lib/utils"

// A small, dependency-free Markdown renderer covering the subset models emit:
// headings, bold/italic, inline code, fenced code blocks, links, blockquotes,
// and ordered/unordered lists. Good enough for chat/summaries without pulling
// in a full markdown stack (and the SSR/bundle weight that comes with it).

export function Markdown({ content, className }: { content: string; className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 text-sm leading-relaxed [overflow-wrap:anywhere]",
        className,
      )}
    >
      {renderBlocks(content)}
    </div>
  )
}

function renderBlocks(src: string): React.ReactNode[] {
  const lines = src.replace(/\r\n/g, "\n").split("\n")
  const out: React.ReactNode[] = []
  let i = 0
  let key = 0

  while (i < lines.length) {
    const line = lines[i]

    // Fenced code block
    if (/^\s*```/.test(line)) {
      const buf: string[] = []
      i++
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        buf.push(lines[i])
        i++
      }
      i++ // closing fence
      out.push(
        <pre
          key={key++}
          className="overflow-x-auto rounded-lg border border-border bg-foreground/[0.04] p-3 font-mono text-xs"
        >
          <code>{buf.join("\n")}</code>
        </pre>,
      )
      continue
    }

    // Heading
    const h = line.match(/^(#{1,6})\s+(.*)$/)
    if (h) {
      const level = h[1].length
      const sizes = ["text-lg", "text-base", "text-[15px]", "text-sm", "text-sm", "text-sm"]
      out.push(
        <p key={key++} className={cn("font-semibold text-foreground", sizes[level - 1])}>
          {renderInline(h[2])}
        </p>,
      )
      i++
      continue
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ""))
        i++
      }
      out.push(
        <blockquote
          key={key++}
          className="border-l-2 border-border pl-3 text-muted-foreground italic"
        >
          {renderInline(buf.join(" "))}
        </blockquote>,
      )
      continue
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""))
        i++
      }
      out.push(
        <ul key={key++} className="ml-1 flex flex-col gap-1">
          {items.map((it, idx) => (
            <li key={idx} className="flex gap-2">
              <span className="mt-1.5 size-1 shrink-0 rounded-full bg-foreground/50" />
              <span className="min-w-0 flex-1">{renderInline(it)}</span>
            </li>
          ))}
        </ul>,
      )
      continue
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""))
        i++
      }
      out.push(
        <ol key={key++} className="ml-1 flex flex-col gap-1">
          {items.map((it, idx) => (
            <li key={idx} className="flex gap-2">
              <span className="font-mono text-xs text-muted-foreground tabular-nums">{idx + 1}.</span>
              <span className="min-w-0 flex-1">{renderInline(it)}</span>
            </li>
          ))}
        </ol>,
      )
      continue
    }

    // Blank line
    if (!line.trim()) {
      i++
      continue
    }

    // Paragraph (gather consecutive non-empty, non-special lines)
    const buf: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*```/.test(lines[i]) &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i])
    ) {
      buf.push(lines[i])
      i++
    }
    out.push(
      <p key={key++} className="text-pretty">
        {renderInline(buf.join(" "))}
      </p>,
    )
  }

  return out
}

// Inline parsing: code spans, links, bold, italic.
function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  let key = 0
  // Split on inline code first to avoid formatting inside it.
  const segments = text.split(/(`[^`]+`)/g)
  for (const seg of segments) {
    if (/^`[^`]+`$/.test(seg)) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-foreground/[0.08] px-1 py-0.5 font-mono text-[0.85em]"
        >
          {seg.slice(1, -1)}
        </code>,
      )
    } else {
      nodes.push(...renderEmphasis(seg, () => key++))
    }
  }
  return nodes
}

function renderEmphasis(text: string, nextKey: () => number): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  // Tokenize links [text](url), **bold**, *italic* / _italic_.
  const pattern = /(\[[^\]]+\]\([^)]+\))|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(_[^_]+_)/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = pattern.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index))
    const tok = m[0]
    if (tok.startsWith("[")) {
      const lm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/)!
      nodes.push(
        <a
          key={nextKey()}
          href={lm[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-foreground underline underline-offset-2"
        >
          {lm[1]}
        </a>,
      )
    } else if (tok.startsWith("**")) {
      nodes.push(
        <strong key={nextKey()} className="font-semibold text-foreground">
          {tok.slice(2, -2)}
        </strong>,
      )
    } else {
      nodes.push(
        <em key={nextKey()} className="italic">
          {tok.slice(1, -1)}
        </em>,
      )
    }
    last = m.index + tok.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}
