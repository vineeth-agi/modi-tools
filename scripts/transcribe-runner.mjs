// Standalone Whisper runner. Executed as a child process so @xenova/transformers
// + onnxruntime never enter the Vite/Nitro server graph (bundling them breaks
// production builds).
//
// Usage: node scripts/transcribe-runner.mjs <wavPath>
// Prints one JSON line: {"ok":true,"text":"..."} or {"ok":false,"error":"..."}
import fs from "node:fs/promises"
import * as wavefileModule from "wavefile"
import { pipeline } from "@xenova/transformers"

const wavPath = process.argv[2]

/** @type {Promise<any> | null} */
let transcriberPromise = null

function resolveWaveFile() {
  const mod = wavefileModule
  return mod.WaveFile || mod.default?.WaveFile || mod.default
}

async function getTranscriber() {
  if (!transcriberPromise) {
    transcriberPromise = pipeline("automatic-speech-recognition", "Xenova/whisper-small")
  }
  return transcriberPromise
}

async function transcribe(filePath) {
  const WaveFile = resolveWaveFile()
  if (!WaveFile) throw new Error("wavefile: WaveFile export not found")

  const buffer = await fs.readFile(filePath)
  const wav = new WaveFile(buffer)
  wav.toBitDepth("32f")
  wav.toSampleRate(16000)

  let audioData = wav.getSamples()
  if (Array.isArray(audioData)) audioData = audioData[0]

  const float32Array = new Float32Array(audioData)
  const transcriber = await getTranscriber()
  const output = await transcriber(float32Array, {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: true,
  })
  return output?.text || ""
}

async function main() {
  if (!wavPath) {
    process.stdout.write(JSON.stringify({ ok: false, error: "missing wav path" }))
    return
  }
  try {
    const text = await transcribe(wavPath)
    process.stdout.write(JSON.stringify({ ok: true, text }))
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: String(e?.message || e) }))
  }
}

main()
