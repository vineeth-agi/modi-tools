// ============================================================================
// P2P file transfer engine — robust, resumable, self-healing.
//
// Bytes travel browser -> browser over an encrypted WebRTC DataChannel. The
// server is used only for presence + WebRTC signalling. This engine is built
// to survive the things that normally break P2P transfers:
//
//   • Backpressure / memory:   high/low watermark flow control so we never
//                              overflow the SCTP buffer (which would silently
//                              grow memory until the tab dies) and never starve
//                              throughput.
//   • Connection blips:        an ICE watchdog calls restartIce() to find a new
//                              network path while the channel keeps flowing.
//   • Hard drops / peer sleep: the transfer is RESUMABLE — the receiver tracks
//                              the byte offset and, on reconnect, asks the
//                              sender to continue from exactly where it left
//                              off (fresh PeerConnection, same logical transfer).
//   • Lost signalling:         every signalling message is sequenced + ACKed by
//                              the server; unacked messages are redelivered, and
//                              the client de-duplicates by message id.
//   • Corruption:              a CRC32 is streamed and verified end to end.
//   • Huge files:              streamed straight to disk (File System Access
//                              API) when available, so memory stays flat.
// ============================================================================

export type MemberStatus = "online" | "away"
export type Member = {
  id: string
  name: string
  isHost: boolean
  status: MemberStatus
  sharing: number
}
export type RoomFile = { id: string; ownerId: string; name: string; size: number; type: string }
export type ConnectionKind = "lan" | "p2p" | "relay" | "unknown"
export type RoomStatus = "idle" | "connecting" | "connected" | "reconnecting" | "error"

export type TransferStatus =
  | "queued"
  | "connecting"
  | "transferring"
  | "stalled" // connection dropped, auto-recovering
  | "verifying"
  | "completed"
  | "failed"
  | "canceled"

export type Transfer = {
  id: string
  fileId: string
  fileName: string
  size: number
  direction: "send" | "receive"
  peerId: string
  peerName: string
  transferred: number
  speed: number // smoothed bytes/sec
  eta: number // seconds remaining, or 0
  status: TransferStatus
  connection: ConnectionKind
  attempt: number
  resumable: boolean
  error?: string
}

export type RoomState = {
  status: RoomStatus
  code: string | null
  selfId: string | null
  selfName: string
  isHost: boolean
  members: Member[]
  files: RoomFile[]
  transfers: Transfer[]
  error?: string
}

type Listener = () => void

// ---- tuning ----------------------------------------------------------------
const DEFAULT_CHUNK = 256 * 1024 // 256 KB
// IMPORTANT: Chrome stops firing the `bufferedamountlow` event if the send
// buffer is allowed to grow large (~16 MB), which permanently deadlocks the
// sender near the end of a file. (libp2p hit the exact same wall and lowered
// their cap.) So we keep the buffer small AND back it with a polling fallback
// in waitDrain() so the send loop can never hang regardless of browser quirks.
const HIGH_WATER = 4 * 1024 * 1024 // pause sending above 4 MB buffered
const LOW_WATER = 1 * 1024 * 1024 // resume once drained below 1 MB
const ICE_DISCONNECT_GRACE = 6_000 // tolerate brief ICE "disconnected" blips
const STALL_TIMEOUT = 12_000 // no data progress for this long -> auto-reconnect
const RECONNECT_BACKOFF = [800, 1500, 3000, 6000, 10000, 15000]
const PEER_OFFLINE_GIVEUP = 120_000 // stop auto-resuming if peer stays gone this long
const SENDER_LINGER = 30_000 // keep the sender alive after "done" for ack/resume

// ---- CRC32 (streaming integrity check) -------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf: Uint8Array, seed = 0xffffffff): number {
  let c = seed
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return c >>> 0
}

function uid(): string {
  return (crypto as any).randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)
}

// ---- formatting helpers shared with the UI ---------------------------------
export function formatBytes(n: number): string {
  if (!n || n < 0) return "0 B"
  const units = ["B", "KB", "MB", "GB", "TB"]
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`
}
export function formatSpeed(bytesPerSec: number): string {
  if (!bytesPerSec || bytesPerSec < 1) return "—"
  return `${formatBytes(bytesPerSec)}/s`
}
export function formatEta(seconds: number): string {
  if (!seconds || !isFinite(seconds) || seconds <= 0) return ""
  if (seconds < 60) return `${Math.ceil(seconds)}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.ceil(seconds % 60)}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

type SignalMsg = { id: string; from: string; type: string; data: any }

// ============================================================================
// TransferClient — owns the room connection, presence sync, and all sessions.
// ============================================================================
export class TransferClient {
  private state: RoomState
  private listeners = new Set<Listener>()
  private iceServers: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }]

  private running = false
  private version = 0
  private ackSeq = 0
  private seenMsgIds = new Set<string>() // de-dupe redelivered signalling msgs
  private syncAbort: AbortController | null = null
  private outbox: { id: string; to: string; type: string; data: unknown }[] = []
  private flushing = false
  private flushQueued = false

  private localFiles = new Map<string, File>() // fileId -> File we are sharing
  private sessions = new Map<string, TransferSession>() // transferId -> session

  constructor() {
    this.state = {
      status: "idle",
      code: null,
      selfId: null,
      selfName: "",
      isHost: false,
      members: [],
      files: [],
      transfers: [],
    }
  }

  // ---- subscription (React useSyncExternalStore) ----
  subscribe = (fn: Listener) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  getState = (): RoomState => this.state
  private commit() {
    this.state = { ...this.state }
    for (const fn of this.listeners) fn()
  }
  private patch(p: Partial<RoomState>) {
    this.state = { ...this.state, ...p }
    for (const fn of this.listeners) fn()
  }

  // ---- transfer table helpers (used by sessions) ----
  upsertTransfer(t: Transfer) {
    const i = this.state.transfers.findIndex((x) => x.id === t.id)
    const transfers = [...this.state.transfers]
    if (i >= 0) transfers[i] = t
    else transfers.push(t)
    this.patch({ transfers })
  }
  patchTransfer(id: string, p: Partial<Transfer>) {
    const transfers = this.state.transfers.map((t) => (t.id === id ? { ...t, ...p } : t))
    this.patch({ transfers })
  }
  getTransfer(id: string): Transfer | undefined {
    return this.state.transfers.find((t) => t.id === id)
  }

  isPeerOnline(peerId: string): boolean {
    return this.state.members.some((m) => m.id === peerId && m.status === "online")
  }
  isPeerPresent(peerId: string): boolean {
    return this.state.members.some((m) => m.id === peerId)
  }
  peerName(peerId: string): string {
    return this.state.members.find((m) => m.id === peerId)?.name || "Peer"
  }
  get selfId() {
    return this.state.selfId
  }
  get iceConfig(): RTCIceServer[] {
    return this.iceServers
  }
  getLocalFile(fileId: string): File | undefined {
    return this.localFiles.get(fileId)
  }

  // ---- room lifecycle ----
  async createRoom(name: string) {
    return this.enter("create", { name })
  }
  async joinRoom(code: string, name: string) {
    return this.enter("join", { code, name })
  }

  private async enter(kind: "create" | "join", payload: any) {
    this.patch({ status: "connecting", selfName: payload.name, error: undefined })
    try {
      await this.loadIce()
      const res = await fetch(`/api/transfer/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "Could not connect.")
      this.version = data.version || 0
      this.patch({
        status: "connected",
        code: data.code,
        selfId: data.peerId,
        isHost: kind === "create",
      })
      this.running = true
      void this.syncLoop()
    } catch (e: any) {
      this.patch({ status: "error", error: String(e?.message || e) })
    }
  }

  private async loadIce() {
    try {
      const res = await fetch("/api/transfer/ice")
      const data = await res.json()
      if (Array.isArray(data?.iceServers) && data.iceServers.length) this.iceServers = data.iceServers
    } catch {
      /* keep default STUN */
    }
  }

  leave() {
    this.running = false
    this.syncAbort?.abort()
    for (const s of this.sessions.values()) s.dispose("left room")
    this.sessions.clear()
    const { code, selfId } = this.state
    if (code && selfId) {
      try {
        fetch("/api/transfer/leave", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, peerId: selfId }),
          keepalive: true,
        })
      } catch {
        /* ignore */
      }
    }
    this.localFiles.clear()
    this.outbox = []
    this.seenMsgIds.clear()
    this.version = 0
    this.ackSeq = 0
    this.state = {
      status: "idle",
      code: null,
      selfId: null,
      selfName: this.state.selfName,
      isHost: false,
      members: [],
      files: [],
      transfers: [],
    }
    this.commit()
  }

  // ---- file sharing (advertise metadata only) ----
  async shareFiles(files: File[]) {
    for (const f of files) this.localFiles.set(uid(), f)
    await this.publishFiles()
  }
  async unshareFile(fileId: string) {
    this.localFiles.delete(fileId)
    await this.publishFiles()
  }
  private async publishFiles() {
    const { code, selfId } = this.state
    if (!code || !selfId) return
    const files = [...this.localFiles.entries()].map(([id, f]) => ({
      id,
      name: f.name,
      size: f.size,
      type: f.type || "application/octet-stream",
    }))
    try {
      await fetch("/api/transfer/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, peerId: selfId, files }),
      })
    } catch {
      /* the next sync will reconcile */
    }
  }

  // ---- signalling out ----
  // IMPORTANT: sending is on its OWN fast endpoint, completely separate from the
  // long-poll. The long-poll must never be aborted to send, otherwise a burst of
  // ICE candidates (which happens the instant a download starts) would orphan a
  // pile of 18s server holds and exhaust the browser's 6-connections-per-host
  // limit — which is exactly what made the room get stuck "Reconnecting".
  send(to: string, type: string, data: unknown) {
    this.outbox.push({ id: uid(), to, type, data })
    void this.flush()
  }

  private async flush() {
    if (this.flushing) {
      this.flushQueued = true
      return
    }
    if (!this.outbox.length || !this.state.code || !this.state.selfId) return
    this.flushing = true
    try {
      while (this.outbox.length && this.running) {
        const sending = this.outbox.slice()
        try {
          const res = await fetch("/api/transfer/send", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              code: this.state.code,
              peerId: this.state.selfId,
              ackSeq: this.ackSeq,
              outbound: sending,
            }),
          })
          if (res.status === 404 || res.status === 403) {
            this.handleGone()
            break
          }
          if (!res.ok) throw new Error(`send ${res.status}`)
          const data = await res.json()
          this.outbox.splice(0, sending.length) // delivered — drop them
          if (typeof data.version === "number") this.version = data.version
          if (data.members) this.applyRoster(data.members, data.files || [])
          if (data.inbound) this.applyInbound(data.inbound)
        } catch {
          // network blip — keep the messages and let the next flush retry shortly
          await new Promise((r) => setTimeout(r, 600))
          if (!this.running) break
        }
      }
    } finally {
      this.flushing = false
      if (this.flushQueued) {
        this.flushQueued = false
        void this.flush()
      }
    }
  }

  // ---- the resilient long-poll loop (receive only) ----
  private async syncLoop() {
    let failures = 0
    while (this.running && this.state.code && this.state.selfId) {
      const ac = new AbortController()
      this.syncAbort = ac
      try {
        const res = await fetch("/api/transfer/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: this.state.code,
            peerId: this.state.selfId,
            knownVersion: this.version,
            ackSeq: this.ackSeq,
          }),
          signal: ac.signal,
        })
        if (res.status === 404 || res.status === 403) {
          this.handleGone()
          break
        }
        if (!res.ok) throw new Error(`sync ${res.status}`)
        const data = await res.json()
        if (data?.gone) {
          this.handleGone()
          break
        }
        failures = 0
        if (this.state.status === "reconnecting") this.patch({ status: "connected" })

        this.version = data.version ?? this.version
        this.applyRoster(data.members || [], data.files || [])
        this.applyInbound(data.inbound || [])
      } catch (e: any) {
        if (ac.signal.aborted) break // only aborted on leave()
        failures++
        if (this.running) {
          if (this.state.status === "connected") this.patch({ status: "reconnecting" })
          await new Promise((r) => setTimeout(r, Math.min(5000, 500 * failures)))
        }
      }
    }
  }

  private handleGone() {
    if (!this.running) return
    this.patch({ status: "error", error: "You were disconnected from the room." })
    this.running = false
    for (const s of this.sessions.values()) s.dispose("room gone")
    this.sessions.clear()
  }

  private applyRoster(members: Member[], files: RoomFile[]) {
    const before = new Set(this.state.members.map((m) => m.id))
    this.patch({ members, files })
    // Notify sessions about presence changes so stalled transfers can resume.
    const onlineNow = new Set(members.filter((m) => m.status === "online").map((m) => m.id))
    for (const s of this.sessions.values()) s.onPresence(onlineNow, new Set(members.map((m) => m.id)))
    void before
  }

  private applyInbound(inbound: SignalMsg[] & { seq?: number }[]) {
    let maxSeq = this.ackSeq
    for (const m of inbound as any[]) {
      if (typeof m.seq === "number" && m.seq > maxSeq) maxSeq = m.seq
      if (this.seenMsgIds.has(m.id)) continue
      this.seenMsgIds.add(m.id)
      this.routeSignal(m)
    }
    this.ackSeq = maxSeq
    if (this.seenMsgIds.size > 5000) this.seenMsgIds.clear()
  }

  private routeSignal(msg: SignalMsg) {
    const data = msg.data || {}
    const transferId: string | undefined = data.transferId
    if (!transferId) return

    if (msg.type === "rtc-offer") {
      // Incoming download request OR a renegotiation for an existing session.
      let session = this.sessions.get(transferId)
      if (!session) {
        // I am the file owner -> create a sending session.
        const file = this.localFiles.get(data.fileId)
        if (!file) {
          this.send(msg.from, "rtc-bye", { transferId, reason: "File no longer shared." })
          return
        }
        session = new TransferSession({
          client: this,
          transferId,
          direction: "send",
          peerId: msg.from,
          file,
          fileMeta: { id: data.fileId, ownerId: this.state.selfId!, name: file.name, size: file.size, type: file.type },
        })
        this.sessions.set(transferId, session)
      }
      session.handleOffer(data)
      return
    }

    const session = this.sessions.get(transferId)
    if (!session) return
    if (msg.type === "rtc-answer") session.handleAnswer(data)
    else if (msg.type === "rtc-ice") session.handleIce(data)
    else if (msg.type === "rtc-bye") session.handleBye(data)
  }

  // ---- download (receiver initiates) ----
  download(fileId: string) {
    const meta = this.state.files.find((f) => f.id === fileId)
    if (!meta) return
    // Already downloading this file? ignore.
    for (const s of this.sessions.values()) {
      if (s.fileId === fileId && s.direction === "receive" && !s.isDone) return
    }
    const transferId = uid()
    const session = new TransferSession({
      client: this,
      transferId,
      direction: "receive",
      peerId: meta.ownerId,
      fileMeta: meta,
    })
    this.sessions.set(transferId, session)
    session.start()
  }

  retryTransfer(transferId: string) {
    const s = this.sessions.get(transferId)
    if (s) s.retry()
  }
  cancelTransfer(transferId: string) {
    const s = this.sessions.get(transferId)
    if (s) s.cancel()
  }
  removeSession(transferId: string) {
    this.sessions.delete(transferId)
  }
  clearFinished() {
    this.patch({
      transfers: this.state.transfers.filter(
        (t) => t.status !== "completed" && t.status !== "failed" && t.status !== "canceled",
      ),
    })
  }
}

// ============================================================================
// TransferSession — one logical file transfer (survives reconnects).
// ============================================================================
type SessionOpts = {
  client: TransferClient
  transferId: string
  direction: "send" | "receive"
  peerId: string
  fileMeta: RoomFile
  file?: File
}

type DiskSink = {
  write: (buf: ArrayBuffer) => Promise<void> | void
  close: () => Promise<void> | void
  abort: () => Promise<void> | void
}

export class TransferSession {
  readonly transferId: string
  readonly direction: "send" | "receive"
  readonly fileId: string
  private client: TransferClient
  private peerId: string
  private meta: RoomFile
  private file?: File

  private pc: RTCPeerConnection | null = null
  private channel: RTCDataChannel | null = null
  private epoch = 0 // bumped on each (re)connect to cancel stale loops
  private pendingIce: RTCIceCandidateInit[] = []
  private remoteReady = false

  // progress / speed
  private transferred = 0
  private lastBytes = 0
  private lastTime = 0
  private speed = 0
  private attempt = 0
  private connection: ConnectionKind = "unknown"

  // receive side
  private sink: DiskSink | null = null
  private memChunks: Uint8Array[] | null = null
  private askedForLocation = false
  private rxCrc = 0xffffffff
  private writeQueue: ArrayBuffer[] = []
  private writing = false
  private writeError: string | null = null
  private allReceived = false // got the "done" marker

  // send side
  private chunkSize = DEFAULT_CHUNK
  private crcOffset = 0
  private txCrc = 0xffffffff

  // recovery
  private disconnectTimer: any = null
  private reconnectTimer: any = null
  private watchdog: any = null
  private lastProgressAt = 0
  private peerGoneSince = 0
  private disposed = false
  private finished = false

  constructor(o: SessionOpts) {
    this.client = o.client
    this.transferId = o.transferId
    this.direction = o.direction
    this.peerId = o.peerId
    this.meta = o.fileMeta
    this.fileId = o.fileMeta.id
    this.file = o.file
    this.publish("queued")
  }

  get isDone() {
    return this.finished || this.disposed
  }

  private publish(status: TransferStatus, extra: Partial<Transfer> = {}) {
    const size = this.meta.size
    const eta = this.speed > 0 && size > this.transferred ? (size - this.transferred) / this.speed : 0
    this.client.upsertTransfer({
      id: this.transferId,
      fileId: this.fileId,
      fileName: this.meta.name,
      size,
      direction: this.direction,
      peerId: this.peerId,
      peerName: this.client.peerName(this.peerId),
      transferred: this.transferred,
      speed: this.speed,
      eta,
      status,
      connection: this.connection,
      attempt: this.attempt,
      resumable: status === "failed" || status === "stalled",
      ...extra,
    })
  }
  private setStatus(status: TransferStatus, error?: string) {
    this.publish(status, error ? { error } : {})
  }

  private newPc(): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: this.client.iceConfig, bundlePolicy: "max-bundle" })
    pc.onicecandidate = (e) => {
      if (e.candidate) this.client.send(this.peerId, "rtc-ice", { transferId: this.transferId, candidate: e.candidate.toJSON() })
    }
    pc.oniceconnectionstatechange = () => this.onIceState(pc)
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return
      const st = pc.connectionState
      if (st === "failed") this.recover("connection failed")
      else if (st === "connected") void this.detectConnection()
    }
    return pc
  }

  private onIceState(pc: RTCPeerConnection) {
    if (pc !== this.pc || this.finished || this.disposed) return
    const st = pc.iceConnectionState
    if (st === "connected" || st === "completed") {
      clearTimeout(this.disconnectTimer)
      this.disconnectTimer = null
      // path recovered — if we were showing "stalled" but data can flow, resume the label
      const t = this.client.getTransfer(this.transferId)
      if (t && t.status === "stalled" && this.channel?.readyState === "open") this.setStatus("transferring")
      void this.detectConnection()
    } else if (st === "disconnected") {
      // A brief "disconnected" is common on Wi-Fi and usually self-heals without
      // closing the channel. Don't panic immediately: wait out a grace period.
      if (!this.disconnectTimer) {
        this.disconnectTimer = setTimeout(() => {
          this.disconnectTimer = null
          if (this.pc !== pc || this.finished || this.disposed) return
          if (pc.iceConnectionState === "disconnected" || pc.iceConnectionState === "failed") {
            this.setStatus("stalled")
            if (this.direction === "receive") this.iceRestart()
            // sender: the receiver's watchdog / iceRestart will drive recovery
          }
        }, ICE_DISCONNECT_GRACE)
      }
    } else if (st === "failed") {
      this.setStatus("stalled")
      if (this.direction === "receive") this.iceRestart()
    }
  }

  // ---- receiver: kick off / resume ----
  start() {
    if (this.direction !== "receive") return
    this.attempt++
    void this.connectAsReceiver(true)
  }
  retry() {
    if (this.disposed) return
    this.finished = false
    this.peerGoneSince = 0
    if (this.direction === "receive") {
      this.attempt++
      void this.connectAsReceiver(true)
    }
  }

  private async ensureSink() {
    if (this.sink || this.memChunks || this.askedForLocation) return
    this.askedForLocation = true
    if (typeof (window as any).showSaveFilePicker === "function") {
      try {
        const handle = await (window as any).showSaveFilePicker({ suggestedName: this.meta.name })
        const writable = await handle.createWritable()
        this.sink = {
          write: (buf) => writable.write(buf),
          close: () => writable.close(),
          abort: () => writable.abort?.(),
        }
        return
      } catch {
        // picker dismissed or unsupported -> fall back to memory
      }
    }
    this.memChunks = []
  }

  private async connectAsReceiver(fresh: boolean) {
    if (this.disposed) return
    await this.ensureSink()
    // Discard any chunks that were received but not yet durably written, then let
    // an in-flight write settle, so `transferred` exactly reflects what's on disk.
    // The sender will resume from precisely this offset (no gaps, no duplicates).
    this.writeQueue = []
    let guard = 0
    while (this.writing && guard++ < 500) await new Promise((r) => setTimeout(r, 10))
    this.epoch++
    this.cleanupPc()
    this.remoteReady = false
    this.pendingIce = []
    this.setStatus("connecting")

    const pc = this.newPc()
    this.pc = pc
    const channel = pc.createDataChannel("file", { ordered: true })
    channel.binaryType = "arraybuffer"
    this.channel = channel
    this.wireReceiveChannel(channel)

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    this.client.send(this.peerId, "rtc-offer", {
      transferId: this.transferId,
      fileId: this.fileId,
      sdp: offer,
      fresh,
      resumeFrom: this.transferred,
    })
  }

  private async iceRestart() {
    const pc = this.pc
    if (!pc || this.finished || this.disposed) return
    try {
      this.setStatus("stalled")
      pc.restartIce()
      const offer = await pc.createOffer({ iceRestart: true })
      await pc.setLocalDescription(offer)
      this.client.send(this.peerId, "rtc-offer", {
        transferId: this.transferId,
        fileId: this.fileId,
        sdp: offer,
        fresh: false,
        resumeFrom: this.transferred,
      })
    } catch {
      this.recover("ice restart failed")
    }
  }

  // ---- sender: respond to (re)connection offers ----
  async handleOffer(data: any) {
    if (this.disposed) return
    const fresh = !!data.fresh
    const needNewPc = fresh || !this.pc || this.pc.connectionState === "failed" || this.pc.connectionState === "closed"

    if (needNewPc && this.direction === "send") {
      this.epoch++
      this.cleanupPc()
      this.remoteReady = false
      this.pendingIce = []
      this.setStatus("connecting")
      const pc = this.newPc()
      this.pc = pc
      pc.ondatachannel = (e) => {
        const ch = e.channel
        ch.binaryType = "arraybuffer"
        this.channel = ch
        this.wireSendChannel(ch, this.epoch)
      }
    }
    const pc = this.pc!
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp))
      this.remoteReady = true
      for (const c of this.pendingIce) await pc.addIceCandidate(c).catch(() => {})
      this.pendingIce = []
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      this.client.send(this.peerId, "rtc-answer", { transferId: this.transferId, sdp: answer })
    } catch (e: any) {
      this.setStatus("stalled", String(e?.message || e))
    }
  }

  async handleAnswer(data: any) {
    const pc = this.pc
    if (!pc) return
    try {
      if (pc.signalingState === "have-local-offer") {
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp))
        this.remoteReady = true
        for (const c of this.pendingIce) await pc.addIceCandidate(c).catch(() => {})
        this.pendingIce = []
      }
    } catch {
      /* a stale answer can arrive after a reconnect; ignore */
    }
  }

  async handleIce(data: any) {
    const pc = this.pc
    if (!pc || !data?.candidate) return
    if (this.remoteReady) await pc.addIceCandidate(data.candidate).catch(() => {})
    else this.pendingIce.push(data.candidate)
  }

  handleBye(data: any) {
    if (this.finished) return
    this.fail(data?.reason || "The other peer ended the transfer.")
  }

  // ---- receiver channel wiring ----
  private wireReceiveChannel(channel: RTCDataChannel) {
    channel.onopen = () => {
      this.lastProgressAt = Date.now()
      this.lastTime = performance.now()
      this.lastBytes = this.transferred
      this.allReceived = false
      this.setStatus("transferring")
      this.armWatchdog()
      // tell the sender exactly where to (re)start
      this.safeSend(channel, JSON.stringify({ t: "start", offset: this.transferred }))
    }
    channel.onmessage = (e) => {
      if (typeof e.data === "string") {
        void this.onReceiveControl(e.data)
        return
      }
      // Queue the chunk; writes are drained sequentially (FileSystemWritableFileStream
      // throws if write() calls overlap, so they MUST be serialized).
      this.writeQueue.push(e.data as ArrayBuffer)
      void this.drainWrites()
    }
    channel.onclose = () => {
      if (!this.finished && !this.disposed && !this.allReceived) this.recover("channel closed")
    }
    channel.onerror = () => {
      if (!this.finished && !this.disposed && !this.allReceived) this.recover("channel error")
    }
  }

  private async drainWrites() {
    if (this.writing) return
    this.writing = true
    try {
      while (this.writeQueue.length) {
        const buf = this.writeQueue.shift() as ArrayBuffer
        const u8 = new Uint8Array(buf)
        if (this.sink) await this.sink.write(buf)
        else if (this.memChunks) this.memChunks.push(u8)
        // advance counters only AFTER the bytes are durably written/stored, so a
        // mid-flight drop resumes from an exact, consistent offset.
        this.transferred += u8.byteLength
        this.rxCrc = crc32(u8, this.rxCrc)
        this.lastProgressAt = Date.now()
        this.tick()
      }
    } catch (e: any) {
      this.writeError = String(e?.message || e)
    } finally {
      this.writing = false
    }
  }

  private armWatchdog() {
    if (this.direction !== "receive") return
    clearInterval(this.watchdog)
    this.watchdog = setInterval(() => {
      if (this.finished || this.disposed) {
        clearInterval(this.watchdog)
        return
      }
      const t = this.client.getTransfer(this.transferId)
      if (!t) return
      // No bytes have landed for too long while we thought we were transferring:
      // the connection silently died (router NAT timeout, peer sleep, the Chrome
      // buffer bug, …). Force a clean resume regardless of which side noticed.
      if (t.status === "transferring" && !this.allReceived && Date.now() - this.lastProgressAt > STALL_TIMEOUT) {
        this.recover("no data progress")
      }
    }, 2500)
  }

  private async onReceiveControl(text: string) {
    let m: any
    try {
      m = JSON.parse(text)
    } catch {
      return
    }
    if (m.t === "done") {
      this.allReceived = true
      clearInterval(this.watchdog)
      // wait for every queued chunk to finish writing before verifying/closing
      let guard = 0
      while ((this.writeQueue.length || this.writing) && guard++ < 6000) {
        await new Promise((r) => setTimeout(r, 10))
      }
      if (this.writeError) {
        this.fail(`Could not write the file: ${this.writeError}`)
        return
      }
      const expected = (m.crc >>> 0) >>> 0
      const got = (this.rxCrc ^ 0xffffffff) >>> 0
      if (m.crc != null && m.size === this.meta.size && expected !== got) {
        // integrity mismatch -> discard and restart from scratch
        this.transferred = 0
        this.rxCrc = 0xffffffff
        this.writeQueue = []
        this.allReceived = false
        if (this.sink) {
          await this.sink.abort()
          this.sink = null
        }
        this.memChunks = this.memChunks ? [] : null
        this.askedForLocation = false
        this.attempt++
        this.setStatus("stalled", "Integrity check failed, retrying…")
        this.scheduleReconnect()
        return
      }
      await this.finishReceive()
    } else if (m.t === "cancel") {
      this.fail("The sender canceled.")
    }
  }

  private async finishReceive() {
    this.finished = true
    clearTimeout(this.disconnectTimer)
    clearTimeout(this.reconnectTimer)
    clearInterval(this.watchdog)
    this.speed = 0
    this.setStatus("verifying")
    // let the sender know it can release the file
    this.safeSend(this.channel as RTCDataChannel, JSON.stringify({ t: "received" }))
    try {
      if (this.sink) await this.sink.close()
      else if (this.memChunks) {
        const blob = new Blob(this.memChunks as BlobPart[], { type: this.meta.type || "application/octet-stream" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = this.meta.name
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
        this.memChunks = []
      }
      this.transferred = this.meta.size
      this.setStatus("completed")
    } catch (e: any) {
      this.fail(`Could not save the file: ${String(e?.message || e)}`)
      return
    }
    // give the "received" ack a moment to reach the sender, then tear down
    setTimeout(() => this.cleanupPc(), 1500)
  }

  // ---- sender channel wiring ----
  private wireSendChannel(channel: RTCDataChannel, epoch: number) {
    channel.bufferedAmountLowThreshold = LOW_WATER
    channel.onclose = () => {
      if (!this.finished && !this.disposed) this.setStatus("stalled")
    }
    channel.onerror = () => {
      if (!this.finished && !this.disposed) this.setStatus("stalled")
    }
    channel.onmessage = (e) => {
      if (typeof e.data !== "string") return
      let m: any
      try {
        m = JSON.parse(e.data)
      } catch {
        return
      }
      if (m.t === "start") void this.sendFrom(channel, Number(m.offset) || 0, epoch)
      else if (m.t === "received") this.dispose("receiver confirmed") // clean, immediate teardown
      else if (m.t === "cancel") this.fail("The receiver canceled.")
    }
  }

  private async sendFrom(channel: RTCDataChannel, offset: number, epoch: number) {
    if (!this.file || this.finished || this.disposed) return
    // adopt the largest safe chunk the transport negotiated
    const maxMsg = (this.pc as any)?.sctp?.maxMessageSize
    if (maxMsg && maxMsg > 0) this.chunkSize = Math.min(DEFAULT_CHUNK, maxMsg)

    const file = this.file
    let sendOffset = Math.min(offset, file.size)
    this.transferred = sendOffset
    this.lastBytes = sendOffset
    this.lastTime = performance.now()
    this.setStatus("transferring")

    // Bulletproof backpressure wait: resolves on the bufferedamountlow event OR
    // by polling OR immediately if already low. Chrome is known to *not* fire
    // bufferedamountlow when the buffer grew large, so we never rely on it alone.
    const waitDrain = () =>
      new Promise<void>((resolve) => {
        if (channel.readyState !== "open" || channel.bufferedAmount <= LOW_WATER) return resolve()
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          channel.removeEventListener("bufferedamountlow", onLow)
          clearInterval(iv)
          resolve()
        }
        const onLow = () => finish()
        channel.addEventListener("bufferedamountlow", onLow)
        const iv = setInterval(() => {
          if (channel.readyState !== "open" || channel.bufferedAmount <= LOW_WATER) finish()
        }, 25)
      })

    try {
      while (sendOffset < file.size) {
        if (epoch !== this.epoch || this.disposed) return // superseded by a reconnect
        if (channel.readyState !== "open") return
        if (channel.bufferedAmount > HIGH_WATER) await waitDrain()
        if (epoch !== this.epoch || channel.readyState !== "open") return

        const end = Math.min(sendOffset + this.chunkSize, file.size)
        const buf = await file.slice(sendOffset, end).arrayBuffer()
        if (epoch !== this.epoch || channel.readyState !== "open") return
        // advance CRC only over never-seen bytes (handles resume rewinds)
        if (end > this.crcOffset) {
          const from = Math.max(sendOffset, this.crcOffset) - sendOffset
          this.txCrc = crc32(new Uint8Array(buf, from), this.txCrc)
          this.crcOffset = end
        }
        channel.send(buf)
        sendOffset = end
        this.transferred = sendOffset
        this.tick()
      }
      // flush the buffer, then signal completion with the integrity checksum
      let guard = 0
      while (channel.bufferedAmount > 0 && channel.readyState === "open" && epoch === this.epoch && guard++ < 4000) {
        await new Promise((r) => setTimeout(r, 30))
      }
      if (epoch !== this.epoch || channel.readyState !== "open") return
      const crc = (this.txCrc ^ 0xffffffff) >>> 0
      this.safeSend(channel, JSON.stringify({ t: "done", crc, size: file.size }))
      this.finished = true
      this.transferred = file.size
      this.speed = 0
      this.setStatus("completed")
      // Stay alive a while: the receiver may need to ask for a resume, and it
      // will send a "received" ack that disposes us immediately on success.
      setTimeout(() => this.dispose("sent"), SENDER_LINGER)
    } catch (e: any) {
      if (epoch === this.epoch && !this.finished) this.setStatus("stalled", String(e?.message || e))
    }
  }

  // ---- progress / connection introspection ----
  private tick() {
    const now = performance.now()
    const dt = now - this.lastTime
    if (dt < 250) return
    const inst = ((this.transferred - this.lastBytes) / dt) * 1000
    this.speed = this.speed ? this.speed * 0.65 + inst * 0.35 : inst
    this.lastBytes = this.transferred
    this.lastTime = now
    if (this.connection === "unknown") void this.detectConnection()
    this.setStatus("transferring")
  }

  private async detectConnection() {
    const pc = this.pc
    if (!pc) return
    try {
      const stats = await pc.getStats()
      let localId = ""
      let remoteId = ""
      stats.forEach((r: any) => {
        if (r.type === "candidate-pair" && (r.nominated || r.selected) && r.state === "succeeded") {
          localId = r.localCandidateId
          remoteId = r.remoteCandidateId
        }
      })
      if (!localId)
        stats.forEach((r: any) => {
          if (r.type === "candidate-pair" && r.state === "succeeded") {
            localId = r.localCandidateId
            remoteId = r.remoteCandidateId
          }
        })
      let lt = ""
      let rt = ""
      stats.forEach((r: any) => {
        if (r.id === localId) lt = r.candidateType
        if (r.id === remoteId) rt = r.candidateType
      })
      let kind: ConnectionKind = "unknown"
      if (lt === "relay" || rt === "relay") kind = "relay"
      else if (lt === "host" && rt === "host") kind = "lan"
      else if (lt) kind = "p2p"
      if (kind !== this.connection) {
        this.connection = kind
        this.publish(this.client.getTransfer(this.transferId)?.status || "transferring")
      }
    } catch {
      /* ignore */
    }
  }

  // ---- recovery / presence ----
  private recover(_reason: string) {
    if (this.finished || this.disposed) return
    clearInterval(this.watchdog)
    this.setStatus("stalled")
    this.scheduleReconnect()
  }

  private scheduleReconnect() {
    if (this.finished || this.disposed || this.direction !== "receive") return
    if (this.reconnectTimer) return
    const present = this.client.isPeerPresent(this.peerId)
    if (!present) {
      // peer is gone — wait for them to come back (onPresence will retry)
      if (!this.peerGoneSince) this.peerGoneSince = Date.now()
      if (Date.now() - this.peerGoneSince > PEER_OFFLINE_GIVEUP) {
        this.fail("The other peer went offline.")
      }
      return
    }
    const delay = RECONNECT_BACKOFF[Math.min(this.attempt, RECONNECT_BACKOFF.length - 1)]
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.finished || this.disposed) return
      this.attempt++
      void this.connectAsReceiver(true)
    }, delay)
  }

  onPresence(online: Set<string>, present: Set<string>) {
    if (this.finished || this.disposed) return
    if (present.has(this.peerId)) this.peerGoneSince = 0
    const t = this.client.getTransfer(this.transferId)
    if (!t) return
    // peer came back while we were stalled -> resume promptly
    if (t.status === "stalled" && this.direction === "receive" && online.has(this.peerId) && !this.reconnectTimer) {
      this.attempt++
      void this.connectAsReceiver(true)
    }
  }

  // ---- teardown ----
  cancel() {
    if (this.channel && this.channel.readyState === "open") this.safeSend(this.channel, JSON.stringify({ t: "cancel" }))
    this.setStatus("canceled")
    this.dispose("canceled")
  }
  private fail(error: string) {
    if (this.finished) return
    this.setStatus("failed", error)
    this.cleanupPc()
    clearTimeout(this.reconnectTimer)
    clearInterval(this.watchdog)
    this.reconnectTimer = null
  }
  dispose(_reason: string) {
    if (this.disposed) return
    this.disposed = true
    clearTimeout(this.disconnectTimer)
    clearTimeout(this.reconnectTimer)
    clearInterval(this.watchdog)
    this.cleanupPc()
    if (this.sink && !this.finished) {
      try {
        void this.sink.abort()
      } catch {
        /* ignore */
      }
    }
    this.client.removeSession(this.transferId)
  }

  private cleanupPc() {
    try {
      if (this.channel) {
        this.channel.onmessage = null
        this.channel.onopen = null
        this.channel.onclose = null
        this.channel.onerror = null
        this.channel.close()
      }
    } catch {
      /* ignore */
    }
    try {
      this.pc?.close()
    } catch {
      /* ignore */
    }
    this.channel = null
    this.pc = null
  }

  private safeSend(channel: RTCDataChannel, data: string) {
    try {
      if (channel.readyState === "open") channel.send(data)
    } catch {
      /* ignore */
    }
  }
}
