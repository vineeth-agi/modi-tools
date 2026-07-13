"use client"

import { Link } from "@tanstack/react-router"
import {
  ArrowRightIcon,
  DownloadIcon,
  FileTextIcon,
  FilmIcon,
  ImageIcon,
  LockIcon,
  QrCodeIcon,
  ShareIcon,
  ZapIcon,
} from "lucide-react"

type Hub = {
  to: string
  name: string
  tagline: string
  blurb: string
  Icon: typeof FileTextIcon
  accent: string
  points: string[]
}

const HUBS: Hub[] = [
  {
    to: "/pdf",
    name: "PDF Tools",
    tagline: "29 tools",
    blurb: "Merge, split, convert, compress, edit, secure and analyze PDFs.",
    Icon: FileTextIcon,
    accent: "from-rose-500/70 to-rose-500/20",
    points: ["Merge & split", "Convert to/from PDF", "Protect & sign"],
  },
  {
    to: "/image",
    name: "Image Tools",
    tagline: "10 tools",
    blurb: "Compress, convert, resize, crop and remove backgrounds in your browser.",
    Icon: ImageIcon,
    accent: "from-violet-500/70 to-violet-500/20",
    points: ["Compress & convert", "Resize & crop", "AI background removal"],
  },
  {
    to: "/media",
    name: "Media Downloader",
    tagline: "1800+ sites",
    blurb: "Download videos, reels, and images from social platforms in original quality.",
    Icon: DownloadIcon,
    accent: "from-sky-500/70 to-sky-500/20",
    points: ["YouTube & TikTok", "Instagram & X", "Pick quality or audio"],
  },
  {
    to: "/qr",
    name: "QR Studio",
    tagline: "6 types",
    blurb: "Generate QR codes for links, Wi-Fi, contacts and more — with colors and a logo.",
    Icon: QrCodeIcon,
    accent: "from-amber-500/70 to-amber-500/20",
    points: ["URL, Wi-Fi, vCard", "Colors & center logo", "PNG / SVG / batch"],
  },
  {
    to: "/convert",
    name: "Media Converter",
    tagline: "ffmpeg",
    blurb: "Convert, compress, trim and extract audio from video — all locally, no upload.",
    Icon: FilmIcon,
    accent: "from-teal-500/70 to-teal-500/20",
    points: ["MP4 · WebM · MP3 · WAV", "Compress & trim", "Video to GIF"],
  },
  {
    to: "/transfer",
    name: "P2P Transfer",
    tagline: "WebRTC",
    blurb: "Send files device-to-device in a shared room. Same Wi-Fi hits full LAN speed.",
    Icon: ShareIcon,
    accent: "from-indigo-500/70 to-indigo-500/20",
    points: ["Room code + names", "Direct, encrypted P2P", "Live speed & progress"],
  },
]

export function HomeLanding() {
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between px-6 py-5 sm:px-10">
        <div className="flex items-center gap-2.5">
          <div className="size-8 rounded-lg bg-gradient-to-br from-primary/70 to-primary/30 ring-1 ring-border/60" />
          <span className="font-semibold text-lg tracking-tight">Modi Tools</span>
        </div>
        <nav className="flex items-center gap-1">
          {HUBS.map((h) => (
            <Link
              key={h.to}
              to={h.to}
              className="rounded-md px-3 py-1.5 text-muted-foreground text-sm transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
            >
              {h.name}
            </Link>
          ))}
        </nav>
      </header>

      <main className="flex flex-1 flex-col items-center px-6 py-12 sm:px-10">
        <div className="mx-auto w-full max-w-5xl">
          <section className="flex flex-col items-center text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-foreground/[0.02] px-3 py-1 font-mono text-[10px] text-muted-foreground uppercase tracking-[0.2em]">
              <LockIcon className="size-3" />
              Runs in your browser
            </span>
            <h1 className="mt-5 max-w-2xl font-semibold text-4xl tracking-tight sm:text-5xl">
              Every file tool you need, in one place
            </h1>
            <p className="mt-4 max-w-xl text-muted-foreground text-base">
              Work with PDFs, images and social media — fast, free, and private. Your files are processed locally and
              never uploaded.
            </p>
          </section>

          <section className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {HUBS.map((h) => (
              <HubCard key={h.to} hub={h} />
            ))}
          </section>

          <section className="mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-muted-foreground text-sm">
            <span className="inline-flex items-center gap-2">
              <LockIcon className="size-4 opacity-70" />
              No uploads — files stay on device
            </span>
            <span className="inline-flex items-center gap-2">
              <ZapIcon className="size-4 opacity-70" />
              No signup, no watermarks
            </span>
          </section>
        </div>
      </main>

      <footer className="border-t border-border/60 px-6 py-5 text-center text-muted-foreground text-xs sm:px-10">
        Modi Tools — runs client-side. Nothing you open here leaves your browser.
      </footer>
    </div>
  )
}

function HubCard({ hub }: { hub: Hub }) {
  const { Icon } = hub
  return (
    <Link
      to={hub.to}
      className="group flex flex-col rounded-xl border border-border/60 bg-foreground/[0.01] p-5 transition-all hover:border-foreground/30 hover:bg-foreground/[0.03] hover:shadow-sm"
    >
      <div className="flex items-center justify-between">
        <div
          className={`flex size-11 items-center justify-center rounded-lg bg-gradient-to-br ${hub.accent} ring-1 ring-border/60`}
        >
          <Icon className="size-5 text-foreground" />
        </div>
        <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-[0.2em]">{hub.tagline}</span>
      </div>

      <h2 className="mt-4 flex items-center gap-1.5 font-medium text-lg">
        {hub.name}
        <ArrowRightIcon className="size-4 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-70" />
      </h2>
      <p className="mt-1 text-muted-foreground text-sm">{hub.blurb}</p>

      <ul className="mt-4 flex flex-col gap-1.5">
        {hub.points.map((p) => (
          <li key={p} className="flex items-center gap-2 text-muted-foreground text-xs">
            <span className="size-1 rounded-full bg-foreground/40" />
            {p}
          </li>
        ))}
      </ul>
    </Link>
  )
}
