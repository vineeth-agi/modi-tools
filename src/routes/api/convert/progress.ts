import { createFileRoute } from "@tanstack/react-router"
import { app } from "@/server/convert-api"

export const Route = createFileRoute("/api/convert/progress")({
  server: { handlers: { ANY: ({ request }) => app.fetch(request) } },
})
