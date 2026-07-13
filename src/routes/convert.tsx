import { createFileRoute } from "@tanstack/react-router"
import { ConverterStudio } from "@/components/converter-studio"

export const Route = createFileRoute("/convert")({
  component: ConverterStudio,
})
