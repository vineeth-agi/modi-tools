import { createFileRoute } from "@tanstack/react-router"
import { app } from "@/server/voyage-api"

export const Route = createFileRoute("/api/embed")({
  server: { handlers: { ANY: ({ request }) => app.fetch(request) } },
})
