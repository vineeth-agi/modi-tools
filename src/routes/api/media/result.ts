import { createFileRoute } from "@tanstack/react-router"
import { app } from "@/server/media-api"

export const Route = createFileRoute("/api/media/result")({
  server: { handlers: { ANY: ({ request }) => app.fetch(request) } },
})
