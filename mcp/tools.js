import { z } from "zod"

import {
  listReviews,
  reviewDetail,
  reviewHistory,
  reviewStats,
  submitReviews,
  undoReviews,
} from "../lib/review-service.js"

const source = z.enum(["human", "mcp"])
const page = { offset: z.int().min(0).default(0), limit: z.int().min(1).max(50).default(20) }
const version = z.int().min(0).describe("刚读取的审核版本，冲突时重新读取并核对")
const title = z.strictObject({
  value: z.string(),
  lang: z.enum(["japanese", "chinese", "latin", "unknown"]),
  start: z.int().min(0).optional(),
  end: z.int().min(0).optional(),
})
const item = z.strictObject({
  id: z.string(),
  action: z.enum(["confirm", "accept", "edit", "skip", "restore"]),
  titles: z.array(title).optional(),
  reason: z.string().trim().optional(),
})

export const queries = {
  review_stats: {
    description: "训练集审核进度、待审分组与风险分布",
    inputSchema: {},
    run: reviewStats,
  },
  review_list: {
    description: "按当前状态、审核来源、投票分组、风险和原文筛选。处理待审队列后从 offset 0 重新获取。",
    inputSchema: {
      ...page,
      status: z.enum(["pending", "same", "confirmed", "skipped", "all"]).default("pending"),
      group: z.enum(["same", "different", "majority", "split"]).optional(),
      source: source.optional(),
      flag: z.string().optional(),
      query: z.string().optional(),
    },
    run: listReviews,
  },
  review_detail: {
    description: "单条训练样本、原标注、候选、外部预测和审核历史",
    inputSchema: { id: z.string() },
    run: reviewDetail,
  },
  review_history: {
    description: "按时间倒序查看审核前后标注、操作编号 seq、批次和理由，旧记录可能缺少修改前信息",
    inputSchema: { ...page, id: z.string().optional(), source: source.optional(), batchId: z.string().optional() },
    run: reviewHistory,
  },
}

export const actions = {
  review_submit: {
    description:
      "直接保存 1–50 条训练集审核。confirm 确认当前值，accept 采纳多数建议，edit 提交完整 titles，skip 留待人工，restore 恢复基准。除 confirm 外需 reason。逐条检查 results 中的 error。",
    inputSchema: { version, items: z.array(item).min(1).max(50) },
    run: submitReviews,
  },
  review_undo: {
    description: "按 seq 或 batchId 撤销 MCP 审核，二选一。已撤销或有后续有效审核的记录会返回 error。",
    inputSchema: { version, seq: z.int().positive().optional(), batchId: z.string().min(1).optional() },
    run: undoReviews,
  },
}
