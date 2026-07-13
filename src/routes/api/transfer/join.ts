import { createFileRoute } from "@tanstack/react-router"
import { app } from "@/server/transfer-api"

export const Route = createFileRoute("/api/transfer/join")({
  server: { handlers: { ANY: ({ request }) => app.fetch(request) } },
})
