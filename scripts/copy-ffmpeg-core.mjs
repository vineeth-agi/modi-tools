// Copy ffmpeg.wasm core into public/ so the browser converter can load it
// without committing the ~30 MB .wasm binary to git.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const destDir = path.join(root, "public", "ffmpeg")

const candidates = [
  path.join(root, "node_modules", "@ffmpeg", "core", "dist", "umd"),
  path.join(root, "node_modules", "@ffmpeg", "core", "dist", "esm"),
]

const srcDir = candidates.find((d) => fs.existsSync(path.join(d, "ffmpeg-core.wasm")))
if (!srcDir) {
  console.warn("[copy-ffmpeg-core] @ffmpeg/core not found — skip (run npm install first)")
  process.exit(0)
}

fs.mkdirSync(destDir, { recursive: true })

for (const name of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) {
  const from = path.join(srcDir, name)
  const to = path.join(destDir, name)
  if (!fs.existsSync(from)) {
    console.warn(`[copy-ffmpeg-core] missing ${name} in ${srcDir}`)
    continue
  }
  fs.copyFileSync(from, to)
  const mb = (fs.statSync(to).size / (1024 * 1024)).toFixed(1)
  console.log(`[copy-ffmpeg-core] ${name} (${mb} MB) -> public/ffmpeg/`)
}
