import { getExternalStatus } from "@/lib/external-models"

export async function GET() {
  return Response.json(await getExternalStatus(), { headers: { "cache-control": "no-store" } })
}
