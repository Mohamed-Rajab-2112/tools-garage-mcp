# @dimestall/mcp

[![npm](https://img.shields.io/npm/v/@dimestall/mcp?color=2563eb)](https://www.npmjs.com/package/@dimestall/mcp)
[![GitHub](https://img.shields.io/badge/GitHub-dimestall--mcp-0f172a?logo=github)](https://github.com/Mohamed-Rajab-2112/dimestall-mcp)
[![license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%7C%20read--only-16a34a)](https://modelcontextprotocol.io)

Local, **safety-first Model Context Protocol (MCP) server** that helps developers integrate **[Dimestall](https://dimestall.com)** (the one-time software marketplace — *buy software once, own it for life*) into their projects automatically from **Claude Code**, **OpenAI Codex**, **Cursor**, **VS Code Copilot**, **Google Antigravity**, **Gemini CLI**, **Qwen Code**, **GLM / Z.ai**, **Windsurf**, **OpenCode**, **Cline / Roo Code**, **Claude Desktop**, **Zed**, or any standard `stdio` MCP client.

- **Website:** [`dimestall.com`](https://dimestall.com)
- **npm:** [`@dimestall/mcp`](https://www.npmjs.com/package/@dimestall/mcp)
- **GitHub:** [`Mohamed-Rajab-2112/dimestall-mcp`](https://github.com/Mohamed-Rajab-2112/dimestall-mcp)
- **Full Developer Docs:** [`dimestall.com/docs`](https://dimestall.com/docs)

> **100% Optional:** Prefer setting everything up manually? Every OIDC endpoint, webhook signature formula, and optional SDK (`@dimestall/auth`, `@dimestall/server`) is documented step-by-step at **[dimestall.com/docs?tab=manual](https://dimestall.com/docs?tab=manual)**.

---

## Why It's Safe to Connect

Developers should never have to guess what an MCP server can touch:

- **Zero-Auth & Read-Only by Default:** Path selection, code generation, API docs, static auditing, and `prepare_listing_draft` (Magic Prefill Links) work **100% offline with zero login or API key** and never write files to disk or execute shell commands.
- **Opt-in Draft-Only Listing Automation (24h Auto-Expiry):** If you choose to authorize your account via `connect_dimestall_account` or `npx -y @dimestall/mcp login`, Dimestall mints a **24-hour auto-expiring**, strictly scoped token (`listings:read`, `listings:write`) stored locally outside your repo (`0600`). It **can only create/edit private Drafts** — it can **never** publish live, submit for review, modify live listings, or touch payouts/account settings, and is 1-click revocable anytime in Studio Settings.
- **Strict Origin Pinning & Sandboxed Local Media Checks:** Authenticated tools only ever talk to your configured `DIMESTALL_ISSUER` (default `https://dimestall.com`) — prompt arguments can never redirect tokens to another host. `upload_listing_media` checks PNG/JPEG/WebP magic bytes, dimensions, and sensitive path blocklists locally before sending a single byte.
- **100% Local stdio Process:** Runs locally on your machine via `npx -y @dimestall/mcp` with zero telemetry and zero source-code upload.
- **Strict Network Boundaries:**
  - `test_fulfillment_webhook` targets **`localhost` / `127.0.0.1` / `[::1]` only** by default (preventing SSRF).
  - `check_key_pool_status` is strictly read-only and origin-pinned to your configured issuer.

---

## Quick Setup in Your AI Client or Model

### Claude Code (Anthropic)
```bash
claude mcp add dimestall -- npx -y @dimestall/mcp
```
Or in `.mcp.json` / `~/.claude.json`:
```json
{
  "mcpServers": {
    "dimestall": {
      "command": "npx",
      "args": ["-y", "@dimestall/mcp"]
    }
  }
}
```

### OpenAI Codex (CLI, IDE Extension & Desktop)
```bash
codex mcp add dimestall -- npx -y @dimestall/mcp
```
Or in `~/.codex/config.toml` (shared across Codex CLI, IDE extension, and Codex desktop) or `.codex/config.toml`:
```toml
[mcp_servers.dimestall]
command = "npx"
args = ["-y", "@dimestall/mcp"]
startup_timeout_sec = 20
```
Verify with `codex mcp list` or `/mcp` inside Codex.

### Cursor (`.cursor/mcp.json` or `~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "dimestall": {
      "command": "npx",
      "args": ["-y", "@dimestall/mcp"]
    }
  }
}
```

### VS Code Copilot (`.vscode/mcp.json`)
```json
{
  "servers": {
    "dimestall": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@dimestall/mcp"]
    }
  }
}
```

### Google Antigravity (`mcp_config.json`)
```json
{
  "mcpServers": {
    "dimestall": {
      "command": "npx",
      "args": ["-y", "@dimestall/mcp"]
    }
  }
}
```

### Gemini CLI (`~/.gemini/settings.json` or `.gemini/settings.json`)
```json
{
  "mcpServers": {
    "dimestall": {
      "command": "npx",
      "args": ["-y", "@dimestall/mcp"]
    }
  }
}
```
Verify inside Gemini CLI with `/mcp list`.

### Qwen Code (Alibaba Qwen CLI)
```bash
qwen mcp add --transport stdio dimestall -- npx -y @dimestall/mcp
```
Or in `~/.qwen/settings.json` / `.qwen/settings.json`:
```json
{
  "mcpServers": {
    "dimestall": {
      "command": "npx",
      "args": ["-y", "@dimestall/mcp"]
    }
  }
}
```
Verify inside Qwen Code with `/mcp`.

### GLM / Z.ai (Zhipu AI Coding Plan)
Because `@dimestall/mcp` runs locally over `stdio`, register it in whichever MCP host you pair with your Z.ai GLM Coding Plan:

- **Claude Code + GLM:** Run `claude mcp add dimestall -- npx -y @dimestall/mcp` alongside your `~/.claude/settings.json` (`ANTHROPIC_BASE_URL: "https://api.z.ai/api/anthropic"`).
- **OpenCode + GLM:** Add `dimestall` to `opencode.json` (see OpenCode below) with your Z.ai GLM provider.
- **Cline / Roo Code + GLM:** Add `dimestall` to `cline_mcp_settings.json` / `.roo/mcp.json` while using OpenAI-compatible Base URL `https://api.z.ai/api/coding/paas/v4`.

### OpenCode (`opencode.json` or `~/.config/opencode/opencode.json`)
Works with GLM, DeepSeek, Kimi, Qwen, OpenAI, Anthropic, OpenRouter, or local Ollama:
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "dimestall": {
        "type": "local",
        "command": ["npx", "-y", "@dimestall/mcp"],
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
    "dimestall": {
      "command": "npx",
      "args": ["-y", "@dimestall/mcp"]
    }
  }
}
```

### Cline & Roo Code (`cline_mcp_settings.json` or `.roo/mcp.json`)
```json
{
  "mcpServers": {
    "dimestall": {
      "command": "npx",
      "args": ["-y", "@dimestall/mcp"],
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
    "dimestall": {
      "command": "npx",
      "args": ["-y", "@dimestall/mcp"]
    }
  }
}
```

### Zed (`~/.config/zed/settings.json`)
```json
{
  "context_servers": {
    "dimestall": {
      "command": {
        "path": "npx",
        "args": ["-y", "@dimestall/mcp"]
      }
    }
  }
}
```

### Any Standard MCP Client (JetBrains AI / Junie / Kiro / Custom)
Configure a local `stdio` server with:
- **Command:** `npx`
- **Args:** `["-y", "@dimestall/mcp"]`

### Starter Prompts
**Integrate Dimestall into your project:**
> *"Use the `dimestall` MCP server to inspect this project, recommend the best store-compliant Dimestall integration path, show me the exact code changes for my approval, and validate the configuration before finishing."*

**Auto-draft your Dimestall listing straight from your repo:**
> *"Use the `dimestall` MCP server to inspect this repo, ask me only the few missing questions (price, trial, URL), create my private Dimestall listing draft, and wire up Sign in with Dimestall using the returned Client ID."*

### Optional 1-Click Browser Connect (CLI)
```bash
npx -y @dimestall/mcp login    # 24h auto-expiring, draft-only token
npx -y @dimestall/mcp status   # Inspect active creator & expiry
npx -y @dimestall/mcp logout   # Clear local credentials
```

---

## Included Tools & Permission Scope

| Tool | Scope | What It Does |
| :--- | :--- | :--- |
| `recommend_integration_path` | **Offline · Read-only** | Recommends the right integration method (OIDC, Managed License Keys, Creator Key Pool, or Dynamic Fulfillment Webhooks) and enforces Google Play / App Store compliance rules. |
| `generate_integration_plan` | **Offline · Read-only** | Generates copy-ready files, `.env` vars, install commands, and Creator Studio checklists for Next.js, React, Express, FastAPI, Chrome MV3, Electron, Tauri, Android, iOS, Flutter, CLI, and cURL. |
| `validate_integration_config` | **Offline · Read-only** | Audits redirect URIs, webhook HTTPS rules, scopes, mobile compliance, hardcoded secrets, React Strict Mode guards, and Express raw-body capture. |
| `get_api_reference` | **Offline · Read-only** | Returns exact Dimestall endpoints, JSON schemas, HMAC signing formulas, SDK references, and error codes. |
| `prepare_listing_draft` | **Offline · Zero-Auth** | Validates repo-derived listing fields & outputs a 1-click Magic Prefill Link (`/studio/new?prefill=...`). |
| `connect_dimestall_account` | **Opt-in · 24h Draft-Only** | Starts 1-click Device-Code browser approval (`/studio/connect`) for `listings:read` + `listings:write`. |
| `check_dimestall_connection` | **Opt-in · Origin-Pinned** | Completes pending browser approval (saving token to `0600` file, never echoed into chat) or checks active connection status. |
| `list_my_listings` | **Opt-in · Live Read** | Lists your Creator Studio apps, statuses, OAuth `clientId`s, media completeness, and edit links. |
| `create_listing_draft` | **Opt-in · Draft Only** | Creates a private `draft` listing, returns immutable `oauthClient.clientId` + Studio edit link (never auto-publishes). |
| `update_listing_draft` | **Opt-in · Draft Only** | Updates copy, pricing, trial, platforms, or URLs on an existing `draft`/`rejected` listing. |
| `upload_listing_media` | **Opt-in · Draft Only** | Validates local PNG/JPEG/WebP magic bytes & dimensions before uploading logo/cover/screenshots to a draft. |
| `verify_oidc_discovery` | **Opt-in Live GET** | Fetches `/.well-known/openid-configuration` & `/.well-known/jwks.json` to confirm connectivity and active RS256 keys. |
| `test_fulfillment_webhook` | **Localhost Test Only** | Sends a real HMAC-SHA256 signed Dimestall webhook event to your local dev server and validates HTTP 200, `<8s` latency, and JSON contract. |
| `verify_license_key_test` | **Opt-in Live Test** | Calls `POST /api/v1/licenses/verify` to test a managed license key (`DS-XXXX`) end-to-end. |
| `check_key_pool_status` | **Opt-in Live GET (env key)** | Inspects available, assigned, and refunded key counts in your Creator Key Pool using `DIMESTALL_CREATOR_API_KEY`. |

### Resources
- `dimestall://docs/overview`
- `dimestall://docs/oidc-and-sdks`
- `dimestall://docs/licenses-and-key-pool`
- `dimestall://docs/webhooks-and-fulfillment`

### Guided Prompts
- `publish-dimestall-app`
- `setup-dimestall`
- `audit-dimestall-integration`
- `test-dimestall-webhook`

---

## Optional Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `DIMESTALL_ISSUER` | `https://dimestall.com` | Override issuer origin (e.g. `http://localhost:3000` when testing against a local Dimestall instance). |
| `DIMESTALL_CREATOR_API_KEY` | *(unset)* | Optional `ds_sk_...` key with `keys:read` scope, used only by `check_key_pool_status`. |
| `DIMESTALL_ALLOW_REMOTE_WEBHOOK_TEST` | `false` | Set to `true` only if you want `test_fulfillment_webhook` to target a non-localhost staging URL. |

---

## License

MIT © [Dimestall](https://dimestall.com) — [Full Developer Docs](https://dimestall.com/docs)
