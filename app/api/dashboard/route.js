import { promises as fs } from "node:fs"
import path from "node:path"

import { listJobs } from "@/lib/job-runner"
import { datasetStats, experimentSummary } from "@/lib/pipeline"
import { reviewStats } from "@/lib/review-service"

export async function GET() {
  const [dataset, review, experiments, jobs] = await Promise.all([
    datasetStats(),
    reviewStats().catch(() => null),
    experimentSummary(),
    listJobs(),
  ])
  let models = []
  try {
    models = (await fs.readdir(path.join(process.cwd(), "models"), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name)
  } catch {}
  return Response.json(
    { dataset, review, experiments, models, jobs: jobs.slice(0, 5) },
    { headers: { "cache-control": "no-store" } },
  )
}
