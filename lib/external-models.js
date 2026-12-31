import { spawn } from "node:child_process"
import { promises as fs } from "node:fs"
import path from "node:path"

const root = process.cwd()
const HF_BASE = (process.env.HF_ENDPOINT || "https://huggingface.co").replace(/\/+$/, "")

export const EXTERNAL_MODELS = [
  {
    id: "atttc",
    name: "AT TTC",
    dir: "external/atttc",
    repo: "sheey/atttc-distilbert-mikan-nyaa-39k",
    runtime: "ONNX",
    predKeys: ["att-season", "att"],
    files: [
      { remote: "config.json", local: "config.json" },
      { remote: "tokenizer.json", local: "tokenizer.json" },
      { remote: "model-int8.onnx", local: "model-int8.onnx" },
    ],
  },
  {
    id: "anifilebert",
    name: "AniFileBERT",
    dir: "external/anifilebert",
    repo: "ModerRAS/AniFileBERT",
    runtime: "ONNX",
    predKeys: ["ani"],
    files: [
      { remote: "config.json", local: "config.json" },
      { remote: "vocab.json", local: "vocab.json" },
      { remote: "exports/anime_filename_parser.onnx", local: "anime_filename_parser.onnx" },
    ],
  },
  {
    id: "bgm-tagger-bilstm",
    name: "BGM Tagger",
    dir: "external/bgm-tagger-bilstm",
    repo: "jiangzhexin/bgm-tagger-bilstm",
    runtime: "PyTorch",
    predKeys: ["bgm"],
    files: [
      { remote: "config.json", local: "config.json" },
      { remote: "model.safetensors", local: "model.safetensors" },
    ],
  },
]

const TRAIN_PRED_NAMES = ["ani", "att-season", "bgm"]

async function statOrNull(filePath) {
  try {
    return await fs.stat(filePath)
  } catch (error) {
    if (error.code === "ENOENT") return null
    throw error
  }
}

async function readJsonOrNull(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"))
  } catch (error) {
    if (error.code === "ENOENT") return null
    throw error
  }
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function runCurlText(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("curl", args, { cwd: root })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString()
    })
    child.on("error", reject)
    child.on("close", (code) => {
      if (code) reject(new Error(stderr.trim() || `curl 退出码 ${code}`))
      else resolve(stdout)
    })
  })
}

async function fetchLatestMeta(repo) {
  const raw = await runCurlText([
    "-fsSL",
    "--connect-timeout",
    "20",
    "--max-time",
    "30",
    "-H",
    "accept: application/json",
    `${HF_BASE}/api/models/${repo}?blobs=true`,
  ])
  const data = JSON.parse(raw)
  if (!data.sha) {
    throw new Error(`无法获取 ${repo} 的最新 commit SHA`)
  }
  const sizes = new Map()
  for (const sibling of data.siblings || []) {
    if (sibling.rfilename && Number.isFinite(sibling.size)) {
      sizes.set(sibling.rfilename, sibling.size)
    }
  }
  return { sha: data.sha, sizes }
}

async function downloadFileWithCurl(url, destPath, expectedBytes, onTick) {
  const partPath = `${destPath}.part`
  const args = [
    "-fsSL",
    "--retry",
    "2",
    "--connect-timeout",
    "20",
    "--speed-limit",
    "10240",
    "--speed-time",
    "30",
    "-C",
    "-",
    url,
    "-o",
    partPath,
  ]

  await new Promise((resolve, reject) => {
    const child = spawn("curl", args, { cwd: root })
    let stderr = ""
    const timer = setInterval(async () => {
      const st = await statOrNull(partPath)
      if (st && onTick) {
        onTick(st.size, expectedBytes || 0)
      }
    }, 1000)

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString()
    })
    child.on("error", (err) => {
      clearInterval(timer)
      reject(err)
    })
    child.on("close", (code) => {
      clearInterval(timer)
      if (code) reject(new Error(stderr.trim() || `下载失败 (curl 退出码 ${code})`))
      else resolve()
    })
  })

  const st = await statOrNull(partPath)
  if (!st || st.size === 0) {
    throw new Error(`下载的文件为空: ${path.basename(destPath)}`)
  }
  await fs.rename(partPath, destPath)
}

export async function getExternalStatus() {
  const models = await Promise.all(
    EXTERNAL_MODELS.map(async (model) => {
      const modelDir = path.join(root, model.dir)
      const source = await readJsonOrNull(path.join(modelDir, "source.json"))
      const fileStats = await Promise.all(
        model.files.map(async (file) => {
          const st = await statOrNull(path.join(modelDir, file.local))
          return { name: file.local, exists: Boolean(st && st.size > 0), size: st?.size || 0, mtime: st?.mtime || null }
        }),
      )
      const ready = fileStats.every((file) => file.exists)
      const totalBytes = fileStats.reduce((sum, file) => sum + file.size, 0)
      const latestMtime = fileStats
        .map((file) => file.mtime?.getTime() || 0)
        .reduce((max, current) => Math.max(max, current), 0)

      return {
        id: model.id,
        name: model.name,
        repo: model.repo,
        dir: model.dir,
        runtime: model.runtime,
        ready,
        totalBytes,
        sha: source?.sha || null,
        updatedAt: source?.updatedAt || (latestMtime ? new Date(latestMtime).toISOString() : null),
        files: fileStats.map(({ name, exists, size }) => ({ name, exists, size })),
      }
    }),
  )

  const trainPreds = await Promise.all(
    TRAIN_PRED_NAMES.map(async (name) => {
      const st = await statOrNull(path.join(root, "experiments/train_preds", `${name}.pred.json`))
      return {
        name,
        ready: Boolean(st && st.size > 0),
        size: st?.size || 0,
        updatedAt: st ? st.mtime.toISOString() : null,
      }
    }),
  )

  const rawBenchmark = await readJsonOrNull(path.join(root, "experiments/benchmark/results/metrics.json"))
  let benchmark = null
  if (rawBenchmark) {
    const entries = Object.entries(rawBenchmark).filter(([key]) => key !== "zan")
    benchmark = Object.fromEntries(entries)
  }

  return { models, trainPreds, benchmark }
}

export async function assertAllExternalModelsReady() {
  const { models } = await getExternalStatus()
  const missing = models.filter((model) => !model.ready)
  if (missing.length) {
    throw new Error(`请先下载全部 3 个外部模型，当前缺少：${missing.map((m) => m.name).join("、")}`)
  }
}

export async function updateExternalModels({ modelId } = {}, onProgress) {
  const targets = modelId ? EXTERNAL_MODELS.filter((model) => model.id === modelId) : EXTERNAL_MODELS
  if (!targets.length) {
    throw new Error(`未知外部模型: ${modelId}`)
  }

  const logs = []
  const summary = []
  const pushLog = async (line, progress) => {
    logs.push(line)
    if (onProgress) {
      await onProgress({ log: logs.join("\n"), progress })
    }
  }
  const replaceLastLog = async (line, progress) => {
    if (logs.length) logs[logs.length - 1] = line
    else logs.push(line)
    if (onProgress) {
      await onProgress({ log: logs.join("\n"), progress })
    }
  }

  for (let index = 0; index < targets.length; index += 1) {
    const model = targets[index]
    const sliceStart = Math.round((index / targets.length) * 90) + 5
    const sliceSpan = Math.max(10, Math.round(90 / targets.length))
    const modelDir = path.join(root, model.dir)
    await fs.mkdir(modelDir, { recursive: true })

    await pushLog(`[${model.name}] 检查最新版本 (${model.repo})...`, sliceStart)
    const { sha: latestSha, sizes } = await fetchLatestMeta(model.repo)
    const sourcePath = path.join(modelDir, "source.json")
    const localSource = await readJsonOrNull(sourcePath)
    const fileChecks = await Promise.all(
      model.files.map(async (file) => {
        const st = await statOrNull(path.join(modelDir, file.local))
        return Boolean(st && st.size > 0)
      }),
    )
    const allPresent = fileChecks.every(Boolean)

    if (allPresent && localSource?.sha === latestSha) {
      await pushLog(`[${model.name}] 已是最新版本 (${latestSha.slice(0, 8)})，跳过下载`, sliceStart + sliceSpan - 2)
      summary.push({ id: model.id, name: model.name, status: "up-to-date", sha: latestSha })
      continue
    }

    for (let fileIndex = 0; fileIndex < model.files.length; fileIndex += 1) {
      const file = model.files[fileIndex]
      const url = `${HF_BASE}/${model.repo}/resolve/${latestSha}/${file.remote}`
      const destPath = path.join(modelDir, file.local)
      const expectedBytes = sizes.get(file.remote) || 0
      const fileStart = sliceStart + Math.round((fileIndex / model.files.length) * (sliceSpan - 4))
      const fileSpan = Math.max(2, Math.round((sliceSpan - 4) / model.files.length))

      await pushLog(`[${model.name}] 下载 ${file.local}...`, fileStart)
      await downloadFileWithCurl(url, destPath, expectedBytes, (loaded, total) => {
        const ratio = total > 0 ? Math.min(1, loaded / total) : 0
        const pct = total > 0 ? ` (${Math.round(ratio * 100)}%)` : ""
        const detail = total > 0 ? `${formatMB(loaded)} / ${formatMB(total)}${pct}` : formatMB(loaded)
        const progress = Math.min(99, fileStart + Math.round(ratio * fileSpan))
        void replaceLastLog(`[${model.name}] 下载 ${file.local}... ${detail}`, progress)
      })
      const finalStat = await statOrNull(destPath)
      await replaceLastLog(
        `[${model.name}] 已完成 ${file.local} (${formatMB(finalStat?.size || 0)})`,
        Math.min(99, fileStart + fileSpan),
      )
    }

    const updatedAt = new Date().toISOString()
    await fs.writeFile(sourcePath, `${JSON.stringify({ repo: model.repo, sha: latestSha, updatedAt }, null, 2)}\n`)
    await pushLog(`[${model.name}] 更新完成 (${latestSha.slice(0, 8)})`, Math.min(99, sliceStart + sliceSpan - 1))
    summary.push({ id: model.id, name: model.name, status: "updated", sha: latestSha })
  }

  return { models: summary }
}
