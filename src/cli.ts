import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createToolsGarageMcpServer } from "./server.js";

async function main() {
  const server = createToolsGarageMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Tools Garage MCP server running on stdio (read-only setup assistant)");
}

main().catch((err) => {
  console.error("Failed to start @tools-garage/mcp:", err);
  process.exit(1);
});
