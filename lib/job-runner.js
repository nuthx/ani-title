import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"

import { runAiLabel } from "./ai-label.js"
import { assertAllExternalModelsReady, updateExternalModels } from "./external-models.js"
import { auditDataset, cleanPreview } from "./pipeline.js"
import { spawnPython } from "./python.js"

const root = process.cwd()
const jobsFile = path.join(root, "experiments", "web", "jobs.json")
const activeIds = new Set()
let writeQueue = Promise.resolve()
let reconciled = false

async function readJobs() {
  let jobs = []
  try {
    jobs = JSON.parse(await fs.readFile(jobsFile, "utf8"))
  } catch (error) {
    if (error.code === "ENOENT") return []
    throw error
  }
  if (!reconciled) {
    reconciled = true
    let dirty = false
    for (const job of jobs) {
      if ((job.status === "running" || job.status === "queued") && !activeIds.has(job.id)) {
        job.status = "failed"
        job.error = "服务已重启，之前的任务已中断"
        job.updatedAt = new Date().toISOString()
        dirty = true
      }
    }
    if (dirty) await writeJobs(jobs)
  }
  return jobs
}

async function writeJobs(jobs) {
  await fs.mkdir(path.dirname(jobsFile), { recursive: true })
  const temp = `${jobsFile}.tmp`
  await fs.writeFile(temp, `${JSON.stringify(jobs.slice(-100), null, 2)}\n`)
  await fs.rename(temp, jobsFile)
}

async function updateJob(id, patch) {
  writeQueue = writeQueue.then(async () => {
    const jobs = await readJobs()
    const index = jobs.findIndex((job) => job.id === id)
    if (index >= 0) jobs[index] = { ...jobs[index], ...patch, updatedAt: new Date().toISOString() }
    await writeJobs(jobs)
  })
  return writeQueue
}

function pythonArgs(type) {
  const scripts = {
    train: ["scripts/evaluate_v1.py", "--train"],
    evaluate: ["scripts/evaluate_v1.py", "--score"],
    clean: ["scripts/clean_multi.py", "review", "--no-apply"],
    "external-train-preds": ["scripts/compare_external.py", "--train", "--all"],
    "external-benchmark": ["scripts/compare_external.py", "--all"],
  }
  return scripts[type]
}

async function executeJob(job) {
  activeIds.add(job.id)
  await updateJob(job.id, { status: "running", startedAt: new Date().toISOString(), progress: 5 })
  try {
    if (job.type === "audit") {
      const result = await auditDataset()
      await updateJob(job.id, { status: "succeeded", progress: 100, result })
      return
    }
    if (job.type === "clean-preview") {
      const result = await cleanPreview()
      await updateJob(job.id, { status: "succeeded", progress: 100, result })
      return
    }
    if (job.type === "label") {
      const result = await runAiLabel(job.params, (patch) => updateJob(job.id, patch))
      await updateJob(job.id, { status: "succeeded", progress: 100, result })
      return
    }
    if (job.type === "external-update") {
      const result = await updateExternalModels(job.params, (patch) => updateJob(job.id, patch))
      await updateJob(job.id, { status: "succeeded", progress: 100, result })
      return
    }
    if (job.type === "external-train-preds" || job.type === "external-benchmark") {
      await assertAllExternalModelsReady()
    }

    const args = pythonArgs(job.type)
    if (!args) throw new Error(`未知任务类型: ${job.type}`)
    const child = spawnPython(args)
    let output = ""
    let error = ""
    child.stdout.on("data", (chunk) => {
      output += chunk.toString()
      updateJob(job.id, {
        log: output.slice(-12000),
        progress: Math.min(95, 10 + output.split("\n").filter(Boolean).length),
      })
    })
    child.stderr.on("data", (chunk) => {
      error += chunk.toString()
      updateJob(job.id, { error: error.slice(-6000) })
    })
    await new Promise((resolve, reject) => {
      child.on("error", reject)
      child.on("close", (code) =>
        code ? reject(new Error(error || output || `Python 进程退出码 ${code}`)) : resolve(),
      )
    })
    await updateJob(job.id, { status: "succeeded", progress: 100, log: output.slice(-12000), result: { output } })
  } catch (error) {
    await updateJob(job.id, { status: "failed", progress: 100, error: error.message })
  } finally {
    activeIds.delete(job.id)
  }
}

export async function listJobs() {
  return (await readJobs()).reverse()
}

export async function getJob(id) {
  return (await readJobs()).find((job) => job.id === id) || null
}

export async function startJob(type, params = {}) {
  const job = {
    id: randomUUID(),
    type,
    params,
    status: "queued",
    progress: 0,
    createdAt: new Date().toISOString(),
  }
  writeQueue = writeQueue.then(async () => {
    const jobs = await readJobs()
    jobs.push(job)
    await writeJobs(jobs)
  })
  await writeQueue
  void executeJob(job)
  return job
}
