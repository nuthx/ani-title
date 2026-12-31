"use client"

import { ArrowRight, RefreshCw } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useState } from "react"

import { AppHeader } from "@/components/app-header"
import { useToast } from "@/components/toast"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"

const empty = { dataset: { train: 0, test: 0 }, review: null, models: [], jobs: [] }

const WORKFLOW_ITEMS = [
  {
    title: "数据与采集",
    description: "检查重复 ID、别名语言冲突，或从 Nyaa 抓取候选发布名。",
    href: "/data",
    action: "查看数据",
  },
  {
    title: "AI 标注",
    description: "通过服务端队列批量检查原标注或独立提取标题候选。",
    href: "/label",
    action: "启动标注",
  },
  {
    title: "清洗流水线",
    description: "先生成不覆盖原文件的清洗预览，再把高风险项转入人工审核。",
    href: "/clean",
    action: "打开清洗",
  },
  {
    title: "训练与预测",
    description: "触发本地 Python 模型训练，并对比三套模型的标题提取结果。",
    href: "/train",
    action: "进入训练",
  },
]

const STATUS_LABELS = {
  queued: "排队中",
  running: "运行中",
  succeeded: "已完成",
  failed: "失败",
}

export default function HomePage() {
  const [data, setData] = useState(empty)
  const [busy, setBusy] = useState(false)
  const { toast } = useToast()

  const load = useCallback(async () => {
    const response = await fetch("/api/dashboard", { cache: "no-store" })
    if (!response.ok) throw new Error("读取工作区失败")
    setData(await response.json())
  }, [])

  useEffect(() => {
    load().catch((error) => toast(error.message, "error"))
  }, [load, toast])

  async function runAudit() {
    setBusy(true)
    toast("正在检查数据集…")
    try {
      const response = await fetch("/api/audit", { method: "POST" })
      if (!response.ok) throw new Error("审计任务启动失败")
      toast("审计任务已启动，可在右侧任务列表查看进度。", "success")
      await load()
    } catch (error) {
      toast(error.message, "error")
    } finally {
      setBusy(false)
    }
  }

  const totalReview = data.review?.total || 0
  const pending = data.review?.status?.pending || 0
  const confirmed = data.review?.status?.confirmed || 0
  const skipped = data.review?.status?.skipped || 0
  const reviewed = Math.max(0, totalReview - pending)
  const reviewPct = totalReview > 0 ? (reviewed / totalReview) * 100 : 0
  const modelNames = data.models.map((m) => (typeof m === "string" ? m : m.id)).filter(Boolean)

  const metrics = [
    {
      label: "训练集",
      value: data.dataset.train.toLocaleString("en-US"),
      note: "条已标注记录 · train.jsonl",
    },
    {
      label: "测试集",
      value: data.dataset.test.toLocaleString("en-US"),
      note: "条隔离评估样本 · test.jsonl",
    },
    {
      label: "待复核",
      value: pending.toLocaleString("en-US"),
      note: totalReview
        ? `已处理 ${reviewed.toLocaleString("en-US")} / ${totalReview.toLocaleString("en-US")} 条`
        : "暂无审核缓存",
    },
    {
      label: "本地模型",
      value: data.models.length.toString(),
      note: modelNames.length ? modelNames.join(" · ") : "等待训练产物",
    },
  ]

  return (
    <div className="flex min-h-dvh flex-col bg-background lg:flex-row">
      <AppHeader />
      <main className="min-w-0 flex-1">
        <div className="mx-auto flex max-w-screen-2xl flex-col gap-6 p-6 lg:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">工作区总览</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {pending > 0
                  ? `当前有 ${pending.toLocaleString("en-US")} 条候选待人工复核，${data.models.length} 套本地模型可用。`
                  : `训练集 ${data.dataset.train.toLocaleString("en-US")} 条，${data.models.length} 套本地模型可用。`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link href="/review" className={buttonVariants({ variant: "outline" })}>
                进入审核
              </Link>
              <Button onClick={runAudit} disabled={busy}>
                <RefreshCw className={busy ? "animate-spin" : ""} />
                {busy ? "检查中…" : "运行数据检查"}
              </Button>
            </div>
          </div>

          <section aria-label="工作区指标" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {metrics.map((item) => (
              <Card key={item.label}>
                <CardHeader>
                  <CardDescription>{item.label}</CardDescription>
                  <div className="text-2xl font-semibold tracking-tight tabular-nums">{item.value}</div>
                </CardHeader>
                <CardContent>
                  <p className="truncate text-xs text-muted-foreground">{item.note}</p>
                </CardContent>
              </Card>
            ))}
          </section>

          <section className="grid items-start gap-6 lg:grid-cols-[1.35fr_0.65fr]">
            <Card>
              <CardHeader>
                <CardTitle>处理流水线</CardTitle>
                <CardDescription>按顺序推进数据清洗与训练，也可单独进入任一环节</CardDescription>
                <CardAction>
                  <Badge variant="secondary">本地 JSONL</Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-2">
                  {WORKFLOW_ITEMS.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="group flex flex-col justify-between rounded-lg border bg-card p-4 transition-colors hover:bg-muted/50"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-medium">{item.title}</h3>
                          <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                        </div>
                        <p className="mt-1.5 text-sm text-muted-foreground">{item.description}</p>
                      </div>
                      <span className="mt-3 text-xs font-medium">{item.action}</span>
                    </Link>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>审核进度</CardTitle>
                <CardAction>
                  <Link href="/review" className="text-xs font-medium underline-offset-4 hover:underline">
                    去处理
                  </Link>
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                <div>
                  <div className="mb-2 flex items-baseline justify-between text-sm">
                    <span className="font-semibold tabular-nums">{reviewPct.toFixed(1)}%</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {reviewed.toLocaleString("en-US")} / {totalReview.toLocaleString("en-US")}
                    </span>
                  </div>
                  <Progress value={reviewPct} />
                  <div className="mt-3 grid grid-cols-3 gap-2 border-t pt-3">
                    <div>
                      <span className="block text-xs text-muted-foreground">已确认</span>
                      <span className="font-medium tabular-nums">{confirmed.toLocaleString("en-US")}</span>
                    </div>
                    <div>
                      <span className="block text-xs text-muted-foreground">待复核</span>
                      <span className="font-medium tabular-nums">{pending.toLocaleString("en-US")}</span>
                    </div>
                    <div>
                      <span className="block text-xs text-muted-foreground">已跳过</span>
                      <span className="font-medium tabular-nums">{skipped.toLocaleString("en-US")}</span>
                    </div>
                  </div>
                </div>

                <div className="border-t pt-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="text-sm font-medium">最近任务</h2>
                    <Link href="/evaluate" className="text-xs font-medium underline-offset-4 hover:underline">
                      查看全部
                    </Link>
                  </div>
                  {data.jobs.length ? (
                    <div className="divide-y">
                      {data.jobs.slice(0, 4).map((job) => (
                        <div className="py-2.5 first:pt-0 last:pb-0" key={job.id}>
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium">{job.type}</span>
                            <span className={job.status === "failed" ? "text-destructive" : "text-muted-foreground"}>
                              {STATUS_LABELS[job.status] || job.status}
                            </span>
                          </div>
                          <Progress value={job.progress || 0} />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      暂无网页后台任务。点击右上角「运行数据检查」即可开始审计。
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </section>
        </div>
      </main>
    </div>
  )
}
