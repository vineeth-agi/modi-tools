import { createFileRoute } from "@tanstack/react-router"
import { PdfToolEditor } from "@/components/editor/pdf-tool-editor"

export const Route = createFileRoute("/pdf_/$slug")({
  component: RouteComponent,
})

function RouteComponent() {
  const { slug } = Route.useParams()
  return <PdfToolEditor slug={slug} />
}
