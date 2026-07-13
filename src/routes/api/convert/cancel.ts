import { createFileRoute } from "@tanstack/react-router"
import { app } from "@/server/convert-api"

export const Route = createFileRoute("/api/convert/cancel")({
  server: { handlers: { ANY: ({ request }) => app.fetch(request) } },
})
