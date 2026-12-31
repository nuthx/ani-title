"use client"

import { Download, RefreshCw, Search } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { AppHeader } from "@/components/app-header"
import { useToast } from "@/components/toast"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"

export default function DataPage() {
  const [report, setReport] = useState(null)
  const [query, setQuery] = useState("")
  const [source, setSource] = useState("train")
  const [text, setText] = useState("")
  const { toast } = useToast()
  const [queryInput, setQueryInput] = useState("")
  const [listings, setListings] = useState([])

  const load = useCallback(async () => {
    const response = await fetch("/api/audit", { cache: "no-store" })
    setReport(await response.json())
  }, [])

  useEffect(() => {
    load().catch((error) => toast(error.message, "error"))
  }, [load, toast])

  const samples = (report?.samples || []).filter(
    (item) => !query || `${item.id} ${item.value || ""} ${item.flag}`.toLowerCase().includes(query.toLowerCase()),
  )

  async function saveCandidates() {
    if (!text.trim()) {
      toast("请先粘贴发布名", "error")
      return
    }
    const response = await fetch("/api/candidates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, source }),
    })
    const result = await response.json()
    if (!response.ok) {
      toast(result.error || "保存候选失败", "error")
      return
    }
    setText("")
    toast(
      `已保存 ${result.added} 条新候选${result.skipped ? `（跳过重复 ${result.skipped} 条）` : ""}，共 ${result.total} 条（${result.file}）。`,
      "success",
    )
  }

  async function collect() {
    if (!queryInput.trim()) {
      toast("请输入搜索关键词", "error")
      return
    }
    toast("正在从 Nyaa 读取候选…")
    try {
      const response = await fetch("/api/collect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ query: queryInput, page: 1 }),
      })
      const result = await response.json()
      if (!response.ok) {
        toast(result.error || "采集失败", "error")
        return
      }
      setListings(result.rows || [])
      toast(`读取到 ${result.total} 条候选，确认后再导入训练集。`, "success")
    } catch (error) {
      toast(`采集请求失败：${error.message || "无法连接服务器"}`, "error")
    }
  }

  const metrics = [
    { name: "总记录", value: report?.rows || 0 },
    { name: "重复 ID", value: report?.duplicateIds || 0 },
    { name: "语言冲突", value: report?.conflictingAliases || 0 },
    { name: "测试集重叠", value: report?.testOverlap || 0 },
  ]

  return (
    <div className="flex min-h-dvh flex-col bg-background lg:flex-row">
      <AppHeader />
      <main className="min-w-0 flex-1">
        <div className="mx-auto flex max-w-screen-2xl flex-col gap-6 p-6 lg:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">数据与采集</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                管理训练集、测试集和候选发布名，先检查再进入标注流程。
              </p>
            </div>
            <Button variant="outline" onClick={load}>
              <RefreshCw /> 刷新检查
            </Button>
          </div>

          <section aria-label="数据审计概览" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {metrics.map((item) => (
              <Card key={item.name}>
                <CardHeader>
                  <CardDescription>{item.name}</CardDescription>
                  <div className="text-2xl font-semibold tracking-tight tabular-nums">
                    {item.value.toLocaleString("en-US")}
                  </div>
                </CardHeader>
              </Card>
            ))}
          </section>

          <section className="grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
            <Card>
              <CardHeader>
                <CardTitle>导入候选</CardTitle>
                <CardDescription>粘贴发布名文本，每行一条，准备后进入 AI 标注。</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-3">
                <Select value={source} onValueChange={setSource}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="请选择" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="train">加入训练集候选</SelectItem>
                    <SelectItem value="review">加入待审核列表</SelectItem>
                  </SelectContent>
                </Select>
                <Textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  rows={8}
                  placeholder="每行一条动画发布名"
                  className="flex-1"
                />
                <div className="flex items-center justify-between gap-3">
                  <Button onClick={saveCandidates}>
                    <Download /> 保存候选
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>检查问题</CardTitle>
                <CardDescription>发现问题后可进入清洗或审核页面处理。</CardDescription>
                <CardAction>
                  <Badge variant="secondary">{report?.flags || 0} 条提示</Badge>
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-3">
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="data-search"
                    aria-label="搜索问题记录"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="搜索 ID、标题或问题类型"
                    className="pl-8"
                  />
                </div>
                <div className="max-h-80 flex-1 overflow-auto rounded-lg border">
                  <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] border-b bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground">
                    <span>记录</span>
                    <span>问题</span>
                  </div>
                  {samples.length ? (
                    samples.map((item, index) => (
                      <div
                        className="grid grid-cols-[minmax(0,1fr)_9.5rem] items-start gap-3 border-b px-3 py-2.5 text-sm last:border-b-0"
                        key={`${item.id}-${index}`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{item.value || item.id}</p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.id}</p>
                        </div>
                        <Badge variant="outline" className="w-fit">
                          {item.flag}
                        </Badge>
                      </div>
                    ))
                  ) : (
                    <p className="px-3 py-8 text-center text-sm text-muted-foreground">没有匹配的问题</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader>
              <CardTitle>抓取候选发布名</CardTitle>
              <CardDescription>请求由 Node 服务端发出，避免浏览器跨域限制。</CardDescription>
              <CardAction>
                <Badge variant="secondary">{listings.length} 条结果</Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                <Input
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                  placeholder="例如：葬送的芙莉莲"
                  className="flex-1 sm:max-w-md"
                />
                <Button onClick={collect}>
                  <RefreshCw /> 抓取第一页
                </Button>
              </div>
              {listings.length ? (
                <div className="mt-4 max-h-64 overflow-auto rounded-lg border">
                  {listings.map((item) => (
                    <div className="border-b px-3 py-2 text-sm last:border-b-0" key={item.id}>
                      <span className="mr-3 text-xs text-muted-foreground tabular-nums">{item.id}</span>
                      {item.text}
                    </div>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  )
}
