import { createFileRoute } from "@tanstack/react-router"
import { TransferHub } from "@/components/transfer-hub"

export const Route = createFileRoute("/transfer")({
  component: TransferHub,
})
