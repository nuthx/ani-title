"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { AppHeader } from "@/components/app-header"
import { Icon } from "@/components/icon"
import { Kbd } from "@/components/kbd"
import { useToast } from "@/components/toast"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const LANGUAGES = { latin: "latin", japanese: "日文", chinese: "中文", unknown: "其他" }
const COLUMNS = Object.keys(LANGUAGES)
const STATUSES = {
  pending: "待复核",
  suspect: "共识存疑",
  same: "共识无明显问题",
  confirmed: "人工确认",
  skipped: "已跳过",
  all: "全部",
}
const GROUPS = {
  different: "一致但有改动",
  majority: "多数一致",
  split: "无明确多数",
  same: "与原标注一致",
}
const GROUP_ORDER = ["different", "majority", "split", "same"]
const SUSPECT_PRIORITY = ["集数编码混入标题", "标题含第一季", "可能漏标后续季度", "独立季号缩写"]
const ACTIONS = { confirm: "确认", skip: "跳过", restore: "恢复原标注", undo: "撤销" }
const PAGE_SIZE = 20

const MARK_STYLES = {
  kept: "bg-transparent font-medium text-foreground",
  ins: "bg-success-mark font-medium text-success",
  del: "bg-danger-mark font-medium text-danger line-through",
  lang: "bg-lang-mark font-medium text-lang-text",
}

const LANG_UNDERLINE = {
  latin: "underline decoration-2 underline-offset-3 decoration-lang-latin",
  japanese: "underline decoration-2 underline-offset-3 decoration-lang-ja",
  chinese: "underline decoration-2 underline-offset-3 decoration-lang-zh",
  unknown: "underline decoration-2 underline-offset-3 decoration-lang-other",
}

const LANG_DOT = {
  latin: "bg-lang-latin",
  japanese: "bg-lang-ja",
  chinese: "bg-lang-zh",
  unknown: "bg-lang-other",
}

const RATIO_DOT_STYLES = {
  same: "bg-success",
  majority: "bg-warn-dot",
  split: "bg-danger",
  different: "bg-primary",
}

const ROW_GRID_COLS =
  "grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 lg:grid-cols-[90px_minmax(0,2fr)_minmax(0,1.3fr)_repeat(3,minmax(0,1fr))_70px] lg:gap-2.5 xl:grid-cols-[105px_minmax(0,2.4fr)_minmax(0,1.32fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)_86px] xl:gap-4"

const fmt = (n) => n.toLocaleString("en-US")
const clone = (value) => JSON.parse(JSON.stringify(value))
const cpLen = (str) => Array.from(str).length
const utf16ToCp = (text, idx) => (idx < 0 ? -1 : Array.from(text.slice(0, idx)).length)
const equalTitles = (a, b) =>
  a.length === b.length &&
  a.every((t, i) => t.value === b[i].value && t.lang === b[i].lang && (t.start ?? null) === (b[i].start ?? null))
const queueOf = (row) => (row.status === "same" && row.flags.length ? "suspect" : row.status)
const canSkip = (row) => ["pending", "suspect"].includes(queueOf(row))
const initialTitles = (row) => (row.status === "confirmed" ? row.current : row.suggested)

function resolveTitleSpans(text, list) {
  const chars = Array.from(text)
  const occupied = new Uint8Array(chars.length)
  const out = []
  const withStart = []
  const withoutStart = []
  for (const item of list) {
    if (!item?.value) continue
    const valueChars = Array.from(item.value)
    if (
      Number.isInteger(item.start) &&
      item.start >= 0 &&
      chars.slice(item.start, item.start + valueChars.length).join("") === item.value
    ) {
      withStart.push({ ...item, valueChars })
    } else {
      withoutStart.push({ ...item, valueChars })
    }
  }
  const isFree = (start, end) => {
    for (let i = start; i < end; i += 1) {
      if (occupied[i]) return false
    }
    return true
  }
  const claim = (start, end) => {
    for (let i = start; i < end; i += 1) occupied[i] = 1
  }
  for (const item of withStart) {
    const end = item.start + item.valueChars.length
    claim(item.start, end)
    out.push({ start: item.start, end, lang: item.lang, value: item.value })
  }
  for (const item of [...withoutStart].sort((a, b) => b.valueChars.length - a.valueChars.length)) {
    const n = item.valueChars.length
    for (let i = 0; i <= chars.length - n; i += 1) {
      let ok = true
      for (let j = 0; j < n; j += 1) {
        if (chars[i + j] !== item.valueChars[j]) {
          ok = false
          break
        }
      }
      if (ok && isFree(i, i + n)) {
        claim(i, i + n)
        out.push({ start: i, end: i + n, lang: item.lang, value: item.value })
        break
      }
    }
  }
  return out
}

// Keep the cached votes and original labels intact. Only change the editable preview.
function screenTitles(row) {
  const reasons = new Set()
  const season =
    /(?<![a-z0-9])(?:s\d{1,2}(?!\d)|season[ ._-]*\d{1,2}\b|(?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth)[ ._-]+season\b)|第\s*[一二三四五六七八九十0-9]+\s*[季期]/gi
  const normalized = row.text.normalize("NFKC")
  const markers = [...normalized.matchAll(season)]
  const titles = row.suggested.map((t) => ({ ...t }))

  for (const m of markers) {
    const token = m[0]
    const short = /^s\d/i.test(token)
    const tail = m.input.slice(m.index + token.length)
    const episode = short && /^[ ._-]*e(?:p)?[ ._-]*\d+/i.test(tail)
    if (short && !episode && /^[a-z]/i.test(tail)) continue
    const first = /^(?:s0?1|season[ ._-]*0?1|(?:1st|first)[ ._-]+season|第\s*(?:一|0?1)\s*[季期])$/i.test(token)
    const t = titles.find((item) => {
      const value = item.value.normalize("NFKC")
      const start = m.input.indexOf(value)
      return start >= 0 && start <= m.index && start + value.length >= m.index + token.length
    })
    if (!t) {
      if (!episode && !first && !short) reasons.add("可能漏标后续季度")
      continue
    }
    if (episode || first) {
      reasons.add(episode ? "集数编码混入标题" : "标题含第一季")
      const origCpStart = Number.isInteger(t.start) ? t.start : utf16ToCp(row.text, row.text.indexOf(t.value))
      const suffix = t.value.normalize("NFKC")
      const offset = m.index - m.input.indexOf(suffix)
      const rest = suffix.slice(offset + token.length)
      if (episode ? !/^(?:[ ._-]*e(?:p)?[ ._-]*\d+)?[)\]]?$/i.test(rest) : !/^[)\]]?$/.test(rest)) continue
      const prefix = t.value.slice(0, offset)
      if (prefix.normalize("NFKC") !== suffix.slice(0, offset)) continue
      const trimmed = prefix
        .replace(/\s*[([]?\s*$/u, "")
        .replace(/(?:\s+[-–—]|_)$/u, "")
        .trimEnd()
      if (trimmed) {
        t.value = trimmed
        const chars = Array.from(row.text)
        const trimmedLen = cpLen(trimmed)
        if (origCpStart >= 0 && chars.slice(origCpStart, origCpStart + trimmedLen).join("") === trimmed) {
          t.start = origCpStart
          t.end = origCpStart + trimmedLen
        } else {
          delete t.start
          delete t.end
        }
      }
    } else if (short) {
      reasons.add("独立季号缩写")
    }
  }

  for (const { start, end } of resolveTitleSpans(row.text, titles)) {
    const chars = Array.from(row.text)
    const before = chars.slice(0, start).join("").trimEnd()
    const after = chars.slice(end).join("").trimStart()
    if (/\b(?:OVA|OAD|OAV)$/i.test(before) || /^(?:OVA|OAD|OAV)\b/i.test(after)) {
      reasons.add("可能漏标 OVA / OAD")
    }
    if (/(?:劇場版|剧场版|映画|\bmovie)$/i.test(before) || /^(?:劇場版|剧场版|映画|(?:the )?movie\b)/i.test(after)) {
      reasons.add("可能漏标剧场版")
    }
  }

  return {
    ...row,
    suggested: titles,
    flags: [...new Set([...reasons, ...row.flags])],
  }
}

function HighlightedText({ row, titles }) {
  const segments = useMemo(() => {
    const chars = Array.from(row.text)
    const buildMask = (list) => {
      const mask = []
      for (const { lang, start, end } of resolveTitleSpans(row.text, list)) {
        for (let j = start; j < end; j += 1) mask[j] = lang
      }
      return mask
    }
    const oldMask = buildMask(row.original)
    const nextMask = buildMask(titles)
    const out = []
    let currentKey = ""
    let currentLang = ""
    let buffer = ""
    chars.forEach((ch, i) => {
      const key =
        oldMask[i] === nextMask[i] ? (oldMask[i] ? "kept" : "") : !oldMask[i] ? "ins" : !nextMask[i] ? "del" : "lang"
      const lang = key === "del" ? "" : nextMask[i] || ""
      if (key !== currentKey || lang !== currentLang) {
        if (buffer) out.push({ key: currentKey, lang: currentLang, text: buffer })
        currentKey = key
        currentLang = lang
        buffer = ch
      } else {
        buffer += ch
      }
    })
    if (buffer) out.push({ key: currentKey, lang: currentLang, text: buffer })
    return out
  }, [row.text, row.original, titles])

  return (
    <>
      {segments.map((seg, i) =>
        seg.key ? (
          <mark key={i} className={`${MARK_STYLES[seg.key]} ${LANG_UNDERLINE[seg.lang] || ""}`}>
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </>
  )
}

function TitleNames({ titles }) {
  if (!titles.length) return <>空标题</>
  return (
    <>
      {titles.map((t, i) => (
        <span className="mr-3 inline-block max-w-full whitespace-pre-wrap wrap-break-word" key={i}>
          <small className="mr-1.5 inline-block text-xs text-muted-foreground">{LANGUAGES[t.lang] || t.lang}</small>
          {t.value}
        </span>
      ))}
    </>
  )
}

export default function ReviewPage() {
  const { toast } = useToast()
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)
  const [undo, setUndo] = useState(null)
  const [tab, setTab] = useState("pending")
  const [query, setQuery] = useState("")
  const [group, setGroup] = useState("")
  const [risk, setRisk] = useState("")
  const [active, setActive] = useState(0)
  const [opened, setOpened] = useState(false)
  const [drafts, setDrafts] = useState({})
  const [busy, setBusy] = useState(false)
  const [savedLabel, setSavedLabel] = useState("读取中…")
  const [picked, setPicked] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailError, setDetailError] = useState("")
  const [pageInput, setPageInput] = useState("1")

  const queueRef = useRef(null)
  const queryRef = useRef(null)
  const sourceRef = useRef(null)
  const fieldsRef = useRef(null)
  const guideRef = useRef(null)
  const footerRef = useRef(null)
  const headingRef = useRef(null)

  const draftCount = Object.keys(drafts).length

  useEffect(() => {
    let cancelled = false
    async function start() {
      const res = await fetch("/api/rows", { cache: "no-store" })
      const result = await res.json()
      if (!res.ok) throw new Error(result.error || "读取失败")
      if (cancelled) return
      const sorted = result.rows
        .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))
        .map(screenTitles)
      setVersion(result.version)
      setUndo(result.undo)
      setData(sorted)
      setLoading(false)
      setSavedLabel("已同步")
    }
    start().catch((err) => {
      if (cancelled) return
      setLoading(false)
      setSavedLabel("读取失败")
      toast(`${err.message}，请刷新页面重试。`, "error")
    })
    return () => {
      cancelled = true
    }
  }, [toast])

  const riskOptions = useMemo(() => {
    const set = new Set()
    for (const row of data) {
      for (const flag of row.flags) set.add(flag)
    }
    return [...set]
  }, [data])

  const counts = useMemo(() => {
    const map = Object.fromEntries(Object.keys(STATUSES).map((k) => [k, 0]))
    for (const row of data) map[queueOf(row)] += 1
    map.all = data.length
    return map
  }, [data])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = data.filter(
      (r) =>
        (tab === "all" || queueOf(r) === tab) &&
        (!group || group === r.group) &&
        (!risk ||
          (risk === "any" ? r.flags.length > 0 : risk === "none" ? r.flags.length === 0 : r.flags.includes(risk))) &&
        (!q || r.text.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)),
    )
    if (tab === "suspect") {
      const rank = (r) =>
        SUSPECT_PRIORITY.findIndex((flag) => r.flags.includes(flag)) + 1 || SUSPECT_PRIORITY.length + 1
      return [...list].sort((a, b) => rank(a) - rank(b))
    }
    return list
  }, [data, tab, group, risk, query])

  const safeActive = filtered.length ? Math.max(0, Math.min(filtered.length - 1, active)) : 0
  const selected = filtered[safeActive] || null
  const pageIndex = Math.floor(safeActive / PAGE_SIZE)
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageStart = pageIndex * PAGE_SIZE
  const pageEnd = Math.min(pageStart + PAGE_SIZE, filtered.length)
  const visible = filtered.slice(pageStart, pageEnd)

  useEffect(() => {
    setPageInput(String(pageIndex + 1))
  }, [pageIndex])

  const editing = useCallback(
    (row) => {
      if (!row) return []
      return drafts[row.id] ?? initialTitles(row)
    },
    [drafts],
  )

  // Load detail (external refs + history) when a row is expanded
  const selectedId = selected?.id ?? null
  useEffect(() => {
    if (!opened || !selectedId) {
      setDetail(null)
      setDetailError("")
      return
    }
    let cancelled = false
    setDetail(null)
    setDetailError("")
    fetch(`/api/detail/${encodeURIComponent(selectedId)}?v=${version}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json()
        if (!res.ok) throw new Error(body.error || "参考读取失败")
        return body
      })
      .then((body) => {
        if (!cancelled) setDetail(body)
      })
      .catch((err) => {
        if (!cancelled) setDetailError(`参考读取失败，${err.message}`)
      })
    return () => {
      cancelled = true
    }
  }, [opened, selectedId, version])

  // Track text selection inside source preview for drag-to-pick (with exact start offset)
  useEffect(() => {
    const onSelectionChange = () => {
      const sel = window.getSelection()
      const area = sourceRef.current
      if (!sel?.rangeCount || !area?.contains(sel.anchorNode) || !area.contains(sel.focusNode)) {
        setPicked(null)
        return
      }
      const raw = sel.toString()
      const trimmed = raw.trim()
      if (!trimmed) {
        setPicked(null)
        return
      }
      const range = sel.getRangeAt(0)
      const pre = document.createRange()
      pre.selectNodeContents(area)
      pre.setEnd(range.startContainer, range.startOffset)
      const leadingSpaces = raw.length - raw.trimStart().length
      const start = cpLen(pre.toString()) + leadingSpaces
      setPicked({ text: trimmed, start })
    }
    document.addEventListener("selectionchange", onSelectionChange)
    return () => document.removeEventListener("selectionchange", onSelectionChange)
  }, [])

  // Warn before leaving if there are unsaved drafts or an in-flight save
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (draftCount > 0 || busy) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [draftCount, busy])

  const showActive = useCallback((isOpened) => {
    requestAnimationFrame(() => {
      const el = queueRef.current?.querySelector('article[data-selected="true"]')
      if (!el || !queueRef.current || !footerRef.current) return
      const bounds = el.getBoundingClientRect()
      const headingHeight = headingRef.current?.offsetHeight || 0
      const top = queueRef.current.getBoundingClientRect().top + headingHeight
      const bottom = footerRef.current.getBoundingClientRect().top
      if (bounds.top < top || bounds.bottom > bottom) {
        el.scrollIntoView({ block: isOpened ? "start" : "nearest" })
      }
    })
  }, [])

  const move = useCallback(
    (index, expand = opened) => {
      if (index < 0 || index >= filtered.length || busy) return
      setActive(index)
      setOpened(expand)
      showActive(expand)
    },
    [filtered.length, busy, opened, showActive],
  )

  const draftChange = useCallback((row, titles) => {
    setDrafts((prev) => {
      const next = { ...prev }
      if (equalTitles(initialTitles(row), titles)) delete next[row.id]
      else next[row.id] = titles
      const count = Object.keys(next).length
      setSavedLabel(count ? `${count} 条待提交` : "已同步")
      return next
    })
  }, [])

  const applyChoice = useCallback(
    (row, key) => {
      const titles = key === "base" ? row.original : row.choices[key]?.titles
      if (titles) draftChange(row, clone(titles))
    },
    [draftChange],
  )

  const save = useCallback(
    async (action, targetRow = selected, titles) => {
      if (busy || (action === "undo" ? !undo : !targetRow)) return
      if (action === "skip" && !canSkip(targetRow)) return
      const nextId = filtered[safeActive + 1]?.id
      setBusy(true)
      setSavedLabel("保存中…")
      try {
        const res = await fetch("/api/save", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, version, id: targetRow?.id, titles }),
        })
        const result = await res.json()
        if (!res.ok) throw new Error(result.error || "保存失败")

        const nextData = data.map((item) =>
          item.id === result.id ? { ...item, status: result.status, current: result.current } : item,
        )
        const changed = nextData.find((item) => item.id === result.id)
        setData(nextData)
        setVersion(result.version)
        setUndo(result.undo)
        setDrafts((prev) => {
          const copy = { ...prev }
          delete copy[result.id]
          return copy
        })

        let nextTab = tab
        let nextQuery = query
        let nextGroup = group
        let nextRisk = risk
        let nextOpened = opened
        if (action === "undo") {
          nextTab = queueOf(changed)
          nextQuery = ""
          nextGroup = ""
          nextRisk = ""
          nextOpened = true
          setTab(nextTab)
          setQuery("")
          setGroup("")
          setRisk("")
          setOpened(true)
        }

        const q = nextQuery.trim().toLowerCase()
        let nextFiltered = nextData.filter(
          (r) =>
            (nextTab === "all" || queueOf(r) === nextTab) &&
            (!nextGroup || nextGroup === r.group) &&
            (!nextRisk ||
              (nextRisk === "any"
                ? r.flags.length > 0
                : nextRisk === "none"
                  ? r.flags.length === 0
                  : r.flags.includes(nextRisk))) &&
            (!q || r.text.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)),
        )
        if (nextTab === "suspect") {
          const rank = (r) =>
            SUSPECT_PRIORITY.findIndex((flag) => r.flags.includes(flag)) + 1 || SUSPECT_PRIORITY.length + 1
          nextFiltered = [...nextFiltered].sort((a, b) => rank(a) - rank(b))
        }
        const focusId = action === "undo" ? result.id : nextId
        const found = nextFiltered.findIndex((r) => r.id === focusId)
        const nextIdx = found >= 0 ? found : Math.max(0, Math.min(nextFiltered.length - 1, safeActive))
        setActive(nextIdx)
        showActive(nextOpened)
        const verb = { confirm: "已确认", skip: "已跳过", undo: "已撤销", restore: "已恢复" }[action]
        setSavedLabel(`${verb} · ${result.id}`)
      } catch (err) {
        setOpened(true)
        toast(err.message, "error")
        setSavedLabel("保存失败")
        showActive(true)
      } finally {
        setBusy(false)
      }
    },
    [busy, undo, selected, filtered, safeActive, version, data, tab, query, group, risk, opened, showActive, toast],
  )

  // Global keyboard shortcuts matching original review workbench + left/right page navigation
  useEffect(() => {
    const onKeyDown = (e) => {
      if (busy || e.isComposing || guideRef.current?.open || e.altKey) return
      const key = e.key.toLowerCase()
      const mod = e.metaKey || e.ctrlKey
      if (mod && key === "f") {
        e.preventDefault()
        queryRef.current?.focus()
        queryRef.current?.select()
        return
      }
      if (e.target.matches("input,select,textarea")) {
        if (key === "escape" || (key === "enter" && e.target.tagName === "INPUT")) e.target.blur()
        return
      }
      if (mod && key === "z" && !e.shiftKey) {
        e.preventDefault()
        if (!e.repeat) save("undo")
        return
      }
      if (!selected || mod || e.shiftKey || (e.target.closest("button,summary") && ["enter", " "].includes(key))) return
      if (
        !["arrowup", "arrowdown", "arrowleft", "arrowright", "enter", " ", "r", "s", "1", "2", "3", "4"].includes(key)
      )
        return
      e.preventDefault()
      if (key === "arrowdown" || key === "arrowup") {
        move(safeActive + (key === "arrowup" ? -1 : 1))
        return
      }
      if (key === "arrowleft") {
        if (pageStart > 0) move((pageIndex - 1) * PAGE_SIZE, false)
        return
      }
      if (key === "arrowright") {
        if (pageEnd < filtered.length) move((pageIndex + 1) * PAGE_SIZE, false)
        return
      }
      if (e.repeat) return
      const rowEl = queueRef.current?.querySelector('article[data-selected="true"]')
      if (rowEl && queueRef.current && footerRef.current) {
        const rect = rowEl.getBoundingClientRect()
        const headingHeight = headingRef.current?.offsetHeight || 0
        if (
          rect.bottom <= queueRef.current.getBoundingClientRect().top + headingHeight ||
          rect.top >= footerRef.current.getBoundingClientRect().top
        ) {
          showActive(opened)
          return
        }
      }
      if (key === " ") move(safeActive, !opened)
      else if (key === "enter") save("confirm", selected, editing(selected))
      else if (key === "r") save("confirm", selected, selected.original)
      else if (key === "s") save("skip")
      else applyChoice(selected, Number(key) - 1)
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [
    busy,
    selected,
    safeActive,
    opened,
    pageStart,
    pageEnd,
    pageIndex,
    filtered.length,
    move,
    save,
    editing,
    applyChoice,
    showActive,
  ])

  const handlePick = (row, lang) => {
    if (!picked?.text) return
    const chars = Array.from(row.text)
    const pickedLen = cpLen(picked.text)
    const pos =
      chars.slice(picked.start, picked.start + pickedLen).join("") === picked.text
        ? picked.start
        : utf16ToCp(row.text, row.text.indexOf(picked.text))
    if (pos < 0) return
    const end = pos + pickedLen
    const current = clone(editing(row))
    const rest = current.filter((t) => {
      const start = Number.isInteger(t.start) ? t.start : utf16ToCp(row.text, row.text.indexOf(t.value))
      const tEnd = Number.isInteger(t.end) ? t.end : start + cpLen(t.value)
      return start < 0 || start >= end || tEnd <= pos
    })
    rest.push({ start: pos, end, lang, value: picked.text })
    rest.sort(
      (a, b) =>
        (Number.isInteger(a.start) ? a.start : utf16ToCp(row.text, row.text.indexOf(a.value))) -
        (Number.isInteger(b.start) ? b.start : utf16ToCp(row.text, row.text.indexOf(b.value))),
    )
    draftChange(row, rest)
    window.getSelection()?.removeAllRanges()
    setPicked(null)
  }

  const handleFieldChange = (row, idx, key, value) => {
    const next = clone(editing(row))
    next[idx][key] = value
    if (key === "value" && Number.isInteger(next[idx].start)) {
      const chars = Array.from(row.text)
      const len = cpLen(value)
      if (chars.slice(next[idx].start, next[idx].start + len).join("") === value) {
        next[idx].end = next[idx].start + len
      } else {
        delete next[idx].start
        delete next[idx].end
      }
    }
    draftChange(row, next)
  }

  const handleAddField = (row) => {
    const next = [...clone(editing(row)), { lang: "latin", value: "" }]
    draftChange(row, next)
    requestAnimationFrame(() => {
      const inputs = fieldsRef.current?.querySelectorAll("input")
      inputs?.[inputs.length - 1]?.focus()
    })
  }

  const handleRemoveField = (row, idx) => {
    const next = clone(editing(row))
    next.splice(idx, 1)
    draftChange(row, next)
  }

  const doneCount = counts.confirmed + counts.same

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <AppHeader />

      <main className="flex min-h-0 min-w-0 flex-1 flex-col" inert={busy}>
        <div className="mx-auto w-full max-w-screen-2xl shrink-0 px-4 sm:px-6 lg:px-10">
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3.5 pb-1.5 sm:pt-6 sm:pb-3">
            <div className="flex items-center gap-4">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">训练集审核</h1>
              <div className="hidden items-center gap-3 text-xs text-muted-foreground md:flex">
                <span>
                  共识与确认　{fmt(doneCount)} / {fmt(counts.all)}
                </span>
                <Progress
                  value={Math.min(100, Math.max(0, (doneCount / Math.max(1, counts.all)) * 100))}
                  className="w-36"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span role="status" className="max-w-24 truncate text-xs text-muted-foreground sm:max-w-none">
                {savedLabel}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !undo}
                title={undo ? `撤销最近操作 ${undo}` : "没有可撤销的操作"}
                onClick={() => save("undo")}
              >
                <Icon name="undo" size={14} />
                <span className="hidden sm:inline">撤销</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-label="快捷键与审核说明"
                onClick={() => guideRef.current?.showModal()}
              >
                <Icon name="keyboard" size={14} />
                <span className="hidden sm:inline">快捷键</span>
              </Button>
            </div>
          </div>

          <nav
            className="flex shrink-0 justify-between overflow-x-auto border-b border-border sm:justify-start sm:gap-7"
            aria-label="审核状态"
          >
            {Object.entries(STATUSES).map(([key, label]) => {
              const activeTab = tab === key
              return (
                <button
                  type="button"
                  key={key}
                  aria-pressed={activeTab}
                  className={`flex shrink-0 flex-col items-center gap-1 border-b-2 px-1 py-1.5 text-xs whitespace-nowrap transition-colors sm:flex-row sm:gap-2 sm:px-0 sm:pt-2.5 sm:pb-3 sm:text-sm ${
                    activeTab
                      ? "border-primary font-semibold text-foreground"
                      : "border-transparent font-medium text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => {
                    setTab(key)
                    setQuery("")
                    setGroup("")
                    setRisk("")
                    setActive(0)
                    setOpened(false)
                    if (queueRef.current) queueRef.current.scrollTop = 0
                  }}
                >
                  {label}
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs ${
                      activeTab ? "bg-accent text-foreground" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {fmt(counts[key] || 0)}
                  </span>
                </button>
              )
            })}
          </nav>

          <div className="grid grid-cols-2 items-center gap-1.5 py-2 sm:flex sm:flex-wrap sm:gap-2.5 sm:pt-4 sm:pb-2.5">
            <label className="col-span-2 flex min-h-9 min-w-0 items-center gap-1.5 rounded-md border border-input bg-white px-2.5 text-sm text-muted-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring sm:w-80 lg:w-96">
              <Icon name="search" />
              <input
                ref={queryRef}
                type="search"
                value={query}
                placeholder="搜索发布名、标题或 ID"
                aria-label="搜索发布名、标题或 ID"
                className="min-h-8 min-w-0 flex-1 border-0 bg-transparent text-foreground placeholder:text-muted-foreground"
                onChange={(e) => {
                  setQuery(e.target.value)
                  setActive(0)
                  setOpened(false)
                  if (queueRef.current) queueRef.current.scrollTop = 0
                }}
              />
              <Kbd className="hidden lg:inline-block">⌘ F</Kbd>
            </label>

            <Select
              value={group || "__all__"}
              onValueChange={(next) => {
                setGroup(next === "__all__" ? "" : next)
                setActive(0)
                setOpened(false)
                if (queueRef.current) queueRef.current.scrollTop = 0
              }}
            >
              <SelectTrigger aria-label="一致程度" className="w-full sm:w-auto">
                <SelectValue placeholder="全部一致程度" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">全部一致程度</SelectItem>
                {Object.entries(GROUPS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={risk || "__all__"}
              onValueChange={(next) => {
                setRisk(next === "__all__" ? "" : next)
                setActive(0)
                setOpened(false)
                if (queueRef.current) queueRef.current.scrollTop = 0
              }}
            >
              <SelectTrigger aria-label="风险类型" className="w-full sm:w-auto">
                <SelectValue placeholder="全部风险类型" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">全部风险类型</SelectItem>
                <SelectItem value="any">有风险提示</SelectItem>
                <SelectItem value="none">无风险提示</SelectItem>
                {riskOptions.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="ml-auto hidden items-center gap-4 text-xs text-muted-foreground xl:flex">
              {Object.entries(LANGUAGES).map(([key, label]) => (
                <span key={key} className="inline-flex items-center gap-1.5">
                  <i className={`inline-block h-0.5 w-3 rounded-full ${LANG_DOT[key]}`} />
                  {label}
                </span>
              ))}
              <span className="h-3 w-px bg-border" aria-hidden="true" />
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block h-2.5 w-2.5 rounded-xs bg-success-dot" />
                新增
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block h-2.5 w-2.5 rounded-xs bg-danger-dot" />
                移除
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block h-2.5 w-2.5 rounded-xs bg-lang-dot" />
                改语言
              </span>
            </div>
          </div>
        </div>

        <section
          ref={queueRef}
          aria-label="标注列表"
          className="min-h-0 w-full flex-1 overflow-y-auto overscroll-contain border-t border-border lg:scroll-pt-10 lg:border-t-0"
        >
          <div className="mx-auto w-full max-w-screen-2xl px-4 sm:px-6 lg:px-10">
            <div
              ref={headingRef}
              className={`sticky top-0 z-10 hidden h-10 items-center border-b border-input bg-white px-2 text-xs text-muted-foreground lg:grid ${ROW_GRID_COLS}`}
            >
              <div>一致程度</div>
              <div>原始发布名</div>
              <div>latin</div>
              <div>日文</div>
              <div>中文</div>
              <div>其他</div>
              <div className="pr-3.5 text-right">操作</div>
            </div>

            <div>
              {loading ? (
                <div className="py-16 text-center text-muted-foreground">正在读取本机缓存…</div>
              ) : !visible.length ? (
                <div className="py-16 text-center text-muted-foreground">
                  没有符合条件的记录。{" "}
                  <Button
                    variant="outline"
                    className="ml-2"
                    onClick={() => {
                      setTab("all")
                      setQuery("")
                      setGroup("")
                      setRisk("")
                      setActive(0)
                      setOpened(false)
                    }}
                  >
                    查看全部
                  </Button>
                </div>
              ) : (
                visible.map((r, offset) => {
                  const i = pageStart + offset
                  const titles = editing(r)
                  const isCurrent = i === safeActive
                  const isOpen = isCurrent && opened
                  const hasDraft = Boolean(drafts[r.id])
                  const badge = r.status === "confirmed" ? "已确认" : r.status === "skipped" ? "已跳过" : ""
                  const warning = [...r.flags, r.held].filter(Boolean).join(" · ")
                  const isSuspect = queueOf(r) === "suspect"
                  const showQuickConfirm = (canSkip(r) || r.status === "skipped" || hasDraft) && !isOpen
                  const hasOriginalInChoices = r.choices.some((c) => equalTitles(c.titles, r.original))
                  const dotClass = RATIO_DOT_STYLES[isSuspect ? "split" : r.group] || RATIO_DOT_STYLES.different

                  return (
                    <article
                      key={r.id}
                      data-selected={isCurrent ? "true" : undefined}
                      className={`border-b border-border ${isCurrent ? "bg-muted/60" : ""}`}
                    >
                      {/* biome-ignore lint/a11y/noStaticElementInteractions: row has an explicit expand button and global keyboard shortcuts */}
                      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Space/Enter shortcuts are handled globally so Enter confirms instead of expanding */}
                      <div
                        className={`grid cursor-pointer items-center px-2 transition-colors hover:bg-muted/40 ${
                          isOpen
                            ? "min-h-12 grid-cols-[1fr_auto] gap-3 py-1.5 lg:grid-cols-[105px_1fr_86px]"
                            : `min-h-16 py-3 ${ROW_GRID_COLS}`
                        } ${isCurrent ? "border-l-4 border-l-primary pl-1" : ""}`}
                        onClick={() => {
                          if (!window.getSelection()?.isCollapsed) return
                          move(i, i !== safeActive || !opened)
                        }}
                      >
                        <div className="flex items-center gap-1.5 text-sm">
                          <button
                            type="button"
                            aria-label={`展开或折叠 ${r.id}`}
                            aria-expanded={isOpen}
                            className="inline-flex items-center justify-center rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                            onClick={(e) => {
                              e.stopPropagation()
                              e.currentTarget.blur()
                              move(i, i !== safeActive || !opened)
                            }}
                          >
                            <Icon name="down" className={isOpen ? "" : "-rotate-90"} />
                          </button>
                          <div title={GROUPS[r.group]}>
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                              {r.votes}/{r.total}
                            </span>
                            {badge ? (
                              <small className="ml-1.5 inline text-xs whitespace-nowrap text-muted-foreground lg:ml-0 lg:block">
                                {badge}
                              </small>
                            ) : null}
                          </div>
                          {warning ? (
                            <span className="text-danger" title={warning}>
                              <Icon name="alert" />
                            </span>
                          ) : null}
                        </div>

                        {isOpen ? (
                          <div className="hidden text-sm text-muted-foreground lg:block">标注详情</div>
                        ) : (
                          <>
                            <div className="col-span-2 text-sm leading-relaxed whitespace-pre-wrap wrap-break-word text-muted-foreground select-text lg:col-span-1">
                              <HighlightedText row={r} titles={titles} />
                              {isSuspect ? (
                                <small className="mt-0.5 block text-xs text-warn">{r.flags.join(" · ")}</small>
                              ) : null}
                            </div>

                            {COLUMNS.map((lang) => {
                              const colTitles = titles.filter((t) => t.lang === lang)
                              return (
                                <div
                                  key={lang}
                                  className={`${
                                    colTitles.length ? "grid grid-cols-[100px_1fr]" : "hidden"
                                  } col-span-2 text-sm whitespace-pre-wrap wrap-break-word lg:col-span-1 lg:block`}
                                >
                                  <span className="text-xs text-muted-foreground lg:hidden">{LANGUAGES[lang]}</span>
                                  <div className="min-w-0">
                                    {colTitles.map((t, idx) => (
                                      <div
                                        key={idx}
                                        title={`${LANGUAGES[t.lang]} · ${t.value}`}
                                        className={idx > 0 ? "mt-1.5 border-t border-border pt-1.5" : ""}
                                      >
                                        {t.value}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )
                            })}
                          </>
                        )}

                        <div
                          className={`col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-1 lg:col-start-auto lg:row-start-auto ${
                            isOpen ? "lg:col-start-3" : ""
                          }`}
                        >
                          {hasDraft ? <small className="text-xs text-muted-foreground">草稿</small> : null}
                          {showQuickConfirm ? (
                            <Button
                              size="sm"
                              variant={isCurrent ? "default" : "outline"}
                              onClick={(e) => {
                                e.stopPropagation()
                                setActive(i)
                                setOpened(false)
                                save("confirm", r, titles)
                              }}
                            >
                              <Icon name="check" size={14} />
                              确认
                            </Button>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation()
                                e.currentTarget.blur()
                                move(i, i !== safeActive || !opened)
                              }}
                            >
                              {isOpen ? (
                                "收起"
                              ) : (
                                <>
                                  <Icon name="edit" size={14} />
                                  编辑
                                </>
                              )}
                            </Button>
                          )}
                        </div>
                      </div>

                      {isOpen ? (
                        <div className="border-t border-border bg-muted/40 px-3 py-3 sm:px-6 sm:pt-3 sm:pb-4">
                          <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
                            <code className="text-xs">{r.id}</code> · {GROUPS[r.group]} · {r.total} 轮
                            {r.flags.length ? (
                              <span className="text-danger">
                                候选提示　
                                {r.flags
                                  .map((f) => (f === "历史隔离" && r.held ? `历史隔离（${r.held}）` : f))
                                  .join("、")}
                              </span>
                            ) : null}
                          </div>

                          <div
                            ref={sourceRef}
                            className="cursor-text pt-3 pb-2.5 text-lg leading-relaxed whitespace-pre-wrap wrap-break-word text-muted-foreground select-text"
                          >
                            <HighlightedText row={r} titles={titles} />
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="basis-full sm:basis-auto">划选原文以新增或替换重叠的标题</span>
                            {Object.entries(LANGUAGES).map(([lang, label]) => (
                              <Button
                                key={lang}
                                variant="outline"
                                size="xs"
                                disabled={!picked}
                                className="flex-1 disabled:border-border disabled:bg-transparent disabled:text-muted-foreground disabled:opacity-100 sm:flex-none"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => handlePick(r, lang)}
                              >
                                {label}
                              </Button>
                            ))}
                          </div>

                          <div className="grid grid-cols-1 gap-4 py-3 pb-4 lg:grid-cols-2 lg:gap-9">
                            <div className="min-w-0">
                              <h3 className="text-sm leading-9 font-semibold">选择标注</h3>
                              {!hasOriginalInChoices ? (
                                <button
                                  type="button"
                                  aria-pressed={equalTitles(titles, r.original)}
                                  className={`mb-1.5 grid w-full grid-cols-[100px_minmax(0,1fr)] justify-items-start gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors sm:grid-cols-[112px_minmax(0,1fr)] ${
                                    equalTitles(titles, r.original)
                                      ? "border-primary bg-accent"
                                      : "border-input bg-white hover:border-foreground/30 hover:bg-muted"
                                  }`}
                                  onClick={() => applyChoice(r, "base")}
                                >
                                  <span className="text-xs text-muted-foreground">原标注</span>
                                  <span>
                                    <TitleNames titles={r.original} />
                                  </span>
                                </button>
                              ) : null}
                              {r.choices.map((c, idx) => {
                                const pressed = equalTitles(titles, c.titles)
                                return (
                                  <button
                                    type="button"
                                    key={idx}
                                    aria-pressed={pressed}
                                    className={`mb-1.5 grid w-full grid-cols-[100px_minmax(0,1fr)] justify-items-start gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors sm:grid-cols-[112px_minmax(0,1fr)] ${
                                      pressed
                                        ? "border-primary bg-accent"
                                        : "border-input bg-white hover:border-foreground/30 hover:bg-muted"
                                    }`}
                                    onClick={() => applyChoice(r, idx)}
                                  >
                                    <span className="text-xs text-muted-foreground">
                                      <Kbd>{idx + 1}</Kbd> {c.rounds.length} 票{" "}
                                      {equalTitles(c.titles, r.original) ? "· 原标注" : ""}
                                      <small className="block text-xs text-muted-foreground">
                                        第 {c.rounds.join("、")} 轮
                                      </small>
                                    </span>
                                    <span>
                                      <TitleNames titles={c.titles} />
                                    </span>
                                  </button>
                                )
                              })}

                              <div className="text-xs wrap-break-word text-muted-foreground">
                                {detailError ? (
                                  detailError
                                ) : !detail ? (
                                  "加载参考中…"
                                ) : (
                                  <>
                                    <details className="pt-1.5">
                                      <summary className="cursor-pointer">外部参考 · 不计票</summary>
                                      {Object.entries(detail.refs).map(([key, values]) => (
                                        <p key={key} className="mt-1.5">
                                          {key}　{values.map(([v, l]) => `${v} (${l})`).join(" / ") || "—"}
                                        </p>
                                      ))}
                                    </details>
                                    <details className="pt-1.5">
                                      <summary className="cursor-pointer">审核历史（{detail.history.length}）</summary>
                                      {detail.history.length ? (
                                        detail.history.map((h, idx) => (
                                          <p key={idx} className="mt-1.5">
                                            {h.stamp} · {ACTIONS[h.action] || h.action}
                                            <br />
                                            <TitleNames titles={h.titles} />
                                          </p>
                                        ))
                                      ) : (
                                        <p className="mt-1.5">尚无人工操作</p>
                                      )}
                                    </details>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2.5">
                                <h3 className="text-sm leading-9 font-semibold">最终标题</h3>
                                <div className="flex-1" />
                                <Button variant="outline" size="xs" onClick={() => draftChange(r, initialTitles(r))}>
                                  重置编辑
                                </Button>
                              </div>
                              <div ref={fieldsRef}>
                                {titles.map((t, idx) => (
                                  <div className="mb-2 flex items-center gap-1.5" key={idx}>
                                    <Select
                                      value={t.lang}
                                      onValueChange={(next) => handleFieldChange(r, idx, "lang", next)}
                                    >
                                      <SelectTrigger aria-label={`标题 ${idx + 1} 的语言`} className="h-9">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {Object.entries(LANGUAGES).map(([k, v]) => (
                                          <SelectItem key={k} value={k}>
                                            {v}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                    <Input
                                      value={t.value}
                                      aria-label={`标题 ${idx + 1}`}
                                      spellCheck={false}
                                      placeholder="输入原文中的连续片段"
                                      className="h-9 flex-1 text-base sm:text-sm"
                                      onChange={(e) => handleFieldChange(r, idx, "value", e.target.value)}
                                    />
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      aria-label={`移除标题 ${idx + 1}`}
                                      onClick={() => handleRemoveField(r, idx)}
                                    >
                                      <Icon name="close" />
                                    </Button>
                                  </div>
                                ))}
                              </div>
                              <Button variant="outline" onClick={() => handleAddField(r)}>
                                <Icon name="plus" />
                                添加标题
                              </Button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
                            {["confirmed", "skipped"].includes(r.status) ? (
                              <Button
                                variant="outline"
                                onClick={() => save("restore", r)}
                                className="flex-1 sm:flex-none"
                              >
                                恢复到审核前
                              </Button>
                            ) : null}
                            <div className="hidden flex-1 sm:block" />
                            {canSkip(r) ? (
                              <Button variant="outline" onClick={() => save("skip", r)} className="flex-1 sm:flex-none">
                                暂时跳过
                              </Button>
                            ) : null}
                            <Button
                              variant="outline"
                              onClick={() => save("confirm", r, r.original)}
                              className="flex-1 sm:flex-none"
                            >
                              保留原标注
                            </Button>
                            <Button
                              variant="default"
                              onClick={() => save("confirm", r, titles)}
                              className="flex-1 sm:flex-none"
                            >
                              确认并下一条 ↵
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </article>
                  )
                })
              )}
            </div>
          </div>
        </section>

        <footer ref={footerRef} className="shrink-0 border-t border-border bg-white text-xs text-muted-foreground">
          <div className="mx-auto flex min-h-13 w-full max-w-screen-2xl items-center justify-between gap-2.5 px-4 sm:px-6 lg:px-10">
            <span>
              {filtered.length ? `${fmt(pageStart + 1)} – ${fmt(pageEnd)}，共 ${fmt(filtered.length)} 条` : "0 条"}
            </span>
            <div className="hidden items-center gap-1 xl:flex">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> 切换　<Kbd>←</Kbd>
              <Kbd>→</Kbd> 翻页　<Kbd>空格</Kbd> 详情　<Kbd>R</Kbd> 保留　<Kbd>S</Kbd> 跳过　<Kbd>↵</Kbd> 确认
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="xs"
                aria-label="上一页"
                disabled={!pageStart}
                onClick={() => move((pageIndex - 1) * PAGE_SIZE, false)}
              >
                <Icon name="left" />
              </Button>
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  aria-label="页码"
                  min={1}
                  max={pageCount}
                  value={pageInput}
                  className="w-11 px-1 py-1 text-center text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={() => {
                    const target = Math.min(pageCount, Math.max(1, Math.floor(Number(pageInput) || 1)))
                    setPageInput(String(target))
                    if (target - 1 !== pageIndex) move((target - 1) * PAGE_SIZE, false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur()
                  }}
                />
                / <span>{pageCount}</span>
              </div>
              <Button
                variant="outline"
                size="xs"
                aria-label="下一页"
                disabled={pageEnd >= filtered.length}
                onClick={() => move((pageIndex + 1) * PAGE_SIZE, false)}
              >
                <Icon name="right" />
              </Button>
            </div>
          </div>
        </footer>
      </main>

      <dialog
        ref={guideRef}
        className="m-auto w-full max-w-lg rounded-xl border-0 bg-white p-6 text-foreground backdrop:bg-foreground/35"
      >
        <div className="flex items-center justify-between gap-2.5">
          <h2 className="text-lg font-semibold">审核说明</h2>
          <Button variant="outline" size="icon" aria-label="关闭" onClick={() => guideRef.current?.close()}>
            <Icon name="close" />
          </Button>
        </div>
        <p className="mt-3 text-muted-foreground">
          仅使用前四轮已有的 group/auto-deepseek
          缓存。分母是实际轮数，分子是相同答案的最高票数。英文与罗马音合并计票，确认时统一保存为
          latin。撤销和恢复时也统一使用 latin。
        </p>
        <p className="mt-3 text-muted-foreground">
          过半时预填票数最高的候选，否则预填原标注。风险提示涵盖所有候选。绿色、红色和黄色标记表示与审核前标注的差异。点开一行可划选原文、编辑、查看参考与历史。
        </p>
        <p className="mt-3 text-muted-foreground">
          共识存疑列出季度、OVA、剧场版或历史隔离提示。预填时去掉标题末尾从 S02E03
          等集数编码截取的季号及第一季标记。独立 S2 留给你判断，保留标题里的 Season
          2、第二季等。原标注和各轮候选仍可选。
        </p>
        <p className="mt-3 text-muted-foreground">
          确认后立即更新本机 train.jsonl。跳过仅记录进度。撤销作用于最近一次操作，跨页面和重启有效。
        </p>
        <dl className="mt-4 grid grid-cols-[1fr_auto] gap-2 border-t border-border pt-4">
          <dt>确认并下一条</dt>
          <dd className="text-right">Enter</dd>
          <dt>采用原标注并确认</dt>
          <dd className="text-right">R</dd>
          <dt>选取候选</dt>
          <dd className="text-right">1 – 4</dd>
          <dt>暂时跳过</dt>
          <dd className="text-right">S</dd>
          <dt>上一条 / 下一条</dt>
          <dd className="text-right">↑ / ↓</dd>
          <dt>上一页 / 下一页</dt>
          <dd className="text-right">← / →</dd>
          <dt>展开 / 折叠</dt>
          <dd className="text-right">Space</dd>
          <dt>搜索</dt>
          <dd className="text-right">⌘ / Ctrl + F</dd>
          <dt>撤销</dt>
          <dd className="text-right">⌘ / Ctrl + Z</dd>
        </dl>
      </dialog>
    </div>
  )
}
