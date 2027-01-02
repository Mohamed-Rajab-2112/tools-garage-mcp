export const DEFAULT_ISSUER = "https://dimestall.com";

export const MCP_SERVER_NAME = "@dimestall/mcp";
export const MCP_SERVER_VERSION = "0.4.1";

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
  const raw = (issuer || process.env.DIMESTALL_ISSUER || DEFAULT_ISSUER).trim();
  return (raw || DEFAULT_ISSUER).replace(/\/+$/, "");
}

export function getApiReferenceDoc(
  topic: ApiReferenceTopic,
  issuerInput?: string
): string {
  const issuer = normalizeIssuer(issuerInput);

  switch (topic) {
    case "oidc_endpoints":
      return `# DimeStall OIDC + OAuth 2.0 PKCE Endpoints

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
- Optional: \`email\` (must also be toggled ON in **Creator Studio → My Apps → Your App → Auth & Webhooks**)

## Token Lifetimes
- \`access_token\` & \`id_token\` (RS256 JWT): **1 hour (3600s)**
- \`refresh_token\` (opaque \`ds_rt_...\`): **30 days**, rotated on every refresh (single-flight lock required so parallel calls never replay an old refresh token)

## Free Auto-Claim & Creator Self-Testing
- **Free ($0) listings:** When a signed-in user approves OAuth for a published free app they don't already own (and isn't revoked), Dimestall automatically claims a permanent \`$0\` license on their behalf (\`ownershipSource: "free_claim"\`) so they unlock immediately with zero extra steps — compliant across Web, Desktop, Extensions, Google Play, and Apple App Store.
- **Creator Self-Testing Tip:** While your app is in \`draft\` or live, signing in with your own Creator account automatically returns \`entitlement.licensed === true\` with \`ownershipSource: "creator"\`.`;

    case "entitlements":
      return `# Live Entitlement Verification

\`\`\`http
GET ${issuer}/api/v1/entitlements/check
Authorization: Bearer <access_token>
\`\`\`

## Example 200 OK Response (Licensed — Purchase / Free Auto-Claim / Creator)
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
  "entitlementToken": "...",
  "pricingType": "paid",
  "priceCents": 999,
  "currency": "USD",
  "purchaseUrl": null
}
\`\`\`
- For auto-claimed free listings: \`"active": true\`, \`"ownershipSource": "free_claim"\`, \`"pricingType": "free"\`, \`"priceCents": 0\`, \`"currency": "USD"\`, \`"purchaseUrl": null\`.

## Example 200 OK Response (Unlicensed Paid App)
\`\`\`json
{
  "active": false,
  "toolId": "0194...",
  "toolSlug": "your-app-slug",
  "toolTitle": "My App",
  "licenseType": null,
  "ownershipSource": null,
  "purchasedAt": null,
  "checkedAt": "2026-12-28T14:00:00.000Z",
  "entitlementToken": null,
  "pricingType": "paid",
  "priceCents": 999,
  "currency": "USD",
  "purchaseUrl": "${issuer}/checkout/your-app-slug"
}
\`\`\`

## Post-Login Unlicensed Flow (Hybrid Store-Compliant Pattern)
- **Dimestall Server:** Auto-claims published free (\`$0\`) apps during OAuth approval/token exchange; **never** forces a checkout redirect mid-OAuth (preserving Google Play & Apple App Store compliance).
- **Web, Desktop, Chrome Extensions, & Direct Android APKs (non-Store):**
  1. After saving the OAuth session on fresh login, if \`!active && pricingType === "paid"\` and \`purchaseUrl\` is valid HTTPS on the configured Dimestall host, trigger a **one-shot** redirect to \`purchaseUrl\`.
  2. When the user returns (window focus / \`ON_RESUME\`), re-call \`GET /api/v1/entitlements/check\`: if they purchased, unlock immediately; if they did not purchase, stay signed in (**never loop**) and render a primary **"Buy through Dimestall"** button alongside **"Refresh License Status"** and **"Sign Out"**.
- **Google Play & Apple App Store Binaries:** Strictly ignore \`purchaseUrl\` (suppress BOTH the external checkout redirect AND any external Buy button) — keep only existing-account sign-in, free auto-claim, and manual Refresh License Status (unless using native Google Play / Apple In-App Purchase billing).

## Offline vs. Live Checks
- **Offline (Zero Latency):** Verify the RS256 JWT locally via \`${issuer}/.well-known/jwks.json\` (or \`dsServer.verifyToken()\`) and inspect \`claims.ds_entitlement?.licensed\`.
- **Live (Instant 48h Refunds):** Call \`GET /api/v1/entitlements/check\` (or \`dsAuth.getEntitlement({ forceRefresh: true })\` / \`dsServer.checkEntitlement()\`) on app launch or subscribe to signed \`purchase.refunded\` webhooks so 48-hour refunds revoke access immediately.

## Creator-Managed Free Trials (\`trialDays\`)
- \`trialDays\` (\`0–90\`) and \`trialSummary\` on your listing are **storefront metadata** that tell buyers how your free trial works.
- \`GET /api/v1/entitlements/check\` reports **active lifetime license ownership only** (\`ownershipSource: "purchase" | "free_claim" | "creator"\`) — Dimestall does **not** track or expire free trials on your behalf.
- Your app enforces the free-trial window (e.g. local first-launch timestamp, server trial window, or limited free tier) and unlocks permanent Pro features once \`active === true\` (or \`POST /api/v1/licenses/verify\` returns \`valid: true\`).`;

    case "license_verify":
      return `# Managed License Keys (\`ds_managed\`)

\`\`\`http
POST ${issuer}/api/v1/licenses/verify
Content-Type: application/json

{
  "toolSlug": "your-app-slug",
  "licenseKey": "DS-XXXX-XXXX-XXXX-XXXX",
  "deviceId": "stable-per-installation-uuid"
}
\`\`\`

## Responses
| HTTP | \`valid\` | \`reason\` | Meaning |
| :--- | :---: | :--- | :--- |
| \`200\` | \`true\` | \`VALID\` | Key is active and \`deviceId\` slot is activated (\`activatedDevices\` / \`maxDevices\`, 1–10 devices, default 3). |
| \`403\` | \`false\` | \`INVALID_KEY\` | Key does not exist. |
| \`403\` | \`false\` | \`TOOL_MISMATCH\` | Key belongs to a different app slug. |
| \`403\` | \`false\` | \`REVOKED\` | Key was refunded within 48h or revoked by creator — lock Pro features. |
| \`403\` | \`false\` | \`MAX_ACTIVATIONS_REACHED\` | Device limit reached; buyer can remove an old device in their DimeStall Library or ask the creator to reset slots. |
| \`404\` | \`false\` | \`TOOL_NOT_FOUND\` | Unknown \`toolSlug\`. |

## Rate Limit & Caching
- Rate-limited to **60 requests/minute per IP**. Cache verification results locally and re-verify on app launch or periodic intervals rather than on every UI click.
- **Mobile Store Rule:** Never use manual license-key fields in native Google Play (Android) or Apple App Store (iOS) binaries — use Sign in with DimeStall (OIDC + PKCE) instead.`;

    case "key_pool_api":
      return `# Creator Key Pool (\`creator_key_pool\`)

Ideal for zero-code setup via CSV upload in **Creator Studio → Keys & Licensing**, or automated CI/CD uploads using a Studio API Key (\`ds_sk_...\`) created in **Creator Studio → Studio & API Keys**.

## Security Guarantees
- Encrypted at rest with **AES-256-GCM** + SHA-256 blind index for deduplication.
- Claimed atomically at checkout with PostgreSQL \`FOR UPDATE SKIP LOCKED\`.
- Automatic out-of-stock guard (\`409 OUT_OF_LICENSE_KEYS\`) prevents buyers from being charged when stock is \`0\`.
- Refunded keys are permanently marked \`refunded\` (never auto-reused).

## Creator API Endpoints (\`Authorization: Bearer ds_sk_...\`)
> **Path Note:** Creator Key Pool endpoints live under \`/api/creator/...\` (unversioned, no \`/v1\` prefix), unlike public OAuth, entitlement, and license verification endpoints which live under \`/api/v1/...\`.

1. **Upload keys (up to 5,000 per call, scope \`keys:write\`):**
   \`POST ${issuer}/api/creator/tools/<your-app-slug>/keys/pool/upload\`
   Body: \`{ "batchLabel": "release-v2.0", "keysText": "KEY-1\\nKEY-2\\nKEY-3" }\`
   Rules: 1 key per line, 4–256 chars, no whitespace. Common headers like \`license_key\` are auto-skipped; duplicates are ignored.
2. **Inspect stock summary & masked keys (scope \`keys:read\`):**
   \`GET ${issuer}/api/creator/tools/<your-app-slug>/keys/pool?status=available\`
3. **Export 48h refunded keys CSV (scope \`keys:read\`):**
   \`GET ${issuer}/api/creator/tools/<your-app-slug>/keys/pool/refunded.csv\``;

    case "fulfillment_webhook":
      return `# Dynamic Fulfillment Webhooks (\`creator_fulfillment_webhook\`)

Before charging the buyer's payment method, DimeStall sends a synchronous signed \`POST\` to your HTTPS fulfillment URL with an **8-second timeout**.

## Request Headers
- \`Content-Type: application/json\`
- \`X-DimeStall-Event: purchase.provision_key\`
- \`X-DimeStall-Delivery: evt_<id>\`
- \`X-DimeStall-Idempotency-Key: prov_<purchaseId>\`
- \`X-DimeStall-Signature: t=<unix_sec>,v1=<hmac_sha256_hex>\`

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
- **Safe Failure Rollback:** Timeouts (>8s) or non-2xx responses abort checkout cleanly (\`502 FULFILLMENT_UNAVAILABLE\`) with **zero charge to the buyer**.`;

    case "lifecycle_webhooks":
      return `# Lifecycle Webhooks (\`purchase.completed\`, \`purchase.refunded\`, \`webhook.test\`)

All DimeStall webhooks use the same signature header:
\`X-DimeStall-Signature: t=<unix_sec>,v1=<hmac_sha256_hex>\`
Signed message: \`"\${t}.\${rawBody}"\` with your signing secret (\`whsec_...\`).

> **Note:** OAuth webhooks (configured in **Auth & Webhooks**) and Dynamic Fulfillment webhooks (configured in **Keys & Licensing**) have separate signing secrets. With \`@dimestall/server\`, pass \`dsServer.verifyWebhook(rawBody, sig, { secret })\` if handling both.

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
    "keySource": "creator_fulfillment_webhook",
    "refundedAt": "2026-12-29T10:15:00.000Z"
  }
}
\`\`\``;

    case "error_codes":
      return `# DimeStall SDK & OAuth Error Codes

## \`@dimestall/auth\` (\`DimeStallAuthError.code\`)
- \`MISSING_CALLBACK_URL\` — \`handleCallback()\` called outside a browser without passing a URL.
- \`MISSING_CODE\` — Callback URL missing \`?code=\`.
- \`INVALID_OAUTH_STATE\` — Missing/mismatched PKCE/CSRF state (common causes: React Strict Mode double \`useEffect\` without \`useRef\`, switching between \`localhost\` and \`127.0.0.1\`, or opening callback in another tab with \`sessionStorage\`).
- \`INVALID_NONCE\` — Returned ID token \`nonce\` did not match stored nonce.
- \`TOKEN_EXCHANGE_FAILED\` / \`ENTITLEMENT_CHECK_FAILED\` / \`LICENSE_VERIFY_FAILED\` — Network/server error.
- Server OAuth codes: \`access_denied\`, \`UNKNOWN_CLIENT\`, \`INVALID_CODE\`, \`CODE_ALREADY_USED\`, \`CODE_EXPIRED\`, \`REDIRECT_URI_MISMATCH\`, \`INVALID_PKCE_VERIFIER\`, \`REFRESH_TOKEN_REUSE_DETECTED\`, \`REFRESH_TOKEN_EXPIRED\`.

## \`@dimestall/server\` (\`DimeStallServerError.code\`)
- JWT/JWKS: \`JWKS_FETCH_FAILED\`, \`JWKS_EMPTY\`, \`INVALID_JWT_FORMAT\`, \`INVALID_JWT_ENCODING\`, \`UNSUPPORTED_JWT_ALG\`, \`INVALID_JWT_SIGNATURE\`, \`TOKEN_EXPIRED\`, \`TOKEN_NOT_YET_VALID\`, \`INVALID_ISSUER\`, \`INVALID_AUDIENCE\`, \`INVALID_TOKEN_USE\`, \`INVALID_NONCE\`.
- Webhooks: \`WEBHOOK_SECRET_NOT_CONFIGURED\`, \`MISSING_WEBHOOK_SIGNATURE\`, \`MALFORMED_WEBHOOK_SIGNATURE\`, \`WEBHOOK_TIMESTAMP_EXPIRED\`, \`INVALID_WEBHOOK_SIGNATURE\`, \`INVALID_WEBHOOK_JSON\`.
- Key Pool: \`CREATOR_API_KEY_NOT_CONFIGURED\`, \`KEY_POOL_UPLOAD_FAILED\`, \`KEY_POOL_LIST_FAILED\`, \`REFUNDED_KEYS_EXPORT_FAILED\`.`;

    case "sdk_auth":
      return `# \`@dimestall/auth\` (Zero-Dependency Client SDK)

Install: \`npm install @dimestall/auth\` (Node 18+ / modern browsers, 0 runtime deps, dual ESM/CJS).

## Entry Points
- \`@dimestall/auth\`: \`createDimeStallAuth\`, \`DimeStallAuthClient\`, \`verifyLicenseKey\`, \`formatEntitlementPrice\`, \`isEntitlementExplicitlyFree\`, \`isSafeDimestallPurchaseUrl\`, \`DimeStallAuthError\`, \`createMemoryStorage\`, \`createBrowserStorage\`, \`createChromeStorageAdapter\`.
- \`@dimestall/auth/react\`: \`DimeStallProvider\`, \`useDimeStall\`, \`SignInWithDimeStallButton\`, \`BuyOnDimeStallButton\` (all marked \`"use client"\`).

## Core Methods
- \`dsAuth.signIn({ returnTo?, scopes?, prompt?, redirect?, navigate? })\`
- \`dsAuth.handleCallback(callbackUrl?, { redirectToPurchaseIfUnlicensed?, navigateToPurchase? }?)\` (opt-in one-shot checkout redirect for non-Store apps after saving session)
- \`dsAuth.resolvePurchaseUrl(entitlement?)\` (validated Dimestall checkout URL for unlicensed paid apps; \`null\` when licensed or free — never use in Play/App Store binaries)
- \`dsAuth.getSession()\`
- \`dsAuth.getAccessToken()\` (auto-refreshes within 60s with single-flight lock)
- \`dsAuth.refreshSession()\`
- \`dsAuth.getEntitlement({ forceRefresh?: boolean })\` (live by default; includes \`ownershipSource: "purchase" | "free_claim" | "creator" | null\`, \`pricingType\`, \`priceCents\`, \`currency\`, \`purchaseUrl\`)
- \`dsAuth.verifyLicenseKey({ licenseKey, deviceId, toolSlug? })\`
- \`dsAuth.onAuthStateChange(listener)\`
- \`dsAuth.signOut()\` (revokes tokens + clears storage)`;

    case "sdk_server":
      return `# \`@dimestall/server\` (Zero-Dependency Node.js Backend SDK)

Install: \`npm install @dimestall/server\` (Node 18.17+, 0 runtime deps, dual ESM/CJS).

## Factory
\`createDimeStallServer({ clientId, clientSecret?, webhookSecret?, creatorApiKey?, issuer?, jwksCacheTtlMs?, fetch? })\`

## Core Methods
- \`dsServer.verifyToken(jwt, { expectedTokenUse?, expectedNonce?, clockToleranceSec? })\` — Offline RS256 JWKS verification with automatic unknown-\`kid\` rotation refresh.
- \`dsServer.checkEntitlement(accessToken)\` — Real-time \`GET /api/v1/entitlements/check\`.
- \`dsServer.exchangeCode({ code, redirectUri, codeVerifier? })\` / \`dsServer.refreshTokens(refreshToken)\` / \`dsServer.revokeToken(token)\`.
- \`dsServer.verifyWebhook(rawBody, signatureHeader, { toleranceSec?, secret? }?)\` — Timing-safe HMAC-SHA256 + 300s replay guard; returns discriminated union (\`purchase.provision_key\` | \`purchase.completed\` | \`purchase.refunded\` | \`webhook.test\`).
- \`dsServer.verifyLicenseKey({ licenseKey, deviceId, toolSlug? })\` — Managed License Keys verification.
- \`dsServer.uploadKeyPool({ keys, batchLabel?, toolSlug?, creatorApiKey? })\` / \`dsServer.listKeyPool(...)\` / \`dsServer.exportRefundedKeysCsv(...)\` — Creator Key Pool CI/CD automation.`;

    case "store_compliance":
      return `# Mobile Store & Platform Compliance Rules

> **STRICT RULE (Google Play & Apple App Store):**
> Native **Android** (Google Play) and **iOS** (Apple App Store) binaries must **NEVER** include manual license-key text inputs, external checkout redirects, or external "Buy through Dimestall" links.
>
> - **Free ($0) apps (all platforms including Play & App Store):** Dimestall auto-claims a permanent \`$0\` license on OAuth login (\`ownershipSource: "free_claim"\`), unlocking immediately with zero payment flow — 100% compliant on all stores.
> - **Paid apps on Google Play / Apple App Store:** MUST use **Sign in with DimeStall (OIDC + PKCE)** via \`net.openid:appauth\`, \`ASWebAuthenticationSession\`, or \`flutter_appauth\`, and MUST ignore \`purchaseUrl\` (suppress both one-shot checkout redirect and external Buy buttons; show only existing-account sign-in + Refresh License Status, unless using native Store Billing).
> - **Direct Android APKs (distributed outside Google Play):** May gate \`purchaseUrl\` behind a build flavor flag (e.g. \`!BuildConfig.IS_PLAY_DISTRIBUTION\`) to trigger a one-shot redirect to \`purchaseUrl\` after saving the session and show **"Buy through Dimestall"** on return.
> - **Web, Desktop (Electron/Tauri/.NET/Python), CLI, Plugins, and Browser Extensions:** May use **Sign in with DimeStall (OIDC)** (with one-shot \`purchaseUrl\` checkout redirect + **"Buy through Dimestall"** CTA), **Managed License Keys (\`ds_managed\`)**, **Creator Key Pool (\`creator_key_pool\`)**, or **Dynamic Fulfillment Webhooks (\`creator_fulfillment_webhook\`)**.

## Desktop & Native OAuth Redirect Rules (RFC 8252)
- Never use embedded WebViews for OAuth sign-in; always launch the system browser (\`ASWebAuthenticationSession\`, Chrome Custom Tabs, Electron \`shell.openExternal\`, or Tauri opener).
- Loopback redirect URIs: registering \`http://127.0.0.1/callback\` (without a port) allows any ephemeral loopback port on that exact host and path; specifying a port enforces an exact port match.
- Custom URI schemes (e.g. \`myapp://oauth-callback\`) must match verbatim in **Creator Studio → Auth & Webhooks**.`;
  }
}

export function getResourceDocument(uri: string, issuerInput?: string): string {
  const issuer = normalizeIssuer(issuerInput);

  switch (uri) {
    case "dimestall://docs/overview":
      return `# DimeStall Integration Overview

Issuer: \`${issuer}\`

## Supported Integration Methods
| Method | Setup | Best For | Refund Handling | App Store & Play |
| :--- | :--- | :--- | :--- | :--- |
| **Sign in with DimeStall (OIDC)** | Standard OAuth 2.0 PKCE sign-in | Web apps, PWAs, Android, iOS, desktop apps, and extensions | Automatic | **Compliant** |
| **Managed License Keys (\`ds_managed\`)** | No backend required · single \`POST\` verify call | Desktop apps, CLIs, plugins, and extensions without a backend | Automatic (1–10 devices) | Web, Desktop & Extensions only |
| **Creator Key Pool (\`creator_key_pool\`)** | **No code or server** — upload CSV/TXT | Existing apps with offline Ed25519 keys, vouchers, or serials | Refunded Keys CSV export + optional webhook | Web, Desktop & Extensions only |
| **Dynamic Fulfillment Webhooks (\`creator_fulfillment_webhook\`)** | One HTTPS endpoint (~20 lines), no client changes | Keygen, Cryptlex, LicenseSeat, or custom SaaS backends (on-demand keys) | Signed \`purchase.refunded\` webhook | Web, Desktop & Extensions only |

## Safety & Trust Model of \`@dimestall/mcp\`
- Runs **100% locally over stdio** — never uploads your source code or secrets.
- **Strictly read-only / advisory** — never writes files or runs shell commands directly; your IDE shows every diff for your approval.
- All setup planning, code generation, and auditing work **offline with zero credentials**.
- Optional live checks are explicit and opt-in; webhook dry-run testing targets \`localhost\`/\`127.0.0.1\` only by default.

${getApiReferenceDoc("store_compliance", issuer)}`;

    case "dimestall://docs/oidc-and-sdks":
      return [
        getApiReferenceDoc("oidc_endpoints", issuer),
        getApiReferenceDoc("entitlements", issuer),
        getApiReferenceDoc("sdk_auth", issuer),
        getApiReferenceDoc("sdk_server", issuer),
        getApiReferenceDoc("error_codes", issuer),
      ].join("\n\n---\n\n");

    case "dimestall://docs/licenses-and-key-pool":
      return [
        getApiReferenceDoc("license_verify", issuer),
        getApiReferenceDoc("key_pool_api", issuer),
      ].join("\n\n---\n\n");

    case "dimestall://docs/webhooks-and-fulfillment":
      return [
        getApiReferenceDoc("fulfillment_webhook", issuer),
        getApiReferenceDoc("lifecycle_webhooks", issuer),
      ].join("\n\n---\n\n");

    default:
      throw new Error(`Unknown DimeStall resource URI: ${uri}`);
  }
}
