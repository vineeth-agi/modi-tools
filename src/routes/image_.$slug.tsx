import { createFileRoute } from "@tanstack/react-router"
import { ImageToolEditor } from "@/components/editor/image-tool-editor"

export const Route = createFileRoute("/image_/$slug")({
  component: RouteComponent,
})

function RouteComponent() {
  const { slug } = Route.useParams()
  return <ImageToolEditor slug={slug} />
}
