// Speech-to-text via Whisper (Xenova/transformers), run in a child Node process.
// Same pattern as social-engine / social-runner: heavy ML deps must stay out of
// the Vite/Nitro bundle or production builds fail.
import { spawn } from "node:child_process"
import path from "node:path"

const TRANSCRIBE_TIMEOUT_MS = 10 * 60 * 1000 // model download + long audio

export async function transcribeAudio(wavFilePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const script = path.join(process.cwd(), "scripts", "transcribe-runner.mjs")
    const p = spawn(process.execPath, [script, wavFilePath], {
      windowsHide: true,
      env: { ...process.env },
    })

    let stdout = ""
    let stderr = ""
    const timer = setTimeout(() => {
      p.kill()
      reject(new Error("Transcription timed out"))
    }, TRANSCRIBE_TIMEOUT_MS)

    p.stdout.on("data", (d) => {
      stdout += d.toString()
    })
    p.stderr.on("data", (d) => {
      stderr += d.toString()
    })
    p.on("error", (e) => {
      clearTimeout(timer)
      reject(e)
    })
    p.on("close", (code) => {
      clearTimeout(timer)
      try {
        const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop() || ""
        const parsed = JSON.parse(line)
        if (parsed.ok) resolve(String(parsed.text || ""))
        else reject(new Error(parsed.error || "Transcription failed"))
      } catch {
        reject(
          new Error(
            `Transcription failed (exit ${code}): ${(stderr || stdout).slice(0, 300) || "no output"}`,
          ),
        )
      }
    })
  })
}
