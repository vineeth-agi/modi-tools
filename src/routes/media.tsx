import { createFileRoute } from "@tanstack/react-router"
import { MediaHub } from "@/components/media-hub"

export const Route = createFileRoute("/media")({
  component: MediaHub,
})
