"use client"

import { Link } from "@tanstack/react-router"
import {
  ArrowLeftIcon,
  CheckCircle2Icon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  GaugeIcon,
  GlobeIcon,
  LoaderIcon,
  LogOutIcon,
  PlusIcon,
  RadioIcon,
  RefreshCwIcon,
  ShareIcon,
  ShieldCheckIcon,
  UploadCloudIcon,
  UsersIcon,
  WifiIcon,
  WifiOffIcon,
  XIcon,
} from "lucide-react"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import {
  type ConnectionKind,
  formatBytes,
  formatEta,
  formatSpeed,
  type Member,
  type RoomFile,
  type RoomState,
  TransferClient,
  type Transfer,
} from "@/lib/transfer-engine"

export function TransferHub() {
  const clientRef = useRef<TransferClient | null>(null)
  if (!clientRef.current) clientRef.current = new TransferClient()
  const client = clientRef.current

  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState)

  useEffect(() => {
    const onUnload = () => client.leave()
    window.addEventListener("beforeunload", onUnload)
    return () => {
      window.removeEventListener("beforeunload", onUnload)
      client.leave()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const inRoom = state.status === "connected" || state.status === "reconnecting"

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border/60 px-6 py-4 sm:px-10">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
            aria-label="Back home"
          >
            <ArrowLeftIcon className="size-4" />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500/70 to-indigo-500/20 ring-1 ring-border/60">
              <ShareIcon className="size-4" />
            </div>
            <div>
              <div className="font-semibold tracking-tight">Modi Tools</div>
              <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-[0.2em]">
                Transfer · direct device-to-device
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {inRoom ? <RoomConnectivity status={state.status} /> : null}
          {inRoom ? (
            <button
              type="button"
              onClick={() => client.leave()}
              className="inline-flex items-center gap-1.5 rounded-md border border-border/60 px-3 py-1.5 text-muted-foreground text-sm transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
            >
              <LogOutIcon className="size-3.5" />
              Leave
            </button>
          ) : null}
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8 sm:px-10">
        {inRoom ? <RoomView client={client} state={state} /> : <Lobby client={client} state={state} />}
      </main>
    </div>
  )
}

function RoomConnectivity({ status }: { status: RoomState["status"] }) {
  if (status === "reconnecting") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-warning/10 px-2.5 py-1 text-warning-foreground text-xs">
        <LoaderIcon className="size-3 animate-spin" />
        Reconnecting…
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-success-foreground text-xs">
      <span className="size-1.5 rounded-full bg-success" />
      Live
    </span>
  )
}

// --------------------------------------------------------------- lobby

function Lobby({ client, state }: { client: TransferClient; state: RoomState }) {
  const [mode, setMode] = useState<"create" | "join">("create")
  const [name, setName] = useState("")
  const [code, setCode] = useState("")
  const connecting = state.status === "connecting"

  useEffect(() => {
    const saved = localStorage.getItem("modi_tools_transfer_name")
    if (saved) setName(saved)
  }, [])

  const submit = () => {
    if (!name.trim()) return
    localStorage.setItem("modi_tools_transfer_name", name.trim())
    if (mode === "create") client.createRoom(name.trim())
    else client.joinRoom(code.trim().toUpperCase(), name.trim())
  }

  return (
    <div className="mx-auto max-w-md">
      <div className="text-center">
        <h1 className="font-semibold text-2xl tracking-tight">Share files, peer to peer</h1>
        <p className="mt-2 text-muted-foreground text-sm">
          Files go straight from one device to another. Same Wi-Fi means full LAN speed.
        </p>
      </div>

      <div className="mt-7 grid grid-cols-2 gap-1 rounded-lg border border-border/60 bg-foreground/[0.02] p-1">
        {(["create", "join"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`rounded-md px-3 py-2 font-medium text-sm transition-colors ${
              mode === m ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {m === "create" ? "Create room" : "Join room"}
          </button>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-sm">Your name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="e.g. Alex"
            maxLength={40}
            className="rounded-md border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus:border-foreground/40"
          />
        </label>

        {mode === "join" ? (
          <label className="flex flex-col gap-1.5">
            <span className="font-medium text-sm">Room code</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              placeholder="6-character code"
              maxLength={6}
              className="rounded-md border border-border/60 bg-background px-3 py-2 font-mono text-lg uppercase tracking-[0.3em] outline-none transition-colors focus:border-foreground/40"
            />
          </label>
        ) : null}

        <button
          type="button"
          onClick={submit}
          disabled={connecting || !name.trim() || (mode === "join" && code.trim().length < 6)}
          className="mt-1 inline-flex items-center justify-center gap-2 rounded-md bg-foreground px-4 py-2.5 font-medium text-background text-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {connecting ? (
            <LoaderIcon className="size-4 animate-spin" />
          ) : mode === "create" ? (
            <PlusIcon className="size-4" />
          ) : (
            <RadioIcon className="size-4" />
          )}
          {connecting ? "Connecting…" : mode === "create" ? "Create room" : "Join room"}
        </button>

        {state.error ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive-foreground text-sm">
            {state.error}
          </p>
        ) : null}
      </div>

      <div className="mt-8 grid grid-cols-3 gap-3 text-center">
        <Feature Icon={ShieldCheckIcon} label="Encrypted" hint="DTLS end-to-end" />
        <Feature Icon={WifiIcon} label="LAN turbo" hint="Stays on Wi-Fi" />
        <Feature Icon={RefreshCwIcon} label="Resumable" hint="Survives drops" />
      </div>
    </div>
  )
}

function Feature({ Icon, label, hint }: { Icon: typeof WifiIcon; label: string; hint: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-lg border border-border/60 bg-foreground/[0.01] p-3">
      <Icon className="size-4 text-muted-foreground" />
      <span className="font-medium text-xs">{label}</span>
      <span className="text-[10px] text-muted-foreground">{hint}</span>
    </div>
  )
}

// --------------------------------------------------------------- room

function RoomView({ client, state }: { client: TransferClient; state: RoomState }) {
  const [copied, setCopied] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [dragging, setDragging] = useState(false)

  const copyCode = () => {
    if (!state.code) return
    navigator.clipboard.writeText(state.code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  const onPick = (files: FileList | null) => {
    if (files?.length) client.shareFiles(Array.from(files))
  }

  const myFiles = state.files.filter((f) => f.ownerId === state.selfId)
  const otherFiles = state.files.filter((f) => f.ownerId !== state.selfId)
  const active = state.transfers.filter((t) => !["completed", "failed", "canceled"].includes(t.status))
  const finished = state.transfers.filter((t) => ["completed", "failed", "canceled"].includes(t.status))

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_280px]">
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-foreground/[0.02] p-4">
          <div>
            <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-[0.2em]">Room code</div>
            <div className="mt-0.5 font-mono font-semibold text-3xl tracking-[0.25em]">{state.code}</div>
            <div className="mt-1 text-muted-foreground text-xs">Share this code so others can join.</div>
          </div>
          <button
            type="button"
            onClick={copyCode}
            className="inline-flex items-center gap-1.5 rounded-md border border-border/60 px-3 py-2 text-sm transition-colors hover:bg-foreground/[0.04]"
          >
            {copied ? <CheckCircle2Icon className="size-4 text-success" /> : <CopyIcon className="size-4" />}
            {copied ? "Copied" : "Copy code"}
          </button>
        </div>

        <div>
          <SectionTitle Icon={UploadCloudIcon}>Share files</SectionTitle>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              onPick(e.dataTransfer.files)
            }}
            className={`mt-2 flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-8 text-center transition-colors ${
              dragging ? "border-foreground/50 bg-foreground/[0.04]" : "border-border/70 hover:bg-foreground/[0.02]"
            }`}
          >
            <UploadCloudIcon className="size-6 text-muted-foreground" />
            <span className="font-medium text-sm">Drop files here or click to choose</span>
            <span className="text-muted-foreground text-xs">
              Files stay on your device until someone downloads them
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              onPick(e.target.files)
              e.target.value = ""
            }}
          />

          {myFiles.length ? (
            <ul className="mt-3 flex flex-col gap-1.5">
              {myFiles.map((f) => (
                <li
                  key={f.id}
                  className="flex items-center gap-3 rounded-lg border border-border/60 bg-foreground/[0.01] px-3 py-2"
                >
                  <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-sm">{f.name}</span>
                  <span className="shrink-0 font-mono text-muted-foreground text-xs">{formatBytes(f.size)}</span>
                  <button
                    type="button"
                    onClick={() => client.unshareFile(f.id)}
                    className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                    aria-label="Stop sharing"
                  >
                    <XIcon className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div>
          <SectionTitle Icon={DownloadIcon}>Available in room</SectionTitle>
          {otherFiles.length ? (
            <ul className="mt-2 flex flex-col gap-1.5">
              {otherFiles.map((f) => (
                <AvailableFile
                  key={f.id}
                  file={f}
                  owner={state.members.find((m) => m.id === f.ownerId)}
                  onDownload={() => client.download(f.id)}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-2 rounded-lg border border-border/60 border-dashed px-4 py-6 text-center text-muted-foreground text-sm">
              No shared files yet. When someone shares, files show up here instantly.
            </p>
          )}
        </div>

        {state.transfers.length ? (
          <div>
            <div className="flex items-center justify-between">
              <SectionTitle Icon={GaugeIcon}>Transfers</SectionTitle>
              {finished.length ? (
                <button
                  type="button"
                  onClick={() => client.clearFinished()}
                  className="text-muted-foreground text-xs transition-colors hover:text-foreground"
                >
                  Clear finished
                </button>
              ) : null}
            </div>
            <ul className="mt-2 flex flex-col gap-2">
              {[...active, ...finished].map((t) => (
                <TransferRow
                  key={t.id}
                  t={t}
                  onCancel={() => client.cancelTransfer(t.id)}
                  onRetry={() => client.retryTransfer(t.id)}
                />
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <aside className="lg:sticky lg:top-6 lg:self-start">
        <SectionTitle Icon={UsersIcon}>In this room · {state.members.length}</SectionTitle>
        <ul className="mt-2 flex flex-col gap-1.5">
          {state.members.map((m) => (
            <MemberRow key={m.id} m={m} isSelf={m.id === state.selfId} />
          ))}
        </ul>
        <p className="mt-3 px-1 text-[11px] text-muted-foreground leading-relaxed">
          Everyone here is synced live. A green dot means online; amber means temporarily away.
        </p>
      </aside>
    </div>
  )
}

function MemberRow({ m, isSelf }: { m: Member; isSelf: boolean }) {
  return (
    <li className="flex items-center gap-2.5 rounded-lg border border-border/60 bg-foreground/[0.01] px-3 py-2">
      <span className="relative flex size-7 items-center justify-center rounded-full bg-foreground font-medium text-[11px] text-background">
        {m.name.slice(0, 1).toUpperCase()}
        <span
          className={`-bottom-0.5 -right-0.5 absolute size-2.5 rounded-full ring-2 ring-background ${
            m.status === "online" ? "bg-success" : "bg-warning"
          }`}
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">
          {m.name}
          {isSelf ? <span className="text-muted-foreground"> (you)</span> : null}
        </div>
        <div className="truncate text-[11px] text-muted-foreground">
          {m.status === "online" ? "Online" : "Away"}
          {m.sharing > 0 ? ` · sharing ${m.sharing}` : ""}
        </div>
      </div>
      {m.isHost ? (
        <span className="shrink-0 rounded-full bg-foreground/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide">
          Host
        </span>
      ) : null}
    </li>
  )
}

function AvailableFile({
  file,
  owner,
  onDownload,
}: {
  file: RoomFile
  owner?: Member
  onDownload: () => void
}) {
  const online = owner?.status === "online"
  return (
    <li className="flex items-center gap-3 rounded-lg border border-border/60 bg-foreground/[0.01] px-3 py-2">
      <FileIcon className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{file.name}</div>
        <div className="flex items-center gap-1.5 truncate text-muted-foreground text-xs">
          <span
            className={`size-1.5 shrink-0 rounded-full ${online ? "bg-success" : "bg-warning"}`}
            aria-hidden
          />
          {formatBytes(file.size)} · from {owner?.name || "Peer"}
        </div>
      </div>
      <button
        type="button"
        onClick={onDownload}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 font-medium text-background text-xs transition-opacity hover:opacity-90"
      >
        <DownloadIcon className="size-3.5" />
        Download
      </button>
    </li>
  )
}

function TransferRow({ t, onCancel, onRetry }: { t: Transfer; onCancel: () => void; onRetry: () => void }) {
  const pct = t.size ? Math.min(100, (t.transferred / t.size) * 100) : 0
  const active = ["queued", "connecting", "transferring", "stalled", "verifying"].includes(t.status)
  const barColor =
    t.status === "failed"
      ? "bg-destructive"
      : t.status === "canceled"
        ? "bg-muted-foreground"
        : t.status === "completed"
          ? "bg-success"
          : t.status === "stalled"
            ? "bg-warning"
            : "bg-foreground"

  return (
    <li className="rounded-lg border border-border/60 bg-foreground/[0.01] px-3 py-2.5">
      <div className="flex items-center gap-2">
        {t.direction === "send" ? (
          <UploadCloudIcon className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <DownloadIcon className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1 truncate text-sm">{t.fileName}</span>
        <ConnectionBadge kind={t.connection} status={t.status} />
        {t.status === "failed" && t.direction === "receive" ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex shrink-0 items-center gap-1 rounded p-1 text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
            aria-label="Retry"
          >
            <RefreshCwIcon className="size-3.5" />
          </button>
        ) : null}
        {active ? (
          <button
            type="button"
            onClick={onCancel}
            className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
            aria-label="Cancel"
          >
            <XIcon className="size-3.5" />
          </button>
        ) : null}
      </div>

      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/[0.08]">
        <div
          className={`h-full rounded-full transition-all duration-200 ${barColor} ${
            t.status === "stalled" || t.status === "connecting" ? "animate-pulse" : ""
          }`}
          style={{ width: `${t.status === "completed" ? 100 : pct}%` }}
        />
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-2 text-muted-foreground text-xs">
        <span className="truncate">
          {t.direction === "send" ? "Sending to" : "From"} {t.peerName}
          {t.attempt > 1 && active ? ` · attempt ${t.attempt}` : ""}
        </span>
        <span className="shrink-0 font-mono">{statusText(t)}</span>
      </div>
    </li>
  )
}

function statusText(t: Transfer): string {
  switch (t.status) {
    case "queued":
      return "Queued…"
    case "connecting":
      return "Connecting…"
    case "stalled":
      return "Reconnecting…"
    case "verifying":
      return "Verifying…"
    case "completed":
      return `Done · ${formatBytes(t.size)}`
    case "canceled":
      return "Canceled"
    case "failed":
      return t.error || "Failed"
    default: {
      const eta = formatEta(t.eta)
      return `${formatBytes(t.transferred)} / ${formatBytes(t.size)} · ${formatSpeed(t.speed)}${eta ? ` · ${eta} left` : ""}`
    }
  }
}

function ConnectionBadge({ kind, status }: { kind: ConnectionKind; status: Transfer["status"] }) {
  if (status === "connecting" || status === "queued") return null
  if (status === "stalled")
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/10 px-1.5 py-0.5 font-mono text-[9px] text-warning-foreground uppercase tracking-wide">
        <WifiOffIcon className="size-3" />
        Lost
      </span>
    )
  const map: Record<ConnectionKind, { label: string; Icon: typeof WifiIcon; cls: string }> = {
    lan: { label: "LAN", Icon: WifiIcon, cls: "text-success bg-success/10" },
    p2p: { label: "P2P", Icon: GlobeIcon, cls: "text-info bg-info/10" },
    relay: { label: "Relay", Icon: GlobeIcon, cls: "text-warning bg-warning/10" },
    unknown: { label: "Direct", Icon: RadioIcon, cls: "text-muted-foreground bg-foreground/[0.06]" },
  }
  const { label, Icon, cls } = map[kind]
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide ${cls}`}
    >
      <Icon className="size-3" />
      {label}
    </span>
  )
}

function SectionTitle({ Icon, children }: { Icon: typeof WifiIcon; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 font-medium text-sm">
      <Icon className="size-4 text-muted-foreground" />
      {children}
    </h2>
  )
}
