import { createFileRoute } from "@tanstack/react-router"
import { ImageHub } from "@/components/image-hub"

export const Route = createFileRoute("/image")({
  component: ImageHub,
})
