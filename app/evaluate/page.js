"use client"

import { BarChart3, Download, Play, RefreshCw, Sparkles } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { AppHeader } from "@/components/app-header"
import { useToast } from "@/components/toast"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"

const JOB_LABELS = {
  train: "训练自训模型",
  evaluate: "评估自训模型",
  "external-update": "更新外部模型",
  "external-train-preds": "刷新训练集参考",
  "external-benchmark": "外部模型对照",
  audit: "数据检查",
  "clean-preview": "清洗预览",
  clean: "AI 清洗复核",
  label: "AI 标注",
}

const BENCHMARK_LABELS = {
  joint: "自训 · 联合 CRF",
  "crf-lr": "自训 · CRF + LR",
  "crf-svm": "自训 · CRF + SVM",
  "att-season": "AT TTC (含季度回拼)",
  att: "AT TTC",
  ani: "AniFileBERT",
  bgm: "BGM Tagger",
}

const BENCHMARK_ORDER = ["joint", "crf-lr", "crf-svm", "att-season", "att", "ani", "bgm"]

function formatBytes(bytes) {
  if (!bytes) return "—"
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatTime(iso) {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  return date.toLocaleString("zh-CN", { hour12: false })
}

function jobTitle(job, models) {
  const base = JOB_LABELS[job.type] || job.type
  if (job.type === "external-update" && job.params?.modelId) {
    const target = models.find((m) => m.id === job.params.modelId)
    return `${base} · ${target?.name || job.params.modelId}`
  }
  return base
}

export default function EvaluatePage() {
  const [stats, setStats] = useState({ train: 0, test: 0, models: [], metrics: {} })
  const [external, setExternal] = useState({ models: [], trainPreds: [], benchmark: null })
  const [jobs, setJobs] = useState([])
  const { toast } = useToast()

  const load = useCallback(async () => {
    const [statsResponse, jobsResponse, externalResponse] = await Promise.all([
      fetch("/api/stats", { cache: "no-store" }),
      fetch("/api/jobs", { cache: "no-store" }),
      fetch("/api/external", { cache: "no-store" }),
    ])
    setStats(await statsResponse.json())
    setJobs((await jobsResponse.json()).jobs || [])
    setExternal(await externalResponse.json())
  }, [])

  useEffect(() => {
    load().catch((error) => toast(error.message, "error"))
  }, [load, toast])

  const activeJobs = jobs.filter((job) => job.status === "queued" || job.status === "running")

  useEffect(() => {
    if (!activeJobs.length) return undefined
    const timer = setInterval(() => {
      load().catch(() => {})
    }, 1500)
    return () => clearInterval(timer)
  }, [activeJobs.length, load])

  async function start(type, params = {}) {
    const response = await fetch("/api/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type, params }),
    })
    const payload = await response.json().catch(() => ({}))
    const label = JOB_LABELS[type] || type
    toast(
      response.ok ? `${label}任务已启动` : payload.error || `${label}任务启动失败`,
      response.ok ? "success" : "error",
    )
    await load()
  }

  const readyCount = external.models.filter((model) => model.ready).length
  const allExternalReady = external.models.length > 0 && readyCount === external.models.length
  const benchmarkRows = external.benchmark
    ? Object.entries(external.benchmark).sort(([a], [b]) => {
        const ia = BENCHMARK_ORDER.indexOf(a)
        const ib = BENCHMARK_ORDER.indexOf(b)
        if (ia === -1 && ib === -1) return a.localeCompare(b)
        if (ia === -1) return 1
        if (ib === -1) return -1
        return ia - ib
      })
    : []

  return (
    <div className="flex min-h-dvh flex-col bg-background lg:flex-row">
      <AppHeader />
      <main className="min-w-0 flex-1">
        <div className="mx-auto flex max-w-screen-2xl flex-col gap-6 p-6 lg:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">评估与任务</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                查看自训模型与外部参考模型在隔离测试集上的指标，管理模型更新与后台任务。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => start("evaluate")}>
                <BarChart3 /> 运行评估
              </Button>
              <Button onClick={() => start("train")}>
                <Play /> 开始训练
              </Button>
            </div>
          </div>

          {activeJobs.length ? (
            <div className="grid gap-4">
              {activeJobs.map((job) => (
                <Card key={job.id}>
                  <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <CardTitle className="text-base">正在执行：{jobTitle(job, external.models)}</CardTitle>
                        <CardDescription>任务编号 {job.id.slice(0, 8)}</CardDescription>
                      </div>
                      <Badge variant="secondary">{job.progress ?? 0}%</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <Progress value={job.progress ?? 0} />
                    {job.log ? (
                      <pre className="max-h-40 overflow-auto rounded-md border bg-muted/40 p-3 text-xs leading-relaxed">
                        {job.log}
                      </pre>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : null}

          <section aria-label="模型数据概览" className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader>
                <CardDescription>训练集</CardDescription>
                <div className="text-2xl font-semibold tracking-tight tabular-nums">
                  {stats.train.toLocaleString("en-US")}
                </div>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>测试集</CardDescription>
                <div className="text-2xl font-semibold tracking-tight tabular-nums">
                  {stats.test.toLocaleString("en-US")}
                </div>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>自训模型 / 外部参考</CardDescription>
                <div className="text-2xl font-semibold tracking-tight tabular-nums">
                  {stats.models.length} / {readyCount}
                </div>
              </CardHeader>
            </Card>
          </section>

          <section className="grid items-start gap-6 lg:grid-cols-[1.25fr_0.75fr]">
            <Card>
              <CardHeader>
                <CardTitle>自训模型指标</CardTitle>
                <CardDescription>来自 experiments/metrics.json 和本地模型元数据</CardDescription>
                <CardAction>
                  <Button variant="outline" size="sm" onClick={load}>
                    <RefreshCw /> 刷新
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                {stats.models.length ? (
                  <div className="divide-y">
                    {stats.models.map((model) => {
                      const metric = model.metrics
                      const pct = metric?.rows ? (metric.exact / metric.rows) * 100 : 0
                      return (
                        <div className="py-4 first:pt-0 last:pb-0" key={model.id}>
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-baseline gap-2">
                              <span className="font-medium">{model.id}</span>
                              <span className="text-xs text-muted-foreground">{model.label}</span>
                            </div>
                            <Badge variant="secondary">{metric ? `${pct.toFixed(1)}% exact` : "暂无指标"}</Badge>
                          </div>
                          {metric ? (
                            <>
                              <Progress value={pct} className="mt-2.5" />
                              <p className="mt-1.5 text-xs tabular-nums text-muted-foreground">
                                {metric.exact} / {metric.rows} 条完整匹配
                              </p>
                            </>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">暂无模型产物，点击右上角「开始训练」。</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>任务记录</CardTitle>
                <CardDescription>最近触发的网页后台任务</CardDescription>
              </CardHeader>
              <CardContent>
                {jobs.length ? (
                  <div className="divide-y">
                    {jobs.slice(0, 8).map((job) => (
                      <div className="py-2.5 text-sm first:pt-0 last:pb-0" key={job.id}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{jobTitle(job, external.models)}</span>
                          <Badge variant={job.status === "failed" ? "destructive" : "secondary"}>{job.status}</Badge>
                        </div>
                        {job.error ? <p className="mt-1 line-clamp-2 text-xs text-destructive">{job.error}</p> : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">暂无任务记录。</p>
                )}
              </CardContent>
            </Card>
          </section>

          <section className="grid gap-6">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>外部参考模型</CardTitle>
                  <CardDescription>
                    可各自单独下载更新（支持断点续传，上游未变更自动跳过）。全部 3
                    个模型就绪后才可运行参考预测或对照评估。
                  </CardDescription>
                </div>
                <CardAction>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => start("external-update")}>
                      <Download /> 全部更新
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!allExternalReady}
                      title={allExternalReady ? undefined : "需先下载全部 3 个外部模型"}
                      onClick={() => start("external-train-preds")}
                    >
                      <Sparkles /> 刷新训练集参考
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!allExternalReady}
                      title={allExternalReady ? undefined : "需先下载全部 3 个外部模型"}
                      onClick={() => start("external-benchmark")}
                    >
                      <BarChart3 /> 运行外部对照
                    </Button>
                  </div>
                </CardAction>
              </CardHeader>
              <CardContent className="space-y-6">
                {!allExternalReady && external.models.length > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    当前就绪 {readyCount} / {external.models.length}{" "}
                    个模型，需全部下载完成后才可刷新训练集参考或运行外部对照。
                  </p>
                ) : null}

                <div className="grid gap-4 md:grid-cols-3">
                  {external.models.map((model) => {
                    const modelJob = activeJobs.find(
                      (job) =>
                        job.type === "external-update" && (!job.params?.modelId || job.params.modelId === model.id),
                    )
                    return (
                      <div className="flex flex-col justify-between rounded-lg border p-4" key={model.id}>
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">{model.name}</span>
                            <Badge variant={model.ready ? "secondary" : "outline"}>
                              {modelJob ? "下载中…" : model.ready ? "已就绪" : "未下载"}
                            </Badge>
                          </div>
                          <p className="mt-1 truncate text-xs text-muted-foreground">{model.repo}</p>
                          <div className="mt-3 space-y-1 text-xs text-muted-foreground tabular-nums">
                            <div>运行时：{model.runtime}</div>
                            <div>体积：{formatBytes(model.totalBytes)}</div>
                            <div>版本：{model.sha ? model.sha.slice(0, 8) : "—"}</div>
                            <div>更新时间：{formatTime(model.updatedAt)}</div>
                          </div>
                        </div>
                        <div className="mt-4">
                          <Button
                            variant="outline"
                            size="sm"
                            className="w-full"
                            disabled={Boolean(modelJob)}
                            onClick={() => start("external-update", { modelId: model.id })}
                          >
                            <Download /> {modelJob ? "正在下载…" : model.ready ? "检查更新" : "单独下载"}
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>训练集参考缓存：</span>
                  {external.trainPreds.map((pred) => (
                    <Badge key={pred.name} variant={pred.ready ? "secondary" : "outline"}>
                      {pred.name} {pred.ready ? "已生成" : "缺失"}
                    </Badge>
                  ))}
                </div>

                {benchmarkRows.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm tabular-nums">
                      <thead>
                        <tr className="border-b text-xs text-muted-foreground">
                          <th className="py-2 pr-4 font-medium">方案</th>
                          <th className="py-2 px-3 text-right font-medium">首条</th>
                          <th className="py-2 px-3 text-right font-medium">任一</th>
                          <th className="py-2 px-3 text-right font-medium">全部命中</th>
                          <th className="py-2 px-3 text-right font-medium">含语言</th>
                          <th className="py-2 px-3 text-right font-medium">单标题</th>
                          <th className="py-2 pl-3 text-right font-medium">多标题</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {benchmarkRows.map(([key, splits]) => {
                          const all = splits.all || {}
                          const single = splits.single || {}
                          const multi = splits.multi || {}
                          return (
                            <tr key={key}>
                              <td className="py-2.5 pr-4 font-medium">{BENCHMARK_LABELS[key] || key}</td>
                              <td className="py-2.5 px-3 text-right">
                                {all.first ?? "—"} / {all.n ?? "—"}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                {all.any_hit ?? "—"} / {all.n ?? "—"}
                              </td>
                              <td className="py-2.5 px-3 text-right font-medium">
                                {all.all_titles ?? "—"} / {all.n ?? "—"}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                {all.typed !== undefined ? `${all.typed} / ${all.n}` : "—"}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                {single.all_titles ?? "—"} / {single.n ?? "—"}
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                {multi.all_titles ?? "—"} / {multi.n ?? "—"}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    暂无外部模型测试集对照数据。下载全部外部模型后点击右上角「运行外部对照」即可生成。
                  </p>
                )}
              </CardContent>
            </Card>
          </section>
        </div>
      </main>
    </div>
  )
}
