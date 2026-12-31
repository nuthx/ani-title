"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

import { AppHeader } from "@/components/app-header"
import { Icon } from "@/components/icon"
import { useToast } from "@/components/toast"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"

const emptyStats = { train: 0, test: 0, models: [], metrics: {} }
const LANG_LABELS = { latin: "latin", japanese: "日文", chinese: "中文", unknown: "其他" }
const DEFAULT_LABELS = {
  joint: "联合 CRF",
  "crf-lr": "CRF + 逻辑回归",
  "crf-svm": "CRF + 线性 SVM",
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

export default function TrainPage() {
  const [stats, setStats] = useState(emptyStats)
  const [text, setText] = useState("[Group] Anime Title - 01 [1080p]")
  const [selectedModel, setSelectedModel] = useState("all")
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    fetch("/api/stats", { cache: "no-store" })
      .then((r) => r.json())
      .then(setStats)
      .catch((err) => {
        toast(err.message, "error")
      })
  }, [toast])

  const modelMap = Object.fromEntries(stats.models.map((m) => [m.id, m]))
  const bestModel = stats.models.reduce((best, current) => {
    if (!current.metrics) return best
    if (!best?.metrics || current.metrics.exact > best.metrics.exact) return current
    return best
  }, null)

  async function predict(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await fetch("/api/predict", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, model: selectedModel }),
      })
      const data = await r.json()
      setResult(data.result ?? null)
      if (!r.ok || data.error) {
        toast(data.error || "推理失败", "error")
      } else {
        toast("标题提取完成", "success")
      }
    } catch (err) {
      toast(err.message, "error")
    } finally {
      setBusy(false)
    }
  }

  async function train() {
    setBusy(true)
    toast("已启动训练任务，正在后台训练全部 3 个模型…")
    try {
      const startRes = await fetch("/api/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "train" }),
      })
      const started = await startRes.json()
      if (!startRes.ok || !started.id) {
        toast(started.error || "训练任务启动失败", "error")
        return
      }
      while (true) {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        const poll = await fetch(`/api/jobs/${started.id}`, { cache: "no-store" })
        if (!poll.ok) continue
        const job = await poll.json()
        if (job.status === "succeeded") {
          toast(job.result?.output || job.log || "训练完成", "success")
          setStats(await fetch("/api/stats", { cache: "no-store" }).then((x) => x.json()))
          break
        }
        if (job.status === "failed") {
          toast(job.error || "训练失败", "error")
          break
        }
      }
    } catch (err) {
      toast(err.message, "error")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background lg:flex-row">
      <AppHeader />

      <main className="min-w-0 flex-1">
        <div className="mx-auto flex min-h-full max-w-screen-2xl flex-col gap-6 p-6 lg:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">训练与预测</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                动画发布名标题提取模型 · 本地训练、指标对比与在线推理
              </p>
            </div>
            <Button onClick={train} disabled={busy}>
              <Icon name="refresh" size={14} className={busy ? "animate-spin" : ""} />
              {busy ? "训练执行中…" : "重新训练"}
            </Button>
          </div>

          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="数据集与模型概览">
            <Card>
              <CardHeader>
                <CardDescription>训练集</CardDescription>
                <div className="text-2xl font-semibold tracking-tight tabular-nums">
                  {stats.train.toLocaleString("en-US")}
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground">条样本 · train.jsonl</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>测试集</CardDescription>
                <div className="text-2xl font-semibold tracking-tight tabular-nums">
                  {stats.test.toLocaleString("en-US")}
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground">条样本 · test.jsonl</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>最佳模型</CardDescription>
                <div className="text-2xl font-semibold tracking-tight">{bestModel ? bestModel.id : "—"}</div>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground">{bestModel ? bestModel.label : "等待训练"}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>可用模型</CardDescription>
                <div className="text-2xl font-semibold tracking-tight tabular-nums">{stats.models.length}</div>
              </CardHeader>
              <CardContent>
                <p className="truncate text-xs text-muted-foreground">
                  {stats.models.length ? stats.models.map((m) => m.id).join(" · ") : "个独立模型目录"}
                </p>
              </CardContent>
            </Card>
          </section>

          <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader className="border-b">
                <CardTitle>标题提取测试</CardTitle>
                <CardAction>
                  <Badge variant="secondary">本地 Python 推理</Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <form onSubmit={predict}>
                  <label htmlFor="release" className="mb-1.5 block text-sm font-medium">
                    输入动画发布名
                  </label>
                  <Textarea
                    id="release"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    rows={4}
                    spellCheck={false}
                    placeholder="粘贴一条动画发布名…"
                    className="mb-3"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2">
                      <label htmlFor="model-select" className="text-xs text-muted-foreground">
                        推理模型
                      </label>
                      <Select value={selectedModel} onValueChange={setSelectedModel} disabled={busy}>
                        <SelectTrigger id="model-select">
                          <SelectValue placeholder="请选择模型" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">全部对比（3 个模型）</SelectItem>
                          {stats.models.map((model) => (
                            <SelectItem key={model.id} value={model.id}>
                              {model.id} · {model.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button type="submit" disabled={busy}>
                      {busy ? "处理中…" : "提取动画名"}
                    </Button>
                  </div>
                </form>

                {result ? (
                  <div className="mt-4 border-t pt-4">
                    <div className="mb-2.5 text-xs text-muted-foreground">识别结果</div>
                    {Object.entries(result).map(([modelId, titles]) => (
                      <div
                        className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-2.5 border-t py-2.5 first-of-type:border-t-0"
                        key={modelId}
                      >
                        <div>
                          <span className="block text-sm font-semibold">{modelId}</span>
                          <span className="block text-xs text-muted-foreground">
                            {modelMap[modelId]?.label || DEFAULT_LABELS[modelId] || ""}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {titles.length ? (
                            titles.map(([title, lang], i) => (
                              <Badge variant="secondary" key={`${modelId}-${i}`}>
                                <span className="text-muted-foreground">{LANG_LABELS[lang] || lang}</span>
                                {title}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-sm text-muted-foreground">未识别到标题</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader className="border-b">
                <CardTitle>模型表现</CardTitle>
                <CardAction>
                  <Badge variant="secondary">测试集 Exact Match</Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <div className="divide-y">
                  {stats.models.map((model) => {
                    const metric = model.metrics
                    const pct = metric?.rows ? (metric.exact / metric.rows) * 100 : 0
                    return (
                      <div className="py-3.5 first:pt-0 last:pb-0" key={model.id}>
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-semibold">{model.id}</span>
                            <span className="text-xs text-muted-foreground">{model.label}</span>
                          </div>
                          {metric ? (
                            <span className="text-xs tabular-nums text-muted-foreground">
                              {metric.exact} / {metric.rows}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{model.description}</p>
                        {metric ? (
                          <div className="mt-2 flex items-center gap-3">
                            <strong className="min-w-16 text-xl font-semibold tabular-nums">{pct.toFixed(1)}%</strong>
                            <Progress value={pct} className="flex-1" />
                          </div>
                        ) : null}
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {model.files.map((file) => (
                            <Badge variant="outline" className="font-mono text-[11px]" key={file.name}>
                              {file.name} ({formatSize(file.size)})
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                  {!stats.models.length ? (
                    <p className="text-sm text-muted-foreground">暂无模型产物，点击上方「重新训练」生成。</p>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          </section>

          <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t pt-5 text-xs text-muted-foreground">
            <span>训练与推理按需调用本机 Python，审核工作台与数据集读写由 Next.js 提供。</span>
            <Link href="/review" className="font-medium text-foreground underline-offset-4 hover:underline">
              前往训练集审核 →
            </Link>
          </footer>
        </div>
      </main>
    </div>
  )
}
