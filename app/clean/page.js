"use client"

import { Check, RefreshCw, ShieldAlert, Sparkles } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useState } from "react"

import { AppHeader } from "@/components/app-header"
import { useToast } from "@/components/toast"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"

const STEPS = [
  ["audit", "检查数据", "发现重复、语言冲突和测试集重叠"],
  ["preview", "生成清洗预览", "只计算候选修改，不覆盖原始数据"],
  ["review", "人工审核", "在审核工作台逐条确认高风险记录"],
  ["export", "导出训练集", "确认后生成新的训练集版本"],
]

export default function CleanPage() {
  const [report, setReport] = useState(null)
  const [job, setJob] = useState(null)
  const { toast } = useToast()

  const load = useCallback(async () => {
    const response = await fetch("/api/clean", { cache: "no-store" })
    setReport(await response.json())
  }, [])

  useEffect(() => {
    load().catch((error) => toast(error.message, "error"))
  }, [load, toast])

  useEffect(() => {
    if (!job || ["succeeded", "failed"].includes(job.status)) return undefined
    const timer = setInterval(async () => {
      const response = await fetch(`/api/jobs/${job.id}`, { cache: "no-store" })
      if (response.ok) setJob(await response.json())
    }, 1200)
    return () => clearInterval(timer)
  }, [job])

  async function start(mode) {
    toast("任务已加入队列…")
    const response = await fetch("/api/clean", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode }),
    })
    const next = await response.json()
    setJob(next)
    if (!response.ok) toast(next.error || "任务启动失败", "error")
    else toast("清洗任务已启动", "success")
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background lg:flex-row">
      <AppHeader />
      <main className="min-w-0 flex-1">
        <div className="mx-auto flex max-w-screen-2xl flex-col gap-6 p-6 lg:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">清洗流水线</h1>
              <p className="mt-1 text-sm text-muted-foreground">先生成可解释的预览，再把高风险修改交给人工审核。</p>
            </div>
            <Button onClick={() => start("preview")}>
              <RefreshCw /> 生成预览
            </Button>
          </div>

          <section aria-label="清洗步骤" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([key, title, description], index) => (
              <Card key={key} size="sm">
                <CardHeader>
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium ${
                        index < 2 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {index < 2 ? <Check className="size-3.5" /> : index + 1}
                    </span>
                    <CardTitle>{title}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-muted-foreground">{description}</p>
                </CardContent>
              </Card>
            ))}
          </section>

          {job ? (
            <Card>
              <CardHeader>
                <CardTitle>当前任务 · {job.type}</CardTitle>
                <CardAction>
                  <Badge variant="secondary">{job.status}</Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <Progress value={job.progress || 0} />
                {job.error ? <p className="mt-3 text-sm text-destructive">{job.error}</p> : null}
              </CardContent>
            </Card>
          ) : null}

          <section className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>清洗预览</CardTitle>
                <CardDescription>只计算候选修改，不写入原文件</CardDescription>
                <CardAction>
                  <Badge variant="outline">只读预览</Badge>
                </CardAction>
              </CardHeader>
              <CardContent className="flex-1">
                {report ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      ["问题总数", report.flags],
                      ["候选修改", report.candidateChanges],
                      ["可复核", report.safeToReview],
                      ["测试集重叠", report.testOverlap],
                    ].map(([label, value]) => (
                      <div className="rounded-lg border bg-muted/40 p-3" key={label}>
                        <span className="block text-xs text-muted-foreground">{label}</span>
                        <strong className="mt-1 block text-xl font-semibold tabular-nums">{value}</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">正在读取…</p>
                )}
              </CardContent>
              <CardFooter className="gap-2">
                <Button onClick={() => start("preview")}>
                  <Sparkles /> 重新生成
                </Button>
                <Link href="/review" className={buttonVariants({ variant: "outline" })}>
                  去审核高风险记录
                </Link>
              </CardFooter>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldAlert className="size-4 text-muted-foreground" />
                  安全边界
                </CardTitle>
                <CardDescription>所有高风险修改均需经人工复核确认</CardDescription>
              </CardHeader>
              <CardContent className="flex-1">
                <ul className="space-y-2 text-sm text-muted-foreground">
                  <li>原始 `datasets/train.jsonl` 不会被预览任务覆盖。</li>
                  <li>测试集重叠、语言冲突和标题元信息会进入人工审核队列。</li>
                  <li>AI 修改需要独立支持后才可以进入训练集。</li>
                </ul>
              </CardContent>
              <CardFooter>
                <Button variant="outline" onClick={() => start("ai")}>
                  <Sparkles /> 启动 Python AI 清洗
                </Button>
              </CardFooter>
            </Card>
          </section>
        </div>
      </main>
    </div>
  )
}
