import { createFileRoute } from "@tanstack/react-router"
import { Hono } from "hono"

// Lightweight health endpoint. All PDF/AI work is client-side; this just
// confirms the server is up.
const app = new Hono()
app.get("/api/health", (c) => c.json({ status: "ok" }))

export const Route = createFileRoute("/api/health")({
  server: { handlers: { ANY: ({ request }) => app.fetch(request) } },
})
