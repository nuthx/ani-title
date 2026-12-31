import { promises as fs } from "node:fs"
import path from "node:path"

const root = process.cwd()
const trainFile = path.join(root, "datasets/train.jsonl")
const testFile = path.join(root, "datasets/test.jsonl")
const sourceDir = path.join(root, "experiments/clean_multi_flash")
const baselineFile = path.join(sourceDir, "train.before.jsonl")
const quarantineFile = path.join(root, "experiments/clean_multi_verified/quarantine.jsonl")
const stateFile = path.join(root, "experiments/human_review/review-state.json")
const refsDir = path.join(root, "experiments/train_preds")
const MODEL = "group/auto-deepseek"
const EXTERNAL = ["ani", "att-season", "bgm"]
const LANGUAGES = new Set(["japanese", "chinese", "latin", "unknown"])

const META_RE =
  /(?:^|[\s._\-[(\]])(?:1080p|720p|2160p|480p|[xh]\.?26[45]|hevc|avc|flac|aac|opus|bdrip|bdremux|bluray|web-dl|webrip|10bit|hi10p|ma10p)(?:$|[\s._\-[)\]])/i
const KANA_RE = /[ぁ-ゖァ-ヺ]/

const PATTERNS = {
  "季度或 Part 减少":
    /(?<![a-z])(?:s[ ._-]*\d{1,2}(?!\d)|season[ ._-]*\d+|\d+(?:st|nd|rd|th)[ ._-]*season|part[ ._-]*\d+)|第[一二三四五六七八九十0-9]+[季期]/gi,
  "OVA / OAD 减少": /(?<![a-z])(?:ova|oad|oav)(?![a-z])/gi,
  剧场版标记减少: /(?<![a-z])(?:movie|film)(?![a-z])|劇場版|剧场版|映画/gi,
}

const HOLD = {
  reverted_alias_limit: "别名超限",
  reverted_language_conflict: "语言冲突",
  reverted_test_overlap: "测试集重叠",
  hold_cross_check: "交叉检查分歧",
  hold_empty: "空标题",
  hold_ambiguous_language: "语言不明确",
  hold_alias_loss: "别名减少",
  hold_truncated_or_ambiguous: "截断或歧义",
  hold_movie_or_subtitle_loss: "剧场版或副标题减少",
  hold_duplicate_season: "重复季度",
}

const cache = {
  base: null,
  testRows: null,
  blocked: null,
  refs: null,
  refsKey: null,
}

const clone = (value) => JSON.parse(JSON.stringify(value))
const normalizeLang = (lang) => (lang === "romaji" || lang === "english" ? "latin" : lang)
const normalizeTitle = (t) => {
  const out = {}
  if (Number.isInteger(t.start) && t.start >= 0) out.start = t.start
  if (Number.isInteger(t.end) && t.end >= 0) out.end = t.end
  out.lang = normalizeLang(t.lang)
  out.value = t.value
  return out
}
const normalizeTitles = (titles) => titles.map(normalizeTitle)
const signature = (titles) => JSON.stringify(titles.map(normalizeTitle))
const normTitle = (title) => title.value.normalize("NFKC").toLowerCase()

function collectKey(text) {
  let value = text.normalize("NFKC").toLowerCase()
  value = value.replace(/\b(?:[a-f0-9]{8}|\d{3,4}p|\d+x\d+|[xh]\.?26[45]|hevc|flac|aac)\b/g, " ")
  value = value.replace(/(?<= - )\d{1,4}(?:v\d)?\b|\be\d{2,3}\b|(?<=\[)\d{2,3}(?=\])/g, " ")
  return value.replace(/[^\p{L}\p{N}_]+/gu, "")
}

function rowAliases(row) {
  const keys = new Set()
  for (const title of row.titles) {
    const k = collectKey(title.value)
    if (k) keys.add(k)
    let stripped = title.value.normalize("NFKC").toLowerCase()
    stripped = stripped.replace(/[\s._-]+(?:s\d{1,2}|season[ ._-]*\d+|\d+(?:st|nd|rd|th) season)$/i, "")
    const alnum = stripped.replace(/[^\p{L}\p{N}]+/gu, "")
    if (alnum) keys.add(alnum)
  }
  return keys
}

function hasOverlap(setA, setB) {
  for (const item of setA) {
    if (setB.has(item)) return true
  }
  return false
}

function suspicious(titles) {
  const reasons = new Set()
  if (!titles.length) reasons.add("empty")
  for (const title of titles) {
    if (META_RE.test(title.value)) reasons.add("metadata")
    if (KANA_RE.test(title.value) && title.lang !== "japanese" && title.lang !== "unknown") {
      reasons.add("kana_language")
    }
  }
  return reasons
}

function detectRisks(original, titles) {
  if (!titles.length) return new Set(["空标题"])
  const before = original.map((t) => t.value).join(" / ")
  const after = titles.map((t) => t.value).join(" / ")
  const result = new Set()
  if (titles.length < original.length) result.add("别名减少或合并")
  for (const [name, pattern] of Object.entries(PATTERNS)) {
    const beforeCount = (before.match(pattern) || []).length
    const afterCount = (after.match(pattern) || []).length
    if (beforeCount > afterCount) result.add(name)
  }
  if (/season[ ._-]*(?:s\d+|\d+[ ._-]+s\d+)/i.test(after)) {
    result.add("疑似重复季度")
  }
  for (const title of original) {
    const parts = title.value.split(/\s+[-–—]\s+|[:：]/)
    if (parts.length > 1 && parts.slice(1).some((part) => part.trim() && !after.includes(part.trim()))) {
      result.add("副标题可能缩短")
    }
  }
  if (suspicious(titles).size) result.add("语言或规格可疑")
  return result
}

function defaultStatus(item) {
  return item.group === "same" ? "same" : "pending"
}

async function readJsonl(file) {
  const content = await fs.readFile(file, "utf8")
  return content
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const row = JSON.parse(line)
      if (Array.isArray(row.titles)) row.titles = normalizeTitles(row.titles)
      return row
    })
}

async function loadTestData() {
  if (cache.testRows && cache.blocked) return { testRows: cache.testRows, blocked: cache.blocked }
  const testRows = await readJsonl(testFile)
  const blocked = new Set()
  for (const row of testRows) {
    for (const alias of rowAliases(row)) blocked.add(alias)
  }
  cache.testRows = testRows
  cache.blocked = blocked
  return { testRows, blocked }
}

async function loadBase() {
  if (cache.base) return cache.base
  const [{ blocked }, baselineRows, rounds, quarantineRows] = await Promise.all([
    loadTestData(),
    readJsonl(baselineFile),
    Promise.all([0, 1, 2, 3].map((i) => readJsonl(path.join(sourceDir, `round-${i}.jsonl`)))),
    readJsonl(quarantineFile),
  ])

  const heldById = new Map(quarantineRows.map((r) => [r.id, r.source]))
  const votes = new Map()
  for (let i = 0; i < rounds.length; i += 1) {
    for (const item of rounds[i]) {
      if (item.model !== MODEL) continue
      const list = votes.get(item.id) || []
      list.push({ round: i + 1, titles: normalizeTitles(item.titles) })
      votes.set(item.id, list)
    }
  }

  cache.base = baselineRows.map((row) => {
    const original = [...row.titles].sort((a, b) => row.text.indexOf(a.value) - row.text.indexOf(b.value))
    const roundsForRow = (votes.get(row.id) || []).map((entry) => ({
      round: entry.round,
      titles: [...entry.titles].sort((a, b) => row.text.indexOf(a.value) - row.text.indexOf(b.value)),
    }))
    const originalSig = signature(original)
    const buckets = new Map()
    const warnings = new Set()

    for (const entry of roundsForRow) {
      const key = signature(entry.titles)
      const bucket = buckets.get(key) || { titles: entry.titles, rounds: [] }
      bucket.rounds.push(entry.round)
      buckets.set(key, bucket)
      if (key !== originalSig) {
        for (const risk of detectRisks(original, entry.titles)) warnings.add(risk)
        if (hasOverlap(rowAliases({ titles: entry.titles }), blocked)) warnings.add("测试集重叠")
      }
    }

    const choices = [...buckets.values()].sort((a, b) => b.rounds.length - a.rounds.length)
    const total = roundsForRow.length
    const top = choices[0]
    const votesCount = top ? top.rounds.length : 0
    const suggested = top && votesCount * 2 > total ? clone(top.titles) : clone(original)

    let group
    if (!total || votesCount * 2 <= total) group = "split"
    else if (votesCount < total) group = "majority"
    else if (signature(suggested) === originalSig && !suspicious(original).size) group = "same"
    else group = "different"

    const heldRaw = heldById.get(row.id)
    if (heldRaw) warnings.add("历史隔离")
    if (suspicious(original).size) warnings.add("原标注可疑")

    return {
      id: row.id,
      text: row.text,
      original,
      choices,
      suggested,
      group,
      total,
      votes: votesCount,
      flags: [...warnings].sort(),
      held: heldRaw ? HOLD[heldRaw] || heldRaw : null,
    }
  })
  return cache.base
}

async function loadRefs() {
  const stats = await Promise.all(
    EXTERNAL.map(async (name) => {
      const file = path.join(refsDir, `${name}.pred.json`)
      try {
        const st = await fs.stat(file)
        return { name, file, mtimeMs: st.mtimeMs }
      } catch (error) {
        if (error.code === "ENOENT") return { name, file, mtimeMs: null }
        throw error
      }
    }),
  )
  const key = stats.map((item) => `${item.name}:${item.mtimeMs ?? "missing"}`).join("|")
  if (cache.refs && cache.refsKey === key) return cache.refs

  const refs = {}
  await Promise.all(
    stats.map(async ({ name, file, mtimeMs }) => {
      refs[name] = mtimeMs === null ? {} : JSON.parse(await fs.readFile(file, "utf8"))
    }),
  )
  cache.refs = refs
  cache.refsKey = key
  return refs
}

async function loadState() {
  try {
    const parsed = JSON.parse(await fs.readFile(stateFile, "utf8"))
    const events = Array.isArray(parsed.events)
      ? parsed.events.map((e, i) => ({
          ...e,
          source: e.source ?? "human",
          reviewer: e.reviewer === undefined ? "human" : e.reviewer,
          seq: e.seq ?? i + 1,
          id: e.id,
          action: e.action,
          status: e.status,
          titles: normalizeTitles(e.titles || []),
          undoOf: e.undoOf ?? null,
          stamp: e.stamp,
        }))
      : []
    const nextSeq = parsed.nextSeq ?? (events.at(-1)?.seq || 0) + 1
    return { version: parsed.version ?? 0, nextSeq, events }
  } catch (err) {
    if (err.code === "ENOENT") return { version: 0, nextSeq: 1, events: [] }
    throw err
  }
}

async function saveState(value) {
  await fs.mkdir(path.dirname(stateFile), { recursive: true })
  const tmp = `${stateFile}.tmp`
  await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`)
  await fs.rename(tmp, stateFile)
}

function lastActiveEvent(events) {
  const undone = new Set(events.filter((e) => e.undoOf != null).map((e) => e.undoOf))
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i]
    if (event.undoOf == null && !undone.has(event.seq)) return event
  }
  return null
}

function findAllCodePointOffsets(chars, valueChars) {
  const positions = []
  const n = valueChars.length
  const limit = chars.length - n
  for (let i = 0; i <= limit; i += 1) {
    let ok = true
    for (let j = 0; j < n; j += 1) {
      if (chars[i + j] !== valueChars[j]) {
        ok = false
        break
      }
    }
    if (ok) positions.push(i)
  }
  return positions
}

function validateAndOrderTitles(text, titles) {
  if (!Array.isArray(titles) || !titles.length) {
    throw new Error("请至少保留一个标题")
  }
  const chars = Array.from(text)
  const occupied = new Uint8Array(chars.length)
  const spans = []
  const withStart = []
  const withoutStart = []

  for (const item of titles) {
    if (!item || typeof item !== "object" || typeof item.value !== "string" || typeof item.lang !== "string") {
      throw new Error("标题格式不正确")
    }
    const lang = normalizeLang(item.lang)
    const value = item.value
    if (!value.trim()) throw new Error("标题不能为空，请补全或移除空白输入框")
    if (value !== value.trim()) throw new Error(`标题首尾不能包含空白：${value}`)
    if (!LANGUAGES.has(lang)) throw new Error(`语言无效：${lang}`)
    const valueChars = Array.from(value)
    if (Number.isInteger(item.start) && item.start >= 0) {
      if (item.end !== undefined && item.end !== item.start + valueChars.length) {
        throw new Error(`标题区间长度与文本不一致：${value}`)
      }
      withStart.push({ lang, value, valueChars, start: item.start })
    } else {
      withoutStart.push({ lang, value, valueChars })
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
    if (chars.slice(item.start, end).join("") !== item.value) {
      throw new Error(`无法在指定位置定位：${item.value}`)
    }
    if (!isFree(item.start, end)) {
      throw new Error(`标题重叠：${item.value}`)
    }
    claim(item.start, end)
    spans.push({ start: item.start, end, lang: item.lang, value: item.value })
  }

  for (const item of [...withoutStart].sort((a, b) => b.valueChars.length - a.valueChars.length)) {
    const matches = findAllCodePointOffsets(chars, item.valueChars).filter((pos) =>
      isFree(pos, pos + item.valueChars.length),
    )
    if (matches.length !== 1) {
      throw new Error(`无法在原文中唯一定位：${item.value}`)
    }
    const start = matches[0]
    const end = start + item.valueChars.length
    claim(start, end)
    spans.push({ start, end, lang: item.lang, value: item.value })
  }

  spans.sort((a, b) => a.start - b.start)
  return spans.map(({ start, end, lang, value }) => ({ start, end, lang, value }))
}

function checkDatasetConstraints(rowIndex, updatedRow, trainRows, testRows, blocked) {
  const keys = rowAliases(updatedRow)
  const overlapped = [...keys].filter((k) => blocked.has(k)).sort()
  if (overlapped.length) {
    throw new Error(`与测试集别名重叠：${overlapped.join(", ")}`)
  }
  const counts = new Map()
  for (let i = 0; i < trainRows.length; i += 1) {
    const row = i === rowIndex ? updatedRow : trainRows[i]
    for (const key of rowAliases(row)) {
      counts.set(key, (counts.get(key) || 0) + 1)
    }
  }
  for (const key of keys) {
    if ((counts.get(key) || 0) > 4) {
      throw new Error(`别名 ${key} 已达到 4 次上限`)
    }
  }
  const langs = new Map()
  const addLangs = (row) => {
    for (const title of row.titles) {
      const k = normTitle(title)
      let set = langs.get(k)
      if (!set) {
        set = new Set()
        langs.set(k, set)
      }
      set.add(title.lang)
    }
  }
  for (let i = 0; i < trainRows.length; i += 1) {
    addLangs(i === rowIndex ? updatedRow : trainRows[i])
  }
  for (const row of testRows) addLangs(row)
  const conflicts = []
  for (const title of updatedRow.titles) {
    const k = normTitle(title)
    const set = langs.get(k)
    if (set && set.size > 1) conflicts.push(k)
  }
  if (conflicts.length) {
    throw new Error(`同名语言冲突：${[...new Set(conflicts)].join(", ")}`)
  }
}

export async function getRows() {
  const saved = await loadState()
  const [rows, current] = await Promise.all([loadBase(), readJsonl(trainFile)])
  const currentById = new Map(current.map((r) => [r.id, r]))
  const latest = new Map(saved.events.map((event) => [event.id, event]))
  const last = lastActiveEvent(saved.events)
  return {
    version: saved.version,
    undo: last ? last.id : null,
    rows: rows
      .filter((row) => currentById.has(row.id))
      .map((row) => ({
        ...clone(row),
        status: latest.get(row.id)?.status ?? defaultStatus(row),
        source: latest.get(row.id)?.reviewer ?? null,
        current: currentById.get(row.id).titles,
      })),
  }
}

export async function getDetail(id) {
  const [saved, allRefs] = await Promise.all([loadState(), loadRefs()])
  const refs = {}
  for (const name of EXTERNAL) {
    const pred = allRefs[name]?.[id] || []
    refs[name] = pred.map(([value, lang]) => [value, normalizeLang(lang)])
  }
  const history = saved.events.filter((e) => e.id === id).reverse()

  return { refs, history }
}

export async function getReviewHistory() {
  return loadState()
}

export async function saveReview(body) {
  return writeReviews(body.version, "human", ({ apply }) =>
    apply({ action: body.action, id: body.id, titles: body.titles }),
  )
}

export async function writeReviews(version, source, run) {
  const lock = `${stateFile}.lock`
  await fs.mkdir(path.dirname(stateFile), { recursive: true })
  try {
    await fs.mkdir(lock)
  } catch (error) {
    if (error.code === "EEXIST") throw new Error("其他审核正在保存，请稍后刷新重试")
    throw error
  }
  try {
    const [base, rows, saved, { testRows, blocked }] = await Promise.all([
      loadBase(),
      readJsonl(trainFile),
      loadState(),
      loadTestData(),
    ])
    if (version !== saved.version) throw new Error("审核记录已更新，请刷新后再操作")
    const byId = new Map(base.map((item) => [item.id, item]))
    const indices = new Map(rows.map((row, i) => [row.id, i]))
    const latest = new Map(saved.events.map((event) => [event.id, event]))
    let changed = false

    function apply({ action, id, titles, target, decision, reason, batchId }) {
      if (action === "undo") {
        target ??= lastActiveEvent(saved.events)
        if (!target) throw new Error("没有可以撤销的操作")
        id = target.id
        if (lastActiveEvent(saved.events.filter((event) => event.id === id)) !== target) {
          throw new Error("操作已撤销或存在后续审核")
        }
      }
      const item = byId.get(id)
      const index = indices.get(id)
      if (!item || index === undefined) throw new Error("未知训练记录")
      const row = rows[index]
      const previous = latest.get(id)
      const before = {
        status: previous?.status ?? defaultStatus(item),
        titles: row.titles,
        reviewer: previous?.reviewer ?? null,
      }
      if (source === "mcp" && before.status === "confirmed" && before.reviewer === "human") {
        throw new Error("人工已确认，不能覆盖")
      }
      let status
      let reviewer = source
      if (action === "undo") {
        const prior = target.before ?? lastActiveEvent(saved.events.filter((e) => e.id === id && e.seq < target.seq))
        status = prior?.status ?? defaultStatus(item)
        titles = prior?.titles ?? item.original
        reviewer = prior?.reviewer ?? null
      } else if (action === "skip") {
        if (before.status === "confirmed") throw new Error("已确认记录请使用恢复原标注")
        status = "skipped"
        titles = row.titles
      } else if (action === "restore") {
        status = defaultStatus(item)
        titles = item.original
      } else if (action === "confirm") {
        status = "confirmed"
        if (decision === "confirm") titles = row.titles
        if (decision === "accept") {
          if (item.votes * 2 <= item.total) throw new Error("没有多数建议，请明确提交标注")
          titles = item.suggested
        }
      } else throw new Error("未知操作")

      const current = validateAndOrderTitles(row.text, titles)
      if (signature(current) !== signature(row.titles)) {
        const updated = { ...row, titles: current }
        checkDatasetConstraints(index, updated, rows, testRows, blocked)
        rows[index] = updated
        changed = true
      }
      const event = {
        seq: saved.nextSeq++,
        id,
        action,
        status,
        titles: current,
        before,
        source,
        reviewer,
        decision,
        reason,
        batchId,
        undoOf: target?.seq ?? null,
        stamp: new Date().toLocaleString("sv-SE").replace("T", " "),
      }
      saved.events.push(event)
      latest.set(id, event)
      saved.version += 1
      return { version: saved.version, seq: event.seq, id, status, current }
    }

    const result = run({ apply, events: saved.events })
    if (changed) {
      const tmp = `${trainFile}.tmp`
      await fs.writeFile(tmp, `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`)
      await fs.rename(tmp, trainFile)
    }
    if (saved.version !== version) await saveState(saved)
    return { ...result, version: saved.version, undo: lastActiveEvent(saved.events)?.id ?? null }
  } finally {
    await fs.rmdir(lock)
  }
}
