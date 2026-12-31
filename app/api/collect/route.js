const HTML_ENTITIES = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
}

function decodeHtml(value) {
  return value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|[a-z]+);/gi, (entity, hex, dec) => {
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16))
    if (dec) return String.fromCodePoint(Number.parseInt(dec, 10))
    return HTML_ENTITIES[entity.toLowerCase()] ?? entity
  })
}

function parseListings(html, query, page) {
  const rows = []
  const pattern = /href="\/view\/(\d+)"\s+title="([^"]+)"/g
  for (const match of html.matchAll(pattern)) {
    rows.push({ id: `nyaa-${match[1]}`, text: decodeHtml(match[2]), query, page })
  }
  return rows
}

export async function POST(request) {
  const { query, page = 1 } = await request.json().catch(() => ({}))
  if (!query?.trim()) return Response.json({ error: "请输入搜索关键词" }, { status: 400 })
  const url = new URL("https://nyaa.si/")
  url.search = new URLSearchParams({ f: "0", c: "1_0", q: query.trim(), p: String(page) }).toString()
  try {
    const response = await fetch(url, { headers: { "user-agent": "AniTitle/1.0" }, signal: AbortSignal.timeout(25000) })
    if (!response.ok) throw new Error(`采集站返回 ${response.status}`)
    const rows = parseListings(await response.text(), query.trim(), page)
    return Response.json({ rows, total: rows.length })
  } catch (error) {
    return Response.json({ error: `采集失败：${error.message}` }, { status: 502 })
  }
}
