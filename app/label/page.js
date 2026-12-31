"use client"

import { CheckCircle2, Info, Play, RotateCcw } from "lucide-react"
import { useEffect, useState } from "react"

import { AppHeader } from "@/components/app-header"
import { useToast } from "@/components/toast"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export default function LabelPage() {
  const [stage, setStage] = useState("check")
  const [batch, setBatch] = useState("24")
  const [workers, setWorkers] = useState("10")
  const [job, setJob] = useState(null)
  const { toast } = useToast()

  useEffect(() => {
    if (!job || ["succeeded", "failed"].includes(job.status)) return undefined
    const timer = setInterval(async () => {
      const response = await fetch(`/api/jobs/${job.id}`, { cache: "no-store" })
      if (response.ok) setJob(await response.json())
    }, 1200)
    return () => clearInterval(timer)
  }, [job])

  async function start() {
    toast("AI 标注任务已加入队列。API Key 和模型请求只在服务端执行。", "success")
    const response = await fetch("/api/label", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stage, batch: Number(batch), workers: Number(workers) }),
    })
    const next = await response.json()
    setJob(next)
    if (!response.ok) toast(next.error || "任务启动失败", "error")
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background lg:flex-row">
      <AppHeader />
      <main className="min-w-0 flex-1">
        <div className="mx-auto flex max-w-screen-2xl flex-col gap-6 p-6 lg:p-8">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">AI 标注任务</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              在服务端批量调度模型标注，完成后回到清洗页面和审核工作台确认。
            </p>
          </div>

          <section className="grid items-start gap-6 lg:grid-cols-[1fr_0.85fr]">
            <Card>
              <CardHeader>
                <CardTitle>任务参数</CardTitle>
                <CardDescription>配置审核阶段、批大小与并发数</CardDescription>
                <CardAction>
                  <Badge variant="secondary">服务端执行</Badge>
                </CardAction>
              </CardHeader>
              <CardContent className="grid gap-4">
                <label htmlFor="label-stage" className="grid gap-1.5 text-sm font-medium">
                  审核阶段
                  <Select value={stage} onValueChange={setStage}>
                    <SelectTrigger id="label-stage" className="w-full">
                      <SelectValue placeholder="请选择" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="check">check · 检查原标注</SelectItem>
                      <SelectItem value="blind">blind · 独立提取</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label htmlFor="label-batch" className="grid gap-1.5 text-sm font-medium">
                    批大小
                    <Input
                      id="label-batch"
                      type="number"
                      min="1"
                      max="100"
                      value={batch}
                      onChange={(event) => setBatch(event.target.value)}
                    />
                  </label>
                  <label htmlFor="label-workers" className="grid gap-1.5 text-sm font-medium">
                    并发数
                    <Input
                      id="label-workers"
                      type="number"
                      min="1"
                      max="30"
                      value={workers}
                      onChange={(event) => setWorkers(event.target.value)}
                    />
                  </label>
                </div>
                <div className="pt-1">
                  <Button onClick={start}>
                    <Play /> 启动 AI 标注
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>执行说明</CardTitle>
                <CardDescription>任务执行方式与数据安全保障</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm text-muted-foreground">
                <p className="flex gap-2.5">
                  <Info className="mt-0.5 size-4 shrink-0 text-foreground" />
                  请求使用项目已有的本地 OpenAI-compatible endpoint 配置。
                </p>
                <p className="flex gap-2.5">
                  <RotateCcw className="mt-0.5 size-4 shrink-0 text-foreground" />
                  重复启动不会覆盖原始训练集，仅追加写入网页任务缓存。
                </p>
                <p className="flex gap-2.5">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-foreground" />
                  AI 输出需要经过清洗预览和人工审核后才能进入训练。
                </p>
              </CardContent>
            </Card>
          </section>

          {job ? (
            <Card>
              <CardHeader>
                <CardTitle>任务状态 · {job.type}</CardTitle>
                <CardAction>
                  <Badge variant="secondary">{job.status}</Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <Progress value={job.progress || 0} />
                {job.error ? (
                  <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap text-xs text-destructive">
                    {job.error}
                  </pre>
                ) : null}
                {job.log ? (
                  <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs text-muted-foreground">
                    {job.log}
                  </pre>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </main>
    </div>
  )
}
