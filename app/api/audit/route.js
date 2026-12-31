import { startJob } from "@/lib/job-runner"
import { auditDataset } from "@/lib/pipeline"

export async function GET() {
  return Response.json(await auditDataset(), { headers: { "cache-control": "no-store" } })
}

export async function POST() {
  return Response.json(await startJob("audit"), { status: 202 })
}
