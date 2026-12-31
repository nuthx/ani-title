import { getJob } from "@/lib/job-runner"

export async function GET(_request, { params }) {
  const { id } = await params
  const job = await getJob(id)
  return job
    ? Response.json(job, { headers: { "cache-control": "no-store" } })
    : Response.json({ error: "任务不存在" }, { status: 404 })
}
