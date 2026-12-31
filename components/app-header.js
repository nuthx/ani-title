"use client"

import { BarChart3, BrainCircuit, ClipboardCheck, Database, FlaskConical, Gauge, Menu, Sparkles, X } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"

const NAV_GROUPS = [
  {
    label: "工作区",
    items: [
      { href: "/", label: "总览", icon: Gauge },
      { href: "/review", label: "训练集审核", icon: ClipboardCheck },
    ],
  },
  {
    label: "数据流水线",
    items: [
      { href: "/data", label: "数据与采集", icon: Database },
      { href: "/clean", label: "清洗流水线", icon: Sparkles },
      { href: "/label", label: "AI 标注", icon: BrainCircuit },
    ],
  },
  {
    label: "模型",
    items: [
      { href: "/train", label: "训练与预测", icon: FlaskConical },
      { href: "/evaluate", label: "评估与任务", icon: BarChart3 },
    ],
  },
]

export function AppHeader() {
  const pathname = usePathname()
  const [mobileOpen, setMobileOpen] = useState(false)

  const isActive = (href) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`))

  return (
    <aside className="z-20 flex w-full shrink-0 flex-col border-b border-sidebar-border bg-sidebar text-sidebar-foreground lg:sticky lg:top-0 lg:h-dvh lg:w-60 lg:border-r lg:border-b-0">
      <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-4">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
          <svg
            width="20"
            height="18"
            viewBox="0 0 30 26"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinejoin="round"
            aria-hidden="true"
            className="shrink-0"
          >
            <path d="M9 3H3v20h6M21 3h6v20h-6M9 13l4 4 8-9" />
          </svg>
          <span>AniTitle</span>
        </Link>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={mobileOpen ? "关闭导航菜单" : "打开导航菜单"}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((open) => !open)}
          className="lg:hidden"
        >
          {mobileOpen ? <X /> : <Menu />}
        </Button>
      </div>

      {mobileOpen ? (
        <nav
          aria-label="移动端主导航"
          className="flex flex-col gap-4 border-b border-sidebar-border bg-background p-4 lg:hidden"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="flex flex-col gap-1">
              <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{group.label}</p>
              {group.items.map((item) => {
                const active = isActive(item.href)
                const ItemIcon = item.icon
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-sm transition-colors ${
                      active
                        ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                        : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
                    }`}
                  >
                    <ItemIcon className="size-4" aria-hidden="true" />
                    {item.label}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>
      ) : null}

      <nav aria-label="主导航" className="hidden flex-1 flex-col gap-5 overflow-y-auto p-3 lg:flex">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="flex flex-col gap-1">
            <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{group.label}</p>
            {group.items.map((item) => {
              const active = isActive(item.href)
              const ItemIcon = item.icon
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                    active
                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                      : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
                  }`}
                >
                  <ItemIcon className="size-4" aria-hidden="true" />
                  {item.label}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>

      <div className="mt-auto hidden border-t border-sidebar-border p-4 text-xs text-muted-foreground lg:block">
        <div className="font-medium text-sidebar-foreground">本地工作区</div>
        <p className="mt-0.5">JSONL 数据与本地模型产物</p>
      </div>
    </aside>
  )
}
