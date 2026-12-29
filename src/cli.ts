import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createDimeStallMcpServer } from "./server.js";

async function main() {
  const server = createDimeStallMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("DimeStall MCP server running on stdio (read-only setup assistant)");
}

main().catch((err) => {
  console.error("Failed to start @dimestall/mcp:", err);
  process.exit(1);
});
