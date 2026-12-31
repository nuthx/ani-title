import { spawnPython } from "@/lib/python"

const VALID_MODELS = new Set(["joint", "crf-lr", "crf-svm"])

export async function POST(request) {
  const { text, model } = await request.json()
  if (!text?.trim()) return Response.json({ error: "请输入发布名" }, { status: 400 })
  if (model && model !== "all" && !VALID_MODELS.has(model)) {
    return Response.json({ error: `不支持的模型: ${model}` }, { status: 400 })
  }

  const args = ["scripts/predict.py"]
  if (model && model !== "all") args.push("--model", model)
  args.push(text)

  return new Promise((resolve) => {
    const child = spawnPython(args)
    let output = "",
      error = ""
    child.stdout.on("data", (data) => {
      output += data
    })
    child.stderr.on("data", (data) => {
      error += data
    })
    child.on("close", (code) => {
      if (code) resolve(Response.json({ error: error || "模型推理失败" }, { status: 500 }))
      else resolve(Response.json({ result: JSON.parse(output) }))
    })
  })
}
