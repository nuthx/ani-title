import { startJob } from "@/lib/job-runner"
import { cleanPreview } from "@/lib/pipeline"

export async function GET() {
  return Response.json(await cleanPreview(), { headers: { "cache-control": "no-store" } })
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}))
  return Response.json(await startJob(body.mode === "ai" ? "clean" : "clean-preview", body), { status: 202 })
}
