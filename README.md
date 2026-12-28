# @tools-garage/mcp

[![npm](https://img.shields.io/npm/v/@tools-garage/mcp?color=2563eb)](https://www.npmjs.com/package/@tools-garage/mcp)
[![GitHub](https://img.shields.io/badge/GitHub-tools--garage--mcp-0f172a?logo=github)](https://github.com/Mohamed-Rajab-2112/tools-garage-mcp)
[![license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%7C%20read--only-16a34a)](https://modelcontextprotocol.io)

Local, **safety-first Model Context Protocol (MCP) server** that helps developers integrate **Tools Garage** into their projects automatically from **Claude Code**, **OpenAI Codex**, **Cursor**, **VS Code Copilot**, **Google Antigravity**, **Gemini CLI**, **Qwen Code**, **GLM / Z.ai**, **Windsurf**, **OpenCode**, **Cline / Roo Code**, **Claude Desktop**, **Zed**, or any standard `stdio` MCP client.

- **npm:** [`@tools-garage/mcp`](https://www.npmjs.com/package/@tools-garage/mcp)
- **GitHub:** [`Mohamed-Rajab-2112/tools-garage-mcp`](https://github.com/Mohamed-Rajab-2112/tools-garage-mcp)
- **Full Developer Docs:** [`toolsgarage.com/docs`](https://toolsgarage.com/docs)

> **100% Optional:** Prefer setting everything up manually? Every OIDC endpoint, webhook signature formula, and optional SDK (`@tools-garage/auth`, `@tools-garage/server`) is documented step-by-step at **[toolsgarage.com/docs?tab=manual](https://toolsgarage.com/docs?tab=manual)**.

---

## Why It's Safe to Connect

Developers should never have to guess what an MCP server can touch:

- **Read-Only & Non-Destructive:** `@tools-garage/mcp` **never writes files to disk and never executes shell commands**. It only returns tailored setup plans, code templates, audits, and test reports to your AI IDE — your editor still shows every diff and asks for your approval before modifying files or installing packages.
- **100% Local stdio Process:** Runs locally on your machine via `npx -y @tools-garage/mcp` with zero telemetry and zero source-code upload.
- **Zero Credentials Required to Start:** Path selection, code generation, API docs, and static auditing work completely offline with no login or API key.
- **Strict Network Boundaries:**
  - `test_fulfillment_webhook` targets **`localhost` / `127.0.0.1` / `[::1]` only** by default (preventing SSRF).
  - `check_key_pool_status` is strictly read-only and reads `TOOLS_GARAGE_SELLER_API_KEY` only from your local environment — never from chat prompts.

---

## Quick Setup in Your AI Client or Model

### Claude Code (Anthropic)
```bash
claude mcp add tools-garage -- npx -y @tools-garage/mcp
```
Or in `.mcp.json` / `~/.claude.json`:
```json
{
  "mcpServers": {
    "tools-garage": {
      "command": "npx",
      "args": ["-y", "@tools-garage/mcp"]
    }
  }
}
```

### OpenAI Codex (CLI, IDE Extension & Desktop)
```bash
codex mcp add tools-garage -- npx -y @tools-garage/mcp
```
Or in `~/.codex/config.toml` (shared across Codex CLI, IDE extension, and Codex desktop) or `.codex/config.toml`:
```toml
[mcp_servers.tools-garage]
command = "npx"
args = ["-y", "@tools-garage/mcp"]
startup_timeout_sec = 20
```
Verify with `codex mcp list` or `/mcp` inside Codex.

### Cursor (`.cursor/mcp.json` or `~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "tools-garage": {
      "command": "npx",
      "args": ["-y", "@tools-garage/mcp"]
    }
  }
}
```

### VS Code Copilot (`.vscode/mcp.json`)
```json
{
  "servers": {
    "tools-garage": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@tools-garage/mcp"]
    }
  }
}
```

### Google Antigravity (`mcp_config.json`)
```json
{
  "mcpServers": {
    "tools-garage": {
      "command": "npx",
      "args": ["-y", "@tools-garage/mcp"]
    }
  }
}
```

### Gemini CLI (`~/.gemini/settings.json` or `.gemini/settings.json`)
```json
{
  "mcpServers": {
    "tools-garage": {
      "command": "npx",
      "args": ["-y", "@tools-garage/mcp"]
    }
  }
}
```
Verify inside Gemini CLI with `/mcp list`.

### Qwen Code (Alibaba Qwen CLI)
```bash
qwen mcp add --transport stdio tools-garage -- npx -y @tools-garage/mcp
```
Or in `~/.qwen/settings.json` / `.qwen/settings.json`:
```json
{
  "mcpServers": {
    "tools-garage": {
      "command": "npx",
      "args": ["-y", "@tools-garage/mcp"]
    }
  }
}
```
Verify inside Qwen Code with `/mcp`.

### GLM / Z.ai (Zhipu AI Coding Plan)
Because `@tools-garage/mcp` runs locally over `stdio`, register it in whichever MCP host you pair with your Z.ai GLM Coding Plan:

- **Claude Code + GLM:** Run `claude mcp add tools-garage -- npx -y @tools-garage/mcp` alongside your `~/.claude/settings.json` (`ANTHROPIC_BASE_URL: "https://api.z.ai/api/anthropic"`).
- **OpenCode + GLM:** Add `tools-garage` to `opencode.json` (see OpenCode below) with your Z.ai GLM provider.
- **Cline / Roo Code + GLM:** Add `tools-garage` to `cline_mcp_settings.json` / `.roo/mcp.json` while using OpenAI-compatible Base URL `https://api.z.ai/api/coding/paas/v4`.

### OpenCode (`opencode.json` or `~/.config/opencode/opencode.json`)
Works with GLM, DeepSeek, Kimi, Qwen, OpenAI, Anthropic, OpenRouter, or local Ollama:
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "tools-garage": {
        "type": "local",
        "command": ["npx", "-y", "@tools-garage/mcp"],
        "disabled": false
      }
    }
  }
}
```

### Windsurf (`~/.codeium/windsurf/mcp_config.json`)
```json
{
  "mcpServers": {
    "tools-garage": {
      "command": "npx",
      "args": ["-y", "@tools-garage/mcp"]
    }
  }
}
```

### Cline & Roo Code (`cline_mcp_settings.json` or `.roo/mcp.json`)
```json
{
  "mcpServers": {
    "tools-garage": {
      "command": "npx",
      "args": ["-y", "@tools-garage/mcp"],
      "disabled": false
    }
  }
}
```

### Claude Desktop (`claude_desktop_config.json`)
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "tools-garage": {
      "command": "npx",
      "args": ["-y", "@tools-garage/mcp"]
    }
  }
}
```

### Zed (`~/.config/zed/settings.json`)
```json
{
  "context_servers": {
    "tools-garage": {
      "command": {
        "path": "npx",
        "args": ["-y", "@tools-garage/mcp"]
      }
    }
  }
}
```

### Any Standard MCP Client (JetBrains AI / Junie / Kiro / Custom)
Configure a local `stdio` server with:
- **Command:** `npx`
- **Args:** `["-y", "@tools-garage/mcp"]`

### Starter Prompt
Once connected, paste this into your AI chat:
> *"Use the `tools-garage` MCP server to inspect this project, recommend the best store-compliant Tools Garage integration path, show me the exact code changes for my approval, and validate the configuration before finishing."*

---

## Included Tools & Permission Scope

| Tool | Scope | What It Does |
| :--- | :--- | :--- |
| `recommend_integration_path` | **Offline · Read-only** | Recommends the right integration method (OIDC, Managed License Keys, Seller Key Pool, or Dynamic Fulfillment Webhooks) and enforces Google Play / App Store compliance rules. |
| `generate_integration_plan` | **Offline · Read-only** | Generates copy-ready files, `.env` vars, install commands, and Seller Console checklists for Next.js, React, Express, FastAPI, Chrome MV3, Electron, Tauri, Android, iOS, Flutter, CLI, and cURL. |
| `validate_integration_config` | **Offline · Read-only** | Audits redirect URIs, webhook HTTPS rules, scopes, mobile compliance, hardcoded secrets, React Strict Mode guards, and Express raw-body capture. |
| `get_api_reference` | **Offline · Read-only** | Returns exact Tools Garage endpoints, JSON schemas, HMAC signing formulas, SDK references, and error codes. |
| `verify_oidc_discovery` | **Opt-in Live GET** | Fetches `/.well-known/openid-configuration` & `/.well-known/jwks.json` to confirm connectivity and active RS256 keys. |
| `test_fulfillment_webhook` | **Localhost Test Only** | Sends a real HMAC-SHA256 signed Tools Garage webhook event to your local dev server and validates HTTP 200, `<8s` latency, and JSON contract. |
| `verify_license_key_test` | **Opt-in Live Test** | Calls `POST /api/v1/licenses/verify` to test a managed license key (`TG-XXXX`) end-to-end. |
| `check_key_pool_status` | **Opt-in Live GET (env key)** | Inspects available, assigned, and refunded key counts in your Seller Key Pool using `TOOLS_GARAGE_SELLER_API_KEY`. |

### Resources
- `toolsgarage://docs/overview`
- `toolsgarage://docs/oidc-and-sdks`
- `toolsgarage://docs/licenses-and-key-pool`
- `toolsgarage://docs/webhooks-and-fulfillment`

### Guided Prompts
- `setup-tools-garage`
- `audit-tools-garage-integration`
- `test-tools-garage-webhook`

---

## Optional Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `TOOLS_GARAGE_ISSUER` | `https://toolsgarage.com` | Override issuer origin (e.g. `http://localhost:3000` when testing against a local Tools Garage instance). |
| `TOOLS_GARAGE_SELLER_API_KEY` | *(unset)* | Optional `tg_sk_...` key with `keys:read` scope, used only by `check_key_pool_status`. |
| `TOOLS_GARAGE_ALLOW_REMOTE_WEBHOOK_TEST` | `false` | Set to `true` only if you want `test_fulfillment_webhook` to target a non-localhost staging URL. |

---

## License

MIT © Tools Garage — [Full Developer Docs](https://toolsgarage.com/docs)
