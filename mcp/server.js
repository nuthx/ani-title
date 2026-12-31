import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"

// The shared review store resolves dataset paths at import time.
process.chdir(fileURLToPath(new URL("../", import.meta.url)))
const { queries, actions } = await import("./tools.js")
const instructions = await readFile(new URL("../docs/ANNOTATION.md", import.meta.url), "utf8")
const server = new McpServer({ name: "ani-title", version: "1.0.0" }, { instructions })
server.registerResource("guidelines", "ani-title://guidelines", { mimeType: "text/markdown" }, (uri) => ({
  contents: [{ uri: uri.href, mimeType: "text/markdown", text: instructions }],
}))
for (const [name, { run, ...config }] of Object.entries({ ...queries, ...actions })) {
  server.registerTool(
    name,
    { ...config, annotations: { readOnlyHint: name in queries, openWorldHint: false } },
    async (args) => {
      try {
        const data = await run(args)
        return { content: [{ type: "text", text: JSON.stringify(data) }] }
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: error.message }] }
      }
    },
  )
}
await server.connect(new StdioServerTransport())
