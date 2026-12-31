import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"

import { readJsonl } from "@/lib/pipeline"

const root = process.cwd()
const candidatesFile = path.join(root, "experiments", "web", "candidates.jsonl")

export async function GET() {
  const rows = await readJsonl(candidatesFile)
  return Response.json(
    { total: rows.length, file: "experiments/web/candidates.jsonl" },
    { headers: { "cache-control": "no-store" } },
  )
}

export async function POST(request) {
  const { text = "", source = "train" } = await request.json().catch(() => ({}))
  const lines = String(text)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
  if (!lines.length) {
    return Response.json({ error: "请先粘贴发布名" }, { status: 400 })
  }

  const existing = await readJsonl(candidatesFile)
  const seen = new Set(existing.map((row) => row.text))
  const stamp = new Date().toISOString()
  const added = []

  for (const line of lines) {
    if (seen.has(line)) continue
    seen.add(line)
    added.push({ id: `cand-${randomUUID().slice(0, 8)}`, text: line, source, createdAt: stamp })
  }

  if (added.length) {
    await fs.mkdir(path.dirname(candidatesFile), { recursive: true })
    await fs.appendFile(candidatesFile, added.map((row) => `${JSON.stringify(row)}\n`).join(""))
  }

  return Response.json({
    added: added.length,
    skipped: lines.length - added.length,
    total: existing.length + added.length,
    file: "experiments/web/candidates.jsonl",
  })
}
