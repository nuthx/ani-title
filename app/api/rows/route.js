import { getRows } from "@/lib/review-store"
export async function GET() {
  return Response.json(await getRows(), { headers: { "cache-control": "no-store" } })
}
