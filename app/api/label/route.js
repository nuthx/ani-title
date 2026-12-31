import { startJob } from "@/lib/job-runner"

export async function POST(request) {
  const body = await request.json().catch(() => ({}))
  return Response.json(await startJob("label", body), { status: 202 })
}
