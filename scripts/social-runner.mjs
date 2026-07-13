// Standalone runner for the social media library, executed as a child process
// so it never gets bundled into the Vite/Nitro server graph.
// Usage: node scripts/social-runner.mjs <fnName> <url>
// Prints a JSON line: {"ok":true,"data":...} or {"ok":false,"error":"..."}
const [, , fnName, url] = process.argv

async function main() {
  if (!fnName || !url) {
    process.stdout.write(JSON.stringify({ ok: false, error: "missing args" }))
    return
  }
  try {
    const mod = await import("btch-downloader")
    const fn = mod[fnName] || mod.default?.[fnName]
    if (typeof fn !== "function") {
      process.stdout.write(JSON.stringify({ ok: false, error: `unknown fn ${fnName}` }))
      return
    }
    const data = await fn(url)
    process.stdout.write(JSON.stringify({ ok: true, data }))
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: String(e?.message || e) }))
  }
}

main()
