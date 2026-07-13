import { createFileRoute } from "@tanstack/react-router"
import { app } from "@/server/media-api"

export const Route = createFileRoute("/api/media/progress")({
  server: { handlers: { ANY: ({ request }) => app.fetch(request) } },
})
