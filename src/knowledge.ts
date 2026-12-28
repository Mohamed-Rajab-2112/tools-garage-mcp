export const DEFAULT_ISSUER = "https://toolsgarage.com";

export const MCP_SERVER_NAME = "@tools-garage/mcp";
export const MCP_SERVER_VERSION = "0.1.0";

export type ApiReferenceTopic =
  | "oidc_endpoints"
  | "entitlements"
  | "license_verify"
  | "key_pool_api"
  | "fulfillment_webhook"
  | "lifecycle_webhooks"
  | "error_codes"
  | "sdk_auth"
  | "sdk_server"
  | "store_compliance";

export function normalizeIssuer(issuer?: string): string {
  const raw = (issuer || process.env.TOOLS_GARAGE_ISSUER || DEFAULT_ISSUER).trim();
  return (raw || DEFAULT_ISSUER).replace(/\/+$/, "");
}

export function getApiReferenceDoc(
  topic: ApiReferenceTopic,
  issuerInput?: string
): string {
  const issuer = normalizeIssuer(issuerInput);

  switch (topic) {
    case "oidc_endpoints":
      return `# Tools Garage OIDC + OAuth 2.0 PKCE Endpoints

Issuer: \`${issuer}\`

| Endpoint | Method & URL | Notes |
| :--- | :--- | :--- |
| Discovery Document | \`GET ${issuer}/.well-known/openid-configuration\` | Standard OIDC metadata |
| Public JWKS (RS256) | \`GET ${issuer}/.well-known/jwks.json\` | Verify access/ID JWTs offline; auto-refresh on unknown \`kid\` |
| Authorization | \`GET ${issuer}/oauth/authorize\` | Requires \`client_id\`, \`redirect_uri\`, \`response_type=code\`, \`code_challenge\`, \`code_challenge_method=S256\`, \`scope\`, \`state\` (optional \`nonce\`, \`prompt\`) |
| Token Exchange & Refresh | \`POST ${issuer}/api/v1/oauth/token\` | \`grant_type=authorization_code\` or \`grant_type=refresh_token\` (rotating 30-day refresh tokens with reuse detection) |
| UserInfo | \`GET ${issuer}/api/v1/oauth/userinfo\` | \`Authorization: Bearer <access_token>\` |
| Revocation | \`POST ${issuer}/api/v1/oauth/revoke\` | Best-effort revoke access & refresh tokens on sign-out |
| Live Entitlement Check | \`GET ${issuer}/api/v1/entitlements/check\` | Real-time license check reflecting instant 48-hour refunds |

## Scopes
- Default: \`openid profile entitlements\`
- Optional: \`email\` (must also be toggled ON in **Seller Console → My Apps → Your App → Auth & Webhooks**)

## Token Lifetimes
- \`access_token\` & \`id_token\` (RS256 JWT): **1 hour (3600s)**
- \`refresh_token\` (opaque \`tg_rt_...\`): **30 days**, rotated on every refresh (single-flight lock required so parallel calls never replay an old refresh token)

## Creator Self-Testing Tip
While your app is in \`draft\` or live, signing in with your own Seller account automatically returns \`entitlement.licensed === true\` with \`ownershipSource: "creator"\`.`;

    case "entitlements":
      return `# Live Entitlement Verification

\`\`\`http
GET ${issuer}/api/v1/entitlements/check
Authorization: Bearer <access_token>
\`\`\`

## Example 200 OK Response
\`\`\`json
{
  "active": true,
  "toolId": "0194...",
  "toolSlug": "your-app-slug",
  "toolTitle": "My App",
  "licenseType": "personal",
  "ownershipSource": "purchase",
  "purchasedAt": "2026-12-28T12:00:00.000Z",
  "checkedAt": "2026-12-28T14:00:00.000Z",
  "entitlementToken": "..."
}
\`\`\`

## Offline vs. Live Checks
- **Offline (Zero Latency):** Verify the RS256 JWT locally via \`${issuer}/.well-known/jwks.json\` (or \`tgServer.verifyToken()\`) and inspect \`claims.tg_entitlement?.licensed\`.
- **Live (Instant 48h Refunds):** Call \`GET /api/v1/entitlements/check\` (or \`tgAuth.getEntitlement({ forceRefresh: true })\` / \`tgServer.checkEntitlement()\`) on app launch or subscribe to signed \`purchase.refunded\` webhooks so 48-hour refunds revoke access immediately.`;

    case "license_verify":
      return `# Managed License Keys (\`tg_managed\`)

\`\`\`http
POST ${issuer}/api/v1/licenses/verify
Content-Type: application/json

{
  "toolSlug": "your-app-slug",
  "licenseKey": "TG-XXXX-XXXX-XXXX-XXXX",
  "deviceId": "stable-per-installation-uuid"
}
\`\`\`

## Responses
| HTTP | \`valid\` | \`reason\` | Meaning |
| :--- | :---: | :--- | :--- |
| \`200\` | \`true\` | \`VALID\` | Key is active and \`deviceId\` slot is activated (\`activatedDevices\` / \`maxDevices\`, 1–10 devices, default 3). |
| \`403\` | \`false\` | \`INVALID_KEY\` | Key does not exist. |
| \`403\` | \`false\` | \`TOOL_MISMATCH\` | Key belongs to a different app slug. |
| \`403\` | \`false\` | \`REVOKED\` | Key was refunded within 48h or revoked by seller — lock Pro features. |
| \`403\` | \`false\` | \`MAX_ACTIVATIONS_REACHED\` | Device limit reached; buyer can remove an old device in their Tools Garage Wallet or ask the seller to reset slots. |
| \`404\` | \`false\` | \`TOOL_NOT_FOUND\` | Unknown \`toolSlug\`. |

## Rate Limit & Caching
- Rate-limited to **60 requests/minute per IP**. Cache verification results locally and re-verify on app launch or periodic intervals rather than on every UI click.
- **Mobile Store Rule:** Never use manual license-key fields in native Google Play (Android) or Apple App Store (iOS) binaries — use Sign in with Tools Garage (OIDC + PKCE) instead.`;

    case "key_pool_api":
      return `# Seller Key Pool (\`seller_key_pool\`)

Ideal for zero-code setup via CSV upload in **Seller Console → Keys & Licensing**, or automated CI/CD uploads using a Seller API Key (\`tg_sk_...\`) created in **Seller Console → Studio & API Keys**.

## Security Guarantees
- Encrypted at rest with **AES-256-GCM** + SHA-256 blind index for deduplication.
- Claimed atomically at checkout with PostgreSQL \`FOR UPDATE SKIP LOCKED\`.
- Automatic out-of-stock guard (\`409 OUT_OF_LICENSE_KEYS\`) prevents buyers from being charged when stock is \`0\`.
- Refunded keys are permanently marked \`refunded\` (never auto-reused).

## Seller API Endpoints (\`Authorization: Bearer tg_sk_...\`)
1. **Upload keys (up to 5,000 per call, scope \`keys:write\`):**
   \`POST ${issuer}/api/seller/tools/<your-app-slug>/keys/pool/upload\`
   Body: \`{ "batchLabel": "release-v2.0", "keysText": "KEY-1\\nKEY-2\\nKEY-3" }\`
   Rules: 1 key per line, 4–256 chars, no whitespace. Common headers like \`license_key\` are auto-skipped; duplicates are ignored.
2. **Inspect stock summary & masked keys (scope \`keys:read\`):**
   \`GET ${issuer}/api/seller/tools/<your-app-slug>/keys/pool?status=available\`
3. **Export 48h refunded keys CSV (scope \`keys:read\`):**
   \`GET ${issuer}/api/seller/tools/<your-app-slug>/keys/pool/refunded.csv\``;

    case "fulfillment_webhook":
      return `# Dynamic Fulfillment Webhooks (\`seller_fulfillment_webhook\`)

Before deducting buyer credits, Tools Garage sends a synchronous signed \`POST\` to your HTTPS fulfillment URL with an **8-second timeout**.

## Request Headers
- \`Content-Type: application/json\`
- \`X-ToolsGarage-Event: purchase.provision_key\`
- \`X-ToolsGarage-Delivery: evt_<id>\`
- \`X-ToolsGarage-Idempotency-Key: prov_<purchaseId>\`
- \`X-ToolsGarage-Signature: t=<unix_sec>,v1=<hmac_sha256_hex>\`

## HMAC-SHA256 Verification Formula
Compute \`HMAC-SHA256(secret, "\${t}.\${rawBody}")\` in lowercase hex and compare against \`v1\` using timing-safe comparison (\`crypto.timingSafeEqual\`). Reject timestamps older than 300 seconds to prevent replay attacks. **Always verify against the raw unparsed request body bytes/string.**

## Request Body (\`purchase.provision_key\`)
\`\`\`json
{
  "id": "evt_a9f8c3...",
  "event": "purchase.provision_key",
  "type": "purchase.provision_key",
  "idempotencyKey": "prov_7d2e41...",
  "purchaseId": "0194...",
  "toolId": "0194...",
  "toolSlug": "your-app-slug",
  "licenseType": "personal",
  "buyer": { "id": "0194...", "username": "ahmed_dev" },
  "grossCents": 1500,
  "dryRun": false,
  "createdAt": "2026-12-28T14:00:00.000Z"
}
\`\`\`

## Required Response (HTTP \`200 OK\`)
\`\`\`json
{
  "licenseKey": "MYAPP-PRO-9F8A-4C2D-7B1E",
  "redemptionUrl": "https://myapp.com/activate?key=MYAPP-PRO-9F8A-4C2D-7B1E",
  "instructions": "Open Settings -> License and paste this key."
}
\`\`\`
- \`licenseKey\` (**required**): 4–256 chars, no whitespace or control characters.
- \`redemptionUrl\` & \`instructions\`: optional per-purchase overrides.
- **Dry-Run Support:** When \`dryRun === true\`, return a synthetic sample key without writing to your database.
- **Idempotency:** Always key license minting on \`idempotencyKey\`.
- **Safe Failure Rollback:** Timeouts (>8s) or non-2xx responses abort checkout cleanly (\`502 FULFILLMENT_UNAVAILABLE\`) with **zero buyer credits charged**.`;

    case "lifecycle_webhooks":
      return `# Lifecycle Webhooks (\`purchase.completed\`, \`purchase.refunded\`, \`webhook.test\`)

All Tools Garage webhooks use the same signature header:
\`X-ToolsGarage-Signature: t=<unix_sec>,v1=<hmac_sha256_hex>\`
Signed message: \`"\${t}.\${rawBody}"\` with your signing secret (\`whsec_...\`).

> **Note:** OAuth webhooks (configured in **Auth & Webhooks**) and Dynamic Fulfillment webhooks (configured in **Keys & Licensing**) have separate signing secrets. With \`@tools-garage/server\`, pass \`tgServer.verifyWebhook(rawBody, sig, { secret })\` if handling both.

## Example \`purchase.refunded\` Payload (48-Hour Refund Revocation)
\`\`\`json
{
  "id": "evt_b2e7...",
  "type": "purchase.refunded",
  "createdAt": "2026-12-29T10:15:00.000Z",
  "data": {
    "purchaseId": "0194...",
    "toolId": "0194...",
    "toolSlug": "your-app-slug",
    "buyerId": "0194...",
    "refundedCents": 1500,
    "reason": "Buyer requested 48h broken-app refund",
    "licenseKey": "MYAPP-PRO-9F8A-4C2D-7B1E",
    "keySource": "seller_fulfillment_webhook",
    "refundedAt": "2026-12-29T10:15:00.000Z"
  }
}
\`\`\``;

    case "error_codes":
      return `# Tools Garage SDK & OAuth Error Codes

## \`@tools-garage/auth\` (\`ToolsGarageAuthError.code\`)
- \`MISSING_CALLBACK_URL\` — \`handleCallback()\` called outside a browser without passing a URL.
- \`MISSING_CODE\` — Callback URL missing \`?code=\`.
- \`INVALID_OAUTH_STATE\` — Missing/mismatched PKCE/CSRF state (common causes: React Strict Mode double \`useEffect\` without \`useRef\`, switching between \`localhost\` and \`127.0.0.1\`, or opening callback in another tab with \`sessionStorage\`).
- \`INVALID_NONCE\` — Returned ID token \`nonce\` did not match stored nonce.
- \`TOKEN_EXCHANGE_FAILED\` / \`ENTITLEMENT_CHECK_FAILED\` / \`LICENSE_VERIFY_FAILED\` — Network/server error.
- Server OAuth codes: \`access_denied\`, \`UNKNOWN_CLIENT\`, \`INVALID_CODE\`, \`CODE_ALREADY_USED\`, \`CODE_EXPIRED\`, \`REDIRECT_URI_MISMATCH\`, \`INVALID_PKCE_VERIFIER\`, \`REFRESH_TOKEN_REUSE_DETECTED\`, \`REFRESH_TOKEN_EXPIRED\`.

## \`@tools-garage/server\` (\`ToolsGarageServerError.code\`)
- JWT/JWKS: \`JWKS_FETCH_FAILED\`, \`JWKS_EMPTY\`, \`INVALID_JWT_FORMAT\`, \`INVALID_JWT_ENCODING\`, \`UNSUPPORTED_JWT_ALG\`, \`INVALID_JWT_SIGNATURE\`, \`TOKEN_EXPIRED\`, \`TOKEN_NOT_YET_VALID\`, \`INVALID_ISSUER\`, \`INVALID_AUDIENCE\`, \`INVALID_TOKEN_USE\`, \`INVALID_NONCE\`.
- Webhooks: \`WEBHOOK_SECRET_NOT_CONFIGURED\`, \`MISSING_WEBHOOK_SIGNATURE\`, \`MALFORMED_WEBHOOK_SIGNATURE\`, \`WEBHOOK_TIMESTAMP_EXPIRED\`, \`INVALID_WEBHOOK_SIGNATURE\`, \`INVALID_WEBHOOK_JSON\`.
- Key Pool: \`SELLER_API_KEY_NOT_CONFIGURED\`, \`KEY_POOL_UPLOAD_FAILED\`, \`KEY_POOL_LIST_FAILED\`, \`REFUNDED_KEYS_EXPORT_FAILED\`.`;

    case "sdk_auth":
      return `# \`@tools-garage/auth\` (Zero-Dependency Client SDK)

Install: \`npm install @tools-garage/auth\` (Node 18+ / modern browsers, 0 runtime deps, dual ESM/CJS).

## Entry Points
- \`@tools-garage/auth\`: \`createToolsGarageAuth\`, \`ToolsGarageAuthClient\`, \`verifyLicenseKey\`, \`ToolsGarageAuthError\`, \`createMemoryStorage\`, \`createBrowserStorage\`, \`createChromeStorageAdapter\`.
- \`@tools-garage/auth/react\`: \`ToolsGarageProvider\`, \`useToolsGarage\`, \`SignInWithToolsGarageButton\` (all marked \`"use client"\`).

## Core Methods
- \`tgAuth.signIn({ returnTo?, scopes?, prompt?, redirect?, navigate? })\`
- \`tgAuth.handleCallback(callbackUrl?)\`
- \`tgAuth.getSession()\`
- \`tgAuth.getAccessToken()\` (auto-refreshes within 60s with single-flight lock)
- \`tgAuth.refreshSession()\`
- \`tgAuth.getEntitlement({ forceRefresh?: boolean })\` (live by default!)
- \`tgAuth.verifyLicenseKey({ licenseKey, deviceId, toolSlug? })\`
- \`tgAuth.onAuthStateChange(listener)\`
- \`tgAuth.signOut()\` (revokes tokens + clears storage)`;

    case "sdk_server":
      return `# \`@tools-garage/server\` (Zero-Dependency Node.js Backend SDK)

Install: \`npm install @tools-garage/server\` (Node 18.17+, 0 runtime deps, dual ESM/CJS).

## Factory
\`createToolsGarageServer({ clientId, clientSecret?, webhookSecret?, sellerApiKey?, issuer?, jwksCacheTtlMs?, fetch? })\`

## Core Methods
- \`tgServer.verifyToken(jwt, { expectedTokenUse?, expectedNonce?, clockToleranceSec? })\` — Offline RS256 JWKS verification with automatic unknown-\`kid\` rotation refresh.
- \`tgServer.checkEntitlement(accessToken)\` — Real-time \`GET /api/v1/entitlements/check\`.
- \`tgServer.exchangeCode({ code, redirectUri, codeVerifier? })\` / \`tgServer.refreshTokens(refreshToken)\` / \`tgServer.revokeToken(token)\`.
- \`tgServer.verifyWebhook(rawBody, signatureHeader, { toleranceSec?, secret? }?)\` — Timing-safe HMAC-SHA256 + 300s replay guard; returns discriminated union (\`purchase.provision_key\` | \`purchase.completed\` | \`purchase.refunded\` | \`webhook.test\`).
- \`tgServer.verifyLicenseKey({ licenseKey, deviceId, toolSlug? })\` — Managed License Keys verification.
- \`tgServer.uploadKeyPool({ keys, batchLabel?, toolSlug?, sellerApiKey? })\` / \`tgServer.listKeyPool(...)\` / \`tgServer.exportRefundedKeysCsv(...)\` — Seller Key Pool CI/CD automation.`;

    case "store_compliance":
      return `# Mobile Store & Platform Compliance Rules

> **STRICT RULE (Google Play & Apple App Store):**
> Native **Android** (Google Play) and **iOS** (Apple App Store) binaries must **NEVER** include manual license-key text inputs or external checkout links.
>
> - **Android / iOS / Flutter mobile store builds:** MUST use **Sign in with Tools Garage (OIDC + PKCE)** via \`net.openid:appauth\`, \`ASWebAuthenticationSession\`, or \`flutter_appauth\`.
> - **Web, Desktop (Electron/Tauri/.NET/Python), CLI, Plugins, and Browser Extensions:** May use **Sign in with Tools Garage (OIDC)**, **Managed License Keys (\`tg_managed\`)**, **Seller Key Pool (\`seller_key_pool\`)**, or **Dynamic Fulfillment Webhooks (\`seller_fulfillment_webhook\`)**.

## Desktop & Native OAuth Redirect Rules (RFC 8252)
- Never use embedded WebViews for OAuth sign-in; always launch the system browser (\`ASWebAuthenticationSession\`, Chrome Custom Tabs, Electron \`shell.openExternal\`, or Tauri opener).
- Loopback redirect URIs: registering \`http://127.0.0.1/callback\` (without a port) allows any ephemeral loopback port on that exact host and path; specifying a port enforces an exact port match.
- Custom URI schemes (e.g. \`myapp://oauth-callback\`) must match verbatim in **Seller Console → Auth & Webhooks**.`;
  }
}

export function getResourceDocument(uri: string, issuerInput?: string): string {
  const issuer = normalizeIssuer(issuerInput);

  switch (uri) {
    case "toolsgarage://docs/overview":
      return `# Tools Garage Integration Overview

Issuer: \`${issuer}\`

## Supported Integration Methods
| Method | Setup | Best For | Refund Handling | App Store & Play |
| :--- | :--- | :--- | :--- | :--- |
| **Sign in with Tools Garage (OIDC)** | Standard OAuth 2.0 PKCE sign-in | Web apps, PWAs, Android, iOS, desktop apps, and extensions | Automatic | **Compliant** |
| **Managed License Keys (\`tg_managed\`)** | No backend required · single \`POST\` verify call | Desktop apps, CLIs, plugins, and extensions without a backend | Automatic (1–10 devices) | Web, Desktop & Extensions only |
| **Seller Key Pool (\`seller_key_pool\`)** | **No code or server** — upload CSV/TXT | Existing apps with offline Ed25519 keys, vouchers, or serials | Refunded Keys CSV export + optional webhook | Web, Desktop & Extensions only |
| **Dynamic Fulfillment Webhooks (\`seller_fulfillment_webhook\`)** | One HTTPS endpoint (~20 lines), no client changes | Keygen, Cryptlex, LicenseSeat, or custom SaaS backends (on-demand keys) | Signed \`purchase.refunded\` webhook | Web, Desktop & Extensions only |

## Safety & Trust Model of \`@tools-garage/mcp\`
- Runs **100% locally over stdio** — never uploads your source code or secrets.
- **Strictly read-only / advisory** — never writes files or runs shell commands directly; your IDE shows every diff for your approval.
- All setup planning, code generation, and auditing work **offline with zero credentials**.
- Optional live checks are explicit and opt-in; webhook dry-run testing targets \`localhost\`/\`127.0.0.1\` only by default.

${getApiReferenceDoc("store_compliance", issuer)}`;

    case "toolsgarage://docs/oidc-and-sdks":
      return [
        getApiReferenceDoc("oidc_endpoints", issuer),
        getApiReferenceDoc("entitlements", issuer),
        getApiReferenceDoc("sdk_auth", issuer),
        getApiReferenceDoc("sdk_server", issuer),
        getApiReferenceDoc("error_codes", issuer),
      ].join("\n\n---\n\n");

    case "toolsgarage://docs/licenses-and-key-pool":
      return [
        getApiReferenceDoc("license_verify", issuer),
        getApiReferenceDoc("key_pool_api", issuer),
      ].join("\n\n---\n\n");

    case "toolsgarage://docs/webhooks-and-fulfillment":
      return [
        getApiReferenceDoc("fulfillment_webhook", issuer),
        getApiReferenceDoc("lifecycle_webhooks", issuer),
      ].join("\n\n---\n\n");

    default:
      throw new Error(`Unknown Tools Garage resource URI: ${uri}`);
  }
}
