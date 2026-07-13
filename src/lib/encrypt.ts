// Client-side PDF password protection using QPDF compiled to WASM.
// Runs entirely in the browser via an in-memory virtual filesystem — the file
// is never uploaded anywhere.
import type { OutFile } from "./pdf-engine"

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "")
}

let modulePromise: Promise<any> | null = null

async function loadQpdf() {
  if (!modulePromise) {
    modulePromise = (async () => {
      const createModule = (await import("@neslinesli93/qpdf-wasm")).default
      const wasmUrl = (await import("@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url")).default
      return createModule({
        locateFile: () => wasmUrl,
        // Silence emscripten's default stdout/stderr.
        print: () => {},
        printErr: () => {},
      } as any)
    })()
  }
  return modulePromise
}

// Encrypt with AES-256. userPassword opens the document; ownerPassword (defaults
// to the same) controls permissions.
export async function protectPdf(
  file: File,
  userPassword: string,
  ownerPassword?: string,
): Promise<OutFile> {
  if (!userPassword) throw new Error("Enter a password.")
  const qpdf = await loadQpdf()
  const input = "/in.pdf"
  const output = "/out.pdf"
  const bytes = new Uint8Array(await file.arrayBuffer())
  qpdf.FS.writeFile(input, bytes)

  const owner = ownerPassword || userPassword
  // qpdf --encrypt user owner 256 -- in.pdf out.pdf
  const code = qpdf.callMain([
    "--encrypt",
    userPassword,
    owner,
    "256",
    "--",
    input,
    output,
  ])
  if (code && code !== 0 && code !== 3) {
    // qpdf returns 3 for warnings (non-fatal). Anything else is a real failure.
    throw new Error(`Encryption failed (qpdf exit ${code}).`)
  }
  const out = qpdf.FS.readFile(output)
  try {
    qpdf.FS.unlink(input)
    qpdf.FS.unlink(output)
  } catch {
    /* ignore cleanup */
  }
  return {
    name: `${baseName(file.name)}-protected.pdf`,
    bytes: new Uint8Array(out),
    type: "application/pdf",
  }
}
