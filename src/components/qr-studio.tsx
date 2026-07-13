"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link } from "@tanstack/react-router"
import {
  ArrowLeftIcon,
  DownloadIcon,
  ImageIcon,
  QrCodeIcon,
  XIcon,
} from "lucide-react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { cn } from "../lib/utils"
import * as qr from "../lib/qr-engine"
import type { QrErrorLevel, QrStyle } from "../lib/qr-engine"

type QrType = "url" | "wifi" | "vcard" | "email" | "sms" | "phone" | "batch"

const TYPES: { id: QrType; label: string }[] = [
  { id: "url", label: "URL / Text" },
  { id: "wifi", label: "Wi-Fi" },
  { id: "vcard", label: "Contact" },
  { id: "email", label: "Email" },
  { id: "sms", label: "SMS" },
  { id: "phone", label: "Phone" },
  { id: "batch", label: "Batch" },
]

const COLOR_PRESETS = ["#000000", "#1e293b", "#2563eb", "#7c3aed", "#16a34a", "#dc2626", "#ea580c", "#db2777"]

export function QrStudio() {
  const [type, setType] = useState<QrType>("url")

  // content state
  const [text, setText] = useState("https://")
  const [wifi, setWifi] = useState({ ssid: "", password: "", encryption: "WPA", hidden: false })
  const [vcard, setVcard] = useState({ first: "", last: "", org: "", title: "", phone: "", email: "", url: "" })
  const [email, setEmail] = useState({ to: "", subject: "", body: "" })
  const [sms, setSms] = useState({ number: "", message: "" })
  const [phone, setPhone] = useState("")
  const [batch, setBatch] = useState("")

  // style state
  const [fg, setFg] = useState("#000000")
  const [bg, setBg] = useState("#ffffff")
  const [level, setLevel] = useState<QrErrorLevel>("M")
  const [margin, setMargin] = useState(2)
  const [size, setSize] = useState(512)
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null)
  const [logoName, setLogoName] = useState<string | null>(null)

  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const previewRef = useRef<HTMLCanvasElement>(null)
  const logoRef = useRef<HTMLInputElement>(null)

  const style: QrStyle = useMemo(() => ({ fg, bg, level, margin, size }), [fg, bg, level, margin, size])

  const currentText = useCallback((): string => {
    switch (type) {
      case "url":
        return text
      case "wifi":
        return qr.buildWifi(wifi)
      case "vcard":
        return qr.buildVCard(vcard)
      case "email":
        return qr.buildEmail(email)
      case "sms":
        return qr.buildSms(sms)
      case "phone":
        return qr.buildPhone(phone)
      case "batch":
        return (batch.split("\n").find((l) => l.trim()) || "").trim()
      default:
        return text
    }
  }, [type, text, wifi, vcard, email, sms, phone, batch])

  // Live preview
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const value = currentText()
        const canvas = await qr.renderCanvas(value, style, logoImg)
        if (cancelled || !previewRef.current) return
        previewRef.current.width = canvas.width
        previewRef.current.height = canvas.height
        const ctx = previewRef.current.getContext("2d")
        ctx?.clearRect(0, 0, canvas.width, canvas.height)
        ctx?.drawImage(canvas, 0, 0)
        setError(null)
      } catch (e: any) {
        if (!cancelled) setError(e?.message ?? "Could not render this QR code (content may be too long).")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [currentText, style, logoImg])

  async function onPickLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const img = await qr.loadImageFromFile(file)
      setLogoImg(img)
      setLogoName(file.name)
      setLevel("H") // logos cover modules — maximize error correction
    } catch (err: any) {
      setError(err?.message ?? "Could not load logo.")
    }
  }

  const baseName = useMemo(() => {
    if (type === "url") return qr.safeName(text.replace(/^https?:\/\//, ""))
    if (type === "wifi") return qr.safeName(`wifi-${wifi.ssid}`)
    if (type === "vcard") return qr.safeName(`${vcard.first}-${vcard.last}` || "contact")
    if (type === "email") return qr.safeName(`email-${email.to}`)
    if (type === "sms") return qr.safeName(`sms-${sms.number}`)
    if (type === "phone") return qr.safeName(`tel-${phone}`)
    return "qr-code"
  }, [type, text, wifi, vcard, email, sms, phone])

  async function downloadPng() {
    setBusy(true)
    try {
      const canvas = await qr.renderCanvas(currentText(), style, logoImg)
      qr.downloadFile(await qr.pngFromCanvas(canvas, baseName))
    } catch (e: any) {
      setError(e?.message ?? "Export failed.")
    } finally {
      setBusy(false)
    }
  }

  async function downloadSvg() {
    setBusy(true)
    try {
      const svg = await qr.toSvgString(currentText(), style)
      qr.downloadFile(qr.svgFile(svg, baseName))
    } catch (e: any) {
      setError(e?.message ?? "Export failed.")
    } finally {
      setBusy(false)
    }
  }

  async function downloadBatch() {
    const lines = batch.split("\n").map((l) => l.trim()).filter(Boolean)
    if (!lines.length) return
    setBusy(true)
    try {
      const files: qr.OutFile[] = []
      for (let i = 0; i < lines.length; i++) {
        const canvas = await qr.renderCanvas(lines[i], style, logoImg)
        files.push(await qr.pngFromCanvas(canvas, `${qr.safeName(lines[i], `qr-${i + 1}`)}`))
      }
      qr.downloadAll(files)
    } catch (e: any) {
      setError(e?.message ?? "Batch export failed.")
    } finally {
      setBusy(false)
    }
  }

  const batchCount = batch.split("\n").map((l) => l.trim()).filter(Boolean).length

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <header className="border-b border-border/60 px-6 py-5 sm:px-10">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary/70 to-primary/30 ring-1 ring-border/60">
              <QrCodeIcon className="size-4 text-primary-foreground" />
            </div>
            <div>
              <h1 className="font-semibold text-lg tracking-tight leading-none">Modi Tools</h1>
              <p className="mt-1 font-mono text-[10px] text-muted-foreground uppercase tracking-[0.2em]">
                QR · codes generated in your browser
              </p>
            </div>
          </div>
          <Button render={<Link to="/" />} variant="ghost" size="sm">
            <ArrowLeftIcon />
            Home
          </Button>
        </div>
      </header>

      <main className="flex-1 px-6 py-8 sm:px-10">
        <div className="mx-auto grid w-full max-w-5xl gap-8 lg:grid-cols-[1fr_360px]">
          {/* Controls */}
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap gap-1.5">
              {TYPES.map((t) => (
                <Toggle key={t.id} active={type === t.id} onClick={() => setType(t.id)}>
                  {t.label}
                </Toggle>
              ))}
            </div>

            <ContentInputs
              type={type}
              text={text}
              setText={setText}
              wifi={wifi}
              setWifi={setWifi}
              vcard={vcard}
              setVcard={setVcard}
              email={email}
              setEmail={setEmail}
              sms={sms}
              setSms={setSms}
              phone={phone}
              setPhone={setPhone}
              batch={batch}
              setBatch={setBatch}
              batchCount={batchCount}
            />

            {/* Style */}
            <Section label="Colors">
              <div className="grid grid-cols-2 gap-4">
                <ColorField label="Foreground" value={fg} onChange={setFg} presets={COLOR_PRESETS} />
                <ColorField label="Background" value={bg} onChange={setBg} presets={["#ffffff", "#f8fafc", "#fef9c3", "#0f172a"]} />
              </div>
            </Section>

            <Section label="Options">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Error correction">
                  <div className="flex gap-1">
                    {(["L", "M", "Q", "H"] as QrErrorLevel[]).map((l) => (
                      <Toggle key={l} active={level === l} onClick={() => setLevel(l)}>
                        {l}
                      </Toggle>
                    ))}
                  </div>
                </Field>
                <Field label={`Quiet zone (${margin})`}>
                  <input type="range" min={0} max={8} value={margin} onChange={(e) => setMargin(Number(e.target.value))} className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-input accent-primary" />
                </Field>
                <Field label={`Export size (${size}px)`}>
                  <input type="range" min={128} max={2048} step={64} value={size} onChange={(e) => setSize(Number(e.target.value))} className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-input accent-primary" />
                </Field>
              </div>
            </Section>

            <Section label="Logo (optional)">
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => logoRef.current?.click()}>
                  <ImageIcon /> {logoName ? "Change logo" : "Add center logo"}
                </Button>
                {logoName && (
                  <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
                    <span className="max-w-40 truncate">{logoName}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setLogoImg(null)
                        setLogoName(null)
                      }}
                      className="hover:text-foreground"
                    >
                      <XIcon className="size-3.5" />
                    </button>
                  </span>
                )}
                <input ref={logoRef} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={onPickLogo} />
              </div>
              {logoName && <p className="text-[11px] text-muted-foreground/80">Error correction set to H so the code stays scannable. Logos apply to PNG export.</p>}
            </Section>
          </div>

          {/* Preview + export */}
          <div className="flex flex-col gap-4 lg:sticky lg:top-8 lg:self-start">
            <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-border/60 bg-foreground/[0.02] p-4">
              <canvas ref={previewRef} className="h-full w-full object-contain" />
            </div>

            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive-foreground text-xs">
                {error}
              </div>
            )}

            {type === "batch" ? (
              <Button onClick={downloadBatch} loading={busy} disabled={!batchCount} className="w-full">
                <DownloadIcon /> Download {batchCount || ""} PNG{batchCount === 1 ? "" : "s"}
              </Button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={downloadPng} loading={busy}>
                  <DownloadIcon /> PNG
                </Button>
                <Button onClick={downloadSvg} loading={busy} variant="outline">
                  <DownloadIcon /> SVG
                </Button>
              </div>
            )}
            <p className="text-center text-[11px] text-muted-foreground/70">
              Generated locally — nothing is uploaded.
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}

function ContentInputs(props: any) {
  const { type } = props
  if (type === "url") {
    return (
      <Field label="URL or text">
        <textarea
          value={props.text}
          onChange={(e) => props.setText(e.target.value)}
          placeholder="https://example.com or any text"
          className="min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </Field>
    )
  }
  if (type === "wifi") {
    const { wifi, setWifi } = props
    return (
      <div className="flex flex-col gap-3">
        <Field label="Network name (SSID)">
          <Input value={wifi.ssid} onChange={(e: any) => setWifi({ ...wifi, ssid: e.target.value })} placeholder="MyWiFi" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Password">
            <Input value={wifi.password} onChange={(e: any) => setWifi({ ...wifi, password: e.target.value })} placeholder="••••••••" />
          </Field>
          <Field label="Encryption">
            <div className="flex gap-1">
              {["WPA", "WEP", "nopass"].map((enc) => (
                <Toggle key={enc} active={wifi.encryption === enc} onClick={() => setWifi({ ...wifi, encryption: enc })}>
                  {enc === "nopass" ? "None" : enc}
                </Toggle>
              ))}
            </div>
          </Field>
        </div>
        <label className="flex w-fit items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={wifi.hidden} onChange={(e) => setWifi({ ...wifi, hidden: e.target.checked })} />
          Hidden network
        </label>
      </div>
    )
  }
  if (type === "vcard") {
    const { vcard, setVcard } = props
    const set = (k: string) => (e: any) => setVcard({ ...vcard, [k]: e.target.value })
    return (
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name"><Input value={vcard.first} onChange={set("first")} /></Field>
        <Field label="Last name"><Input value={vcard.last} onChange={set("last")} /></Field>
        <Field label="Phone"><Input value={vcard.phone} onChange={set("phone")} /></Field>
        <Field label="Email"><Input value={vcard.email} onChange={set("email")} /></Field>
        <Field label="Organization"><Input value={vcard.org} onChange={set("org")} /></Field>
        <Field label="Title"><Input value={vcard.title} onChange={set("title")} /></Field>
        <div className="col-span-2">
          <Field label="Website"><Input value={vcard.url} onChange={set("url")} placeholder="https://" /></Field>
        </div>
      </div>
    )
  }
  if (type === "email") {
    const { email, setEmail } = props
    return (
      <div className="flex flex-col gap-3">
        <Field label="To"><Input value={email.to} onChange={(e: any) => setEmail({ ...email, to: e.target.value })} placeholder="name@example.com" /></Field>
        <Field label="Subject"><Input value={email.subject} onChange={(e: any) => setEmail({ ...email, subject: e.target.value })} /></Field>
        <Field label="Body">
          <textarea value={email.body} onChange={(e) => setEmail({ ...email, body: e.target.value })} className="min-h-20 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </Field>
      </div>
    )
  }
  if (type === "sms") {
    const { sms, setSms } = props
    return (
      <div className="flex flex-col gap-3">
        <Field label="Phone number"><Input value={sms.number} onChange={(e: any) => setSms({ ...sms, number: e.target.value })} placeholder="+1234567890" /></Field>
        <Field label="Message"><Input value={sms.message} onChange={(e: any) => setSms({ ...sms, message: e.target.value })} /></Field>
      </div>
    )
  }
  if (type === "phone") {
    return (
      <Field label="Phone number">
        <Input value={props.phone} onChange={(e: any) => props.setPhone(e.target.value)} placeholder="+1234567890" />
      </Field>
    )
  }
  // batch
  return (
    <Field label={`Batch — one entry per line${props.batchCount ? ` (${props.batchCount})` : ""}`}>
      <textarea
        value={props.batch}
        onChange={(e) => props.setBatch(e.target.value)}
        placeholder={"https://example.com/1\nhttps://example.com/2\nAny text line"}
        className="min-h-40 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </Field>
  )
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground/80">{label}</span>
      {children}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

function Toggle({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-md border px-2.5 py-1 text-sm transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border text-muted-foreground hover:bg-foreground/[0.04]",
      )}
    >
      {children}
    </button>
  )
}

function ColorField({ label, value, onChange, presets }: { label: string; value: string; onChange: (v: string) => void; presets: string[] }) {
  return (
    <Field label={label}>
      <div className="flex flex-wrap items-center gap-1.5">
        {presets.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={c}
            className={cn(
              "size-6 rounded-md border ring-offset-2 ring-offset-background transition-shadow",
              value.toLowerCase() === c.toLowerCase() ? "ring-2 ring-primary" : "border-border/60",
            )}
            style={{ backgroundColor: c }}
          />
        ))}
        <label className="flex items-center gap-1.5 rounded-md border border-border/60 px-2 py-1">
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="size-5 cursor-pointer rounded bg-transparent" />
          <span className="font-mono text-[11px] text-muted-foreground">{value}</span>
        </label>
      </div>
    </Field>
  )
}
