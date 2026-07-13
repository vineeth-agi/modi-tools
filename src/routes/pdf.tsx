import { createFileRoute } from "@tanstack/react-router"
import { PdfHub } from "@/components/pdf-hub"

export const Route = createFileRoute("/pdf")({
  component: PdfHub,
})