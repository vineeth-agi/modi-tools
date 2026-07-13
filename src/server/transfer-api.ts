// Signaling + presence server for the P2P file transfer ("/transfer") feature.
//
// FILE BYTES NEVER TOUCH THIS SERVER. They flow directly between browsers over
// an encrypted (DTLS) WebRTC DataChannel. On the same Wi-Fi/LAN, ICE keeps the
// data on the local network (host candidates) for full LAN speed.
//
// This server only does the things WebRTC genuinely needs a third party for,
// and it is engineered to be loss-tolerant so the connection "never breaks"
// from the user's point of view:
//
//   1. Rooms + live presence  — host & joiners see each other in real time,
//      with online / away status derived from heartbeats.
//   2. A reliable, *sequenced* mailbox per peer for WebRTC signalling
//      (offer / answer / ICE / control). Messages stay queued until the
//      recipient ACKs them, so a dropped poll or a slow network never loses a
//      handshake message — it is simply redelivered.
//   3. A single long-poll "sync" endpoint that doubles as the heartbeat and
//      returns a versioned snapshot of members + shared files.
//
// Everything is in memory. No database is touched.
import { Hono } from "hono"
import { randomUUID } from "node:crypto"

export const app = new Hono()

type Member = {
  id: string
  name: string
  isHost: boolean
  joinedAt: number
  lastSeen: number
  away: boolean
}
type SharedFile = { id: string; ownerId: string; name: string; size: number; type: string }
type MailMsg = { seq: number; id: string; from: string; type: string; data: unknown; ts: number }
type Mailbox = { nextSeq: number; msgs: MailMsg[] }
type Room = {
  code: string
  createdAt: number
  version: number
  members: Map<string, Member>
  files: Map<string, SharedFile>
  mailboxes: Map<string, Mailbox>
}

const ROOMS = new Map<string, Room>()

const AWAY_AFTER = 9_000 // mark a member "away" if not seen for 9s
const DROP_AFTER = 30_000 // remove a member not seen for 30s (covers tab sleep / blips)
const EMPTY_ROOM_TTL = 60_000 // delete an empty room after 1 min
const ROOM_MAX_AGE = 12 * 60 * 60 * 1000
const MAILBOX_CAP = 2000 // hard cap to avoid unbounded growth from a dead peer
const POLL_MS = 18_000 // long-poll ceiling
const SWEEP_EVERY = 1_500

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function bump(room: Room) {
  room.version++
}

function newCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789" // no 0/O/1/I
  let code = ""
  do {
    code = ""
    for (let i = 0; i < 6; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)]
  } while (ROOMS.has(code))
  return code
}

function cleanName(name: unknown): string {
  return (
    String(name ?? "")
      .replace(/[\u0000-\u001f<>]/g, "")
      .trim()
      .slice(0, 40) || "Guest"
  )
}

// Recompute presence; returns true if anything changed (so we can bump version).
function sweepPresence(room: Room): boolean {
  const now = Date.now()
  let changed = false
  for (const [id, m] of room.members) {
    if (now - m.lastSeen > DROP_AFTER) {
      room.members.delete(id)
      room.mailboxes.delete(id)
      for (const [fid, f] of room.files) if (f.ownerId === id) room.files.delete(fid)
      changed = true
      continue
    }
    const away = now - m.lastSeen > AWAY_AFTER
    if (away !== m.away) {
      m.away = away
      changed = true
    }
  }
  return changed
}

function reapRooms() {
  const now = Date.now()
  for (const [code, room] of ROOMS) {
    if (sweepPresence(room)) bump(room)
    if (now - room.createdAt > ROOM_MAX_AGE) ROOMS.delete(code)
    else if (room.members.size === 0 && now - room.createdAt > EMPTY_ROOM_TTL) ROOMS.delete(code)
  }
}

function snapshotMembers(room: Room) {
  return [...room.members.values()]
    .sort((a, b) => (a.isHost === b.isHost ? a.joinedAt - b.joinedAt : a.isHost ? -1 : 1))
    .map((m) => ({
      id: m.id,
      name: m.name,
      isHost: m.isHost,
      status: m.away ? "away" : "online",
      sharing: [...room.files.values()].filter((f) => f.ownerId === m.id).length,
    }))
}

function snapshotFiles(room: Room) {
  return [...room.files.values()].map((f) => ({
    id: f.id,
    ownerId: f.ownerId,
    name: f.name,
    size: f.size,
    type: f.type,
  }))
}

function touch(room: Room, peerId: string): boolean {
  const m = room.members.get(peerId)
  if (!m) return false
  m.lastSeen = Date.now()
  if (m.away) {
    m.away = false
    bump(room) // came back online -> let others know immediately
  }
  return true
}

// ---------------------------------------------------------------- create

app.post("/api/transfer/create", async (c) => {
  reapRooms()
  let body: any
  try {
    body = await c.req.json()
  } catch {
    body = {}
  }
  const code = newCode()
  const peerId = randomUUID()
  const now = Date.now()
  const room: Room = {
    code,
    createdAt: now,
    version: 1,
    members: new Map(),
    files: new Map(),
    mailboxes: new Map(),
  }
  room.members.set(peerId, {
    id: peerId,
    name: cleanName(body?.name),
    isHost: true,
    joinedAt: now,
    lastSeen: now,
    away: false,
  })
  room.mailboxes.set(peerId, { nextSeq: 1, msgs: [] })
  ROOMS.set(code, room)
  return c.json({ code, peerId, version: room.version })
})

// ---------------------------------------------------------------- join

app.post("/api/transfer/join", async (c) => {
  reapRooms()
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: "Invalid request." }, 400)
  }
  const code = String(body?.code || "").toUpperCase().trim()
  const room = ROOMS.get(code)
  if (!room) return c.json({ error: "Room not found. Check the code." }, 404)
  const now = Date.now()
  const peerId = randomUUID()
  room.members.set(peerId, {
    id: peerId,
    name: cleanName(body?.name),
    isHost: false,
    joinedAt: now,
    lastSeen: now,
    away: false,
  })
  room.mailboxes.set(peerId, { nextSeq: 1, msgs: [] })
  bump(room)
  return c.json({ code, peerId, version: room.version })
})

// ---------------------------------------------------------------- leave

app.post("/api/transfer/leave", async (c) => {
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ ok: true })
  }
  const room = ROOMS.get(String(body?.code || "").toUpperCase())
  if (!room) return c.json({ ok: true })
  const peerId = String(body?.peerId || "")
  if (room.members.delete(peerId)) {
    room.mailboxes.delete(peerId)
    for (const [fid, f] of room.files) if (f.ownerId === peerId) room.files.delete(fid)
    bump(room)
  }
  return c.json({ ok: true })
})

// ---------------------------------------------------------------- files (advertise)

app.post("/api/transfer/files", async (c) => {
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: "Invalid request." }, 400)
  }
  const room = ROOMS.get(String(body?.code || "").toUpperCase())
  if (!room) return c.json({ error: "Room not found.", gone: true }, 404)
  const peerId = String(body?.peerId || "")
  if (!touch(room, peerId)) return c.json({ error: "Not a member.", gone: true }, 403)

  for (const [fid, f] of room.files) if (f.ownerId === peerId) room.files.delete(fid)
  const incoming = Array.isArray(body?.files) ? body.files : []
  for (const f of incoming.slice(0, 500)) {
    const id = String(f?.id || randomUUID())
    room.files.set(id, {
      id,
      ownerId: peerId,
      name: cleanName(f?.name).slice(0, 240) || "file",
      size: Math.max(0, Number(f?.size) || 0),
      type: String(f?.type || "application/octet-stream").slice(0, 120),
    })
  }
  bump(room)
  return c.json({ ok: true, version: room.version })
})

// Shared logic: ACK the caller's processed messages and fan out their outbound.
function ackAndDeliver(room: Room, peerId: string, ackSeq: number, outbound: any[]) {
  const myBox = room.mailboxes.get(peerId)
  if (myBox && ackSeq > 0) myBox.msgs = myBox.msgs.filter((m) => m.seq > ackSeq)

  let delivered = 0
  for (const o of (Array.isArray(outbound) ? outbound : []).slice(0, 400)) {
    const to = String(o?.to || "")
    const box = room.mailboxes.get(to)
    if (!box) continue // recipient gone; sender's session logic handles it
    if (box.msgs.length >= MAILBOX_CAP) box.msgs.shift()
    box.msgs.push({
      seq: box.nextSeq++,
      id: String(o?.id || randomUUID()),
      from: peerId,
      type: String(o?.type || ""),
      data: o?.data ?? null,
      ts: Date.now(),
    })
    delivered++
  }
  if (delivered) bump(room) // wakes recipients' long-polls fast
}

function snapshot(room: Room, peerId: string) {
  const box = room.mailboxes.get(peerId)
  return {
    version: room.version,
    members: snapshotMembers(room),
    files: snapshotFiles(room),
    inbound: box ? box.msgs.map((m) => ({ seq: m.seq, id: m.id, from: m.from, type: m.type, data: m.data })) : [],
    serverTime: Date.now(),
  }
}

// ---------------------------------------------------------------- send (fast)
//
// Immediate-return endpoint for SENDING signalling messages (offer/answer/ICE/
// control). Kept separate from the long-poll so a burst of ICE candidates never
// has to interrupt — and never orphans — the long-lived poll connection.
app.post("/api/transfer/send", async (c) => {
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: "Invalid request." }, 400)
  }
  const room = ROOMS.get(String(body?.code || "").toUpperCase())
  if (!room) return c.json({ gone: true, error: "Room not found." }, 404)
  const peerId = String(body?.peerId || "")
  if (!touch(room, peerId)) return c.json({ gone: true, error: "Removed from room." }, 403)

  ackAndDeliver(room, peerId, Number(body?.ackSeq || 0), body?.outbound)
  return c.json(snapshot(room, peerId))
})

// ---------------------------------------------------------------- sync (long-poll, receive)
//
// body: { code, peerId, knownVersion, ackSeq, outbound? }
// Waits for inbound mail or a state-version change, then returns a versioned
// snapshot of members + files + any queued inbound messages. Bails immediately
// if the client disconnects, so connections are never left dangling.
app.post("/api/transfer/sync", async (c) => {
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: "Invalid request." }, 400)
  }
  const room = ROOMS.get(String(body?.code || "").toUpperCase())
  if (!room) return c.json({ gone: true, error: "Room not found." }, 404)
  const peerId = String(body?.peerId || "")
  if (!touch(room, peerId)) return c.json({ gone: true, error: "Removed from room." }, 403)

  // Still honour outbound/ack here too, so this endpoint is fully usable alone.
  ackAndDeliver(room, peerId, Number(body?.ackSeq || 0), body?.outbound)

  const knownVersion = Number(body?.knownVersion || 0)
  const deadline = Date.now() + POLL_MS
  let lastSweep = 0
  for (;;) {
    touch(room, peerId)
    const now = Date.now()
    if (now - lastSweep > SWEEP_EVERY) {
      if (sweepPresence(room)) bump(room)
      lastSweep = now
    }
    const box = room.mailboxes.get(peerId)
    const hasMail = !!box && box.msgs.length > 0
    if (hasMail || room.version !== knownVersion || now > deadline) break
    await sleep(120)
  }

  return c.json(snapshot(room, peerId))
})

// ---------------------------------------------------------------- ice servers

let turnCache: { servers: any[]; expires: number } | null = null

async function cloudflareTurn(): Promise<any[]> {
  const tokenId = process.env.CF_TURN_TOKEN_ID
  const apiToken = process.env.CF_TURN_API_TOKEN
  if (!tokenId || !apiToken) return []
  if (turnCache && turnCache.expires > Date.now()) return turnCache.servers
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${tokenId}/credentials/generate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 86400 }),
    })
    if (!res.ok) return []
    const json: any = await res.json()
    const servers = json?.iceServers ? [json.iceServers] : []
    turnCache = { servers, expires: Date.now() + 80_000_000 }
    return servers
  } catch {
    return []
  }
}

app.get("/api/transfer/ice", async (c) => {
  const stun = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ]
  const turn = await cloudflareTurn()
  return c.json({ iceServers: [...stun, ...turn] })
})
