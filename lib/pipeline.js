import { promises as fs } from "node:fs"
import path from "node:path"

const root = process.cwd()
const datasetsDir = path.join(root, "datasets")
const experimentsDir = path.join(root, "experiments")

export async function readJsonl(file) {
  try {
    const content = await fs.readFile(file, "utf8")
    return content
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  } catch (error) {
    if (error.code === "ENOENT") return []
    throw error
  }
}

export async function datasetStats() {
  const [train, test] = await Promise.all([
    readJsonl(path.join(datasetsDir, "train.jsonl")),
    readJsonl(path.join(datasetsDir, "test.jsonl")),
  ])
  return {
    train: train.length,
    test: test.length,
    titles: [...train, ...test].reduce((sum, row) => sum + (row.titles?.length || 0), 0),
    languages: [...train, ...test].reduce((counts, row) => {
      for (const title of row.titles || []) counts[title.lang] = (counts[title.lang] || 0) + 1
      return counts
    }, {}),
  }
}

function normalized(value) {
  return value.normalize("NFKC").toLowerCase()
}

function aliasKey(value) {
  return normalized(value)
    .replace(/\b(?:[a-f0-9]{8}|\d{3,4}p|\d+x\d+|[xh]\.?26[45]|hevc|flac|aac)\b/g, " ")
    .replace(/[^\p{L}\p{N}_]+/gu, "")
}

export function auditRows(train, test) {
  const rows = [...train, ...test]
  const ids = new Set()
  const texts = new Set()
  const aliases = new Map()
  const flags = []

  for (const row of rows) {
    if (ids.has(row.id)) flags.push({ id: row.id, flag: "duplicate_id" })
    ids.add(row.id)
    if (texts.has(row.text)) flags.push({ id: row.id, flag: "duplicate_text" })
    texts.add(row.text)
    for (const title of row.titles || []) {
      const key = aliasKey(title.value)
      if (key) aliases.set(key, [...(aliases.get(key) || []), { id: row.id, lang: title.lang, value: title.value }])
      if (/[ぁ-ゖァ-ヺ]/.test(title.value) && !["japanese", "unknown"].includes(title.lang)) {
        flags.push({ id: row.id, flag: "kana_language", value: title.value })
      }
      if (/\b(?:1080p|720p|2160p|x26[45]|hevc|flac|bdrip)\b/i.test(title.value)) {
        flags.push({ id: row.id, flag: "metadata_in_title", value: title.value })
      }
    }
  }

  const conflictingAliases = [...aliases.entries()]
    .filter(([, values]) => new Set(values.map((item) => item.lang)).size > 1)
    .map(([key, values]) => ({ key, values }))
  const trainKeys = new Set(
    train.flatMap((row) => (row.titles || []).map((title) => aliasKey(title.value)).filter(Boolean)),
  )
  const testOverlap = test.flatMap((row) =>
    (row.titles || [])
      .map((title) => ({ id: row.id, value: title.value, key: aliasKey(title.value) }))
      .filter((title) => title.key && trainKeys.has(title.key)),
  )

  return {
    rows: rows.length,
    train: train.length,
    test: test.length,
    duplicateIds: rows.length - ids.size,
    duplicateTexts: rows.length - texts.size,
    conflictingAliases: conflictingAliases.length,
    testOverlap: testOverlap.length,
    flags: flags.length,
    samples: flags.slice(0, 30),
    conflicts: conflictingAliases.slice(0, 20),
  }
}

export async function auditDataset() {
  const [train, test] = await Promise.all([
    readJsonl(path.join(datasetsDir, "train.jsonl")),
    readJsonl(path.join(datasetsDir, "test.jsonl")),
  ])
  const report = auditRows(train, test)
  await fs.mkdir(path.join(experimentsDir, "web"), { recursive: true })
  await fs.writeFile(path.join(experimentsDir, "web", "audit.json"), `${JSON.stringify(report, null, 2)}\n`)
  return report
}

export async function cleanPreview() {
  const [train, test] = await Promise.all([
    readJsonl(path.join(datasetsDir, "train.jsonl")),
    readJsonl(path.join(datasetsDir, "test.jsonl")),
  ])
  const report = auditRows(train, test)
  const suspicious = train.filter((row) =>
    (row.titles || []).some((title) => /\b(?:1080p|720p|hevc|flac|bdrip)\b/i.test(title.value)),
  )
  return {
    ...report,
    candidateChanges: suspicious.length,
    safeToReview: Math.max(0, report.flags - report.testOverlap),
    status: "preview",
  }
}

export async function experimentSummary() {
  const files = ["audit.json", "metrics.json", "clean_multi_verified/summary.json"]
  const result = {}
  for (const file of files) {
    try {
      result[file] = JSON.parse(await fs.readFile(path.join(experimentsDir, file), "utf8"))
    } catch {
      result[file] = null
    }
  }
  return result
}
