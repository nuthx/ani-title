import { getDetail } from "@/lib/review-store"

export async function GET(_request, { params }) {
  const { id } = await params
  return Response.json(await getDetail(id), { headers: { "cache-control": "no-store" } })
}
