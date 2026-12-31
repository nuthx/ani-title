import { assertAllExternalModelsReady } from "@/lib/external-models"
import { listJobs, startJob } from "@/lib/job-runner"

const ALLOWED_TYPES = new Set([
  "audit",
  "clean-preview",
  "clean",
  "label",
  "train",
  "evaluate",
  "external-update",
  "external-train-preds",
  "external-benchmark",
])

export async function GET() {
  return Response.json({ jobs: await listJobs() }, { headers: { "cache-control": "no-store" } })
}

export async function POST(request) {
  const { type, params } = await request.json()
  if (!ALLOWED_TYPES.has(type)) {
    return Response.json({ error: "不支持的任务类型" }, { status: 400 })
  }
  if (type === "external-train-preds" || type === "external-benchmark") {
    try {
      await assertAllExternalModelsReady()
    } catch (error) {
      return Response.json({ error: error.message }, { status: 400 })
    }
  }
  return Response.json(await startJob(type, params), { status: 202 })
}
