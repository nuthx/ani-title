import { promises as fs } from "node:fs"
import path from "node:path"

const root = process.cwd()
const MODEL_ORDER = ["joint", "crf-lr", "crf-svm"]

async function count(file) {
  return (await fs.readFile(path.join(root, file), "utf8")).trim().split("\n").length
}

async function readModels(metrics) {
  const modelsDir = path.join(root, "models")
  let entries = []
  try {
    entries = await fs.readdir(modelsDir, { withFileTypes: true })
  } catch {
    return []
  }

  const dirs = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort((a, b) => {
      const ia = MODEL_ORDER.indexOf(a)
      const ib = MODEL_ORDER.indexOf(b)
      if (ia === -1 && ib === -1) return a.localeCompare(b)
      if (ia === -1) return 1
      if (ib === -1) return -1
      return ia - ib
    })

  const models = []
  for (const dir of dirs) {
    const dirPath = path.join(modelsDir, dir)
    try {
      const meta = JSON.parse(await fs.readFile(path.join(dirPath, "meta.json"), "utf8"))
      const fileNames = Object.values(meta.files || {})
      const files = await Promise.all(
        fileNames.map(async (name) => {
          const stat = await fs.stat(path.join(dirPath, name))
          return { name, size: stat.size }
        }),
      )
      models.push({
        ...meta,
        files,
        metrics: meta.metrics ?? metrics[meta.id] ?? null,
      })
    } catch {
      // Ignore directories without valid meta.json
    }
  }
  return models
}

export async function GET() {
  const [train, test] = await Promise.all([count("datasets/train.jsonl"), count("datasets/test.jsonl")])
  let metrics = {}
  try {
    metrics = JSON.parse(await fs.readFile(path.join(root, "experiments/metrics.json"), "utf8"))
  } catch {}
  const models = await readModels(metrics)
  return Response.json({ train, test, metrics, models })
}
