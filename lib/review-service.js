import { randomUUID } from "node:crypto"

import { getDetail, getReviewHistory, getRows, writeReviews } from "./review-store.js"

function counts(keys) {
  const totals = new Map()
  for (const key of keys) totals.set(key, (totals.get(key) ?? 0) + 1)
  return Object.fromEntries(totals)
}

export async function reviewStats() {
  const { rows, version } = await getRows()
  const pending = rows.filter((r) => r.status === "pending")
  return {
    version,
    total: rows.length,
    status: counts(rows.map((r) => r.status)),
    pendingGroups: counts(pending.map((r) => r.group)),
    pendingFlags: counts(pending.flatMap((r) => r.flags)),
  }
}

export async function listReviews({ status, group, source, flag, query, offset, limit }) {
  const { rows, version } = await getRows()
  const matches = rows.filter(
    (r) =>
      (status === "all" || r.status === status) &&
      (!group || group === r.group) &&
      (!source || source === r.source) &&
      (!flag || r.flags.includes(flag)) &&
      (!query || r.text.toLowerCase().includes(query.toLowerCase())),
  )
  return {
    version,
    total: matches.length,
    items: matches.slice(offset, offset + limit).map(({ original, choices, ...row }) => row),
  }
}

export async function reviewDetail({ id }) {
  const { rows, version } = await getRows()
  const row = rows.find((r) => r.id === id)
  if (!row) throw new Error("未知训练记录")
  return { version, ...row, ...(await getDetail(id)) }
}

export async function reviewHistory({ id, source, batchId, offset, limit }) {
  const { version, events } = await getReviewHistory()
  const matches = events
    .reverse()
    .filter((e) => (!id || e.id === id) && (!source || e.source === source) && (!batchId || e.batchId === batchId))
  return { version, total: matches.length, items: matches.slice(offset, offset + limit) }
}

function batch(version, select) {
  return writeReviews(version, "mcp", ({ apply, events }) => {
    const batchId = randomUUID()
    const seen = new Set()
    const results = select(events).map(({ id, action, titles, reason, target }) => {
      try {
        if (seen.has(id)) throw new Error("批次内记录重复")
        seen.add(id)
        if (action === "edit" && !titles?.length) throw new Error("edit 需要完整 titles")
        if (action !== "edit" && titles) throw new Error("仅 edit 可传 titles")
        if (!["confirm", "undo"].includes(action) && !reason) throw new Error("请填写审核理由")
        return apply({
          id,
          action: ["accept", "edit"].includes(action) ? "confirm" : action,
          decision: action,
          titles,
          reason,
          batchId,
          target,
        })
      } catch (error) {
        return { id, error: error.message }
      }
    })
    return { batchId, results }
  })
}

export function submitReviews({ version, items }) {
  return batch(version, () => items)
}

export function undoReviews({ version, seq, batchId }) {
  return batch(version, (events) => {
    if (!!seq === !!batchId) throw new Error("请指定 seq 或 batchId 其中一项")
    const matches = events.filter(
      (e) => e.source === "mcp" && e.undoOf === null && (seq ? e.seq === seq : e.batchId === batchId),
    )
    if (!matches.length) throw new Error("未找到对应的 MCP 审核")
    return matches.reverse().map((target) => ({ id: target.id, action: "undo", target }))
  })
}
