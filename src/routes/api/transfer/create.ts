import { createFileRoute } from "@tanstack/react-router"
import { app } from "@/server/transfer-api"

export const Route = createFileRoute("/api/transfer/create")({
  server: { handlers: { ANY: ({ request }) => app.fetch(request) } },
})
