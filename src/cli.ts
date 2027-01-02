import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  clearStoredCredential,
  fetchCreatorWhoami,
  getDefaultCredentialsFilePath,
  pollDeviceAuth,
  startDeviceAuth,
} from "./auth-store.js";
import { normalizeIssuer } from "./knowledge.js";
import { createDimeStallMcpServer } from "./server.js";

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && args[idx + 1] && !args[idx + 1]!.startsWith("--")) {
    return args[idx + 1];
  }
  const prefix = `${flag}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

async function runLogin(args: string[]) {
  const issuer = normalizeIssuer(parseFlag(args, "--issuer"));
  const clientName = parseFlag(args, "--client") || "@dimestall/mcp CLI";

  console.log(`\nConnecting @dimestall/mcp to ${issuer} (24h draft-only token)...`);
  const started = await startDeviceAuth({ issuer, clientName });
  if (!started.ok) {
    console.error(`Error: ${started.message}`);
    process.exit(1);
  }

  console.log("\n1. Open this URL in your browser:");
  console.log(`   ${started.verificationUriComplete}`);
  console.log(`\n2. Verify the code matches:  ${started.userCode}`);
  console.log("   Scopes: listings:read, listings:write (Draft-Only · 24h auto-expiry)\n");
  console.log("Waiting for browser approval (press Ctrl+C to cancel)...");

  const deadline = Date.now() + started.expiresIn * 1000;
  let intervalMs = Math.max(2500, started.interval * 1000);

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs));
    const poll = await pollDeviceAuth({
      issuer,
      deviceCode: started.deviceCode,
    });

    if (!poll.ok) {
      console.error(`\nError: ${poll.message}`);
      process.exit(1);
    }

    if (poll.status === "approved") {
      console.log(`\n✓ ${poll.message}`);
      console.log(`  Saved locally (0600): ${poll.storedAt}`);
      console.log("  You can now ask your AI agent to draft listings & wire up Dimestall!\n");
      return;
    }

    if (poll.status === "slow_down") {
      intervalMs = Math.min(8000, intervalMs + 1500);
      continue;
    }

    if (poll.status === "denied" || poll.status === "expired" || poll.status === "consumed") {
      console.error(`\n✗ ${poll.message}`);
      process.exit(1);
    }
  }

  console.error("\n✗ Device authorization timed out. Run `npx @dimestall/mcp login` to try again.");
  process.exit(1);
}

async function runLogout(args: string[]) {
  const issuer = normalizeIssuer(parseFlag(args, "--issuer"));
  const removed = clearStoredCredential(issuer);
  if (removed) {
    console.log(`✓ Cleared stored DimeStall MCP credentials for ${issuer}.`);
  } else {
    console.log(`No stored credentials found for ${issuer} (${getDefaultCredentialsFilePath()}).`);
  }
}

async function runStatus(args: string[]) {
  const issuer = normalizeIssuer(parseFlag(args, "--issuer"));
  const status = await fetchCreatorWhoami({ defaultIssuer: issuer });
  if (!status.ok) {
    console.log(`Not connected to ${issuer}.`);
    console.log(status.message);
    process.exit(1);
  }
  console.log(`✓ Connected to ${status.issuer}`);
  console.log(`  Creator:     ${status.studioName || "—"} (@${status.handle || "—"})`);
  console.log(`  Auth source: ${status.authSource}`);
  console.log(`  Scopes:      ${status.scopes.join(", ") || "—"}`);
  console.log(`  Expires at:  ${status.keyExpiresAt || "No expiry"}`);
}

function printHelp() {
  console.log(`@dimestall/mcp — Local DimeStall Setup & Listing Assistant

Usage:
  npx -y @dimestall/mcp                  Start stdio MCP server (default for IDEs)
  npx -y @dimestall/mcp login            1-click 24h draft-only browser connect
  npx -y @dimestall/mcp status           Verify current connection & token expiry
  npx -y @dimestall/mcp logout           Remove stored local credentials

Options:
  --issuer <url>   Target DimeStall origin (default: DIMESTALL_ISSUER or https://dimestall.com)
  --client <name>  Client label shown on /studio/connect (for login)
`);
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (cmd === "login") {
    await runLogin(args.slice(1));
    return;
  }
  if (cmd === "logout") {
    await runLogout(args.slice(1));
    return;
  }
  if (cmd === "status") {
    await runStatus(args.slice(1));
    return;
  }
  if (cmd === "--help" || cmd === "-h" || cmd === "help") {
    printHelp();
    return;
  }

  const server = createDimeStallMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    "DimeStall MCP server v0.4.0 running on stdio (safe local setup & draft listing assistant)"
  );
}

main().catch((err) => {
  console.error("Failed to start @dimestall/mcp:", err);
  process.exit(1);
});
