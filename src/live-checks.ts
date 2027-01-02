import crypto from "node:crypto";
import { loadStoredCredential } from "./auth-store.js";
import { normalizeIssuer } from "./knowledge.js";

const LICENSE_KEY_REGEX = /^[^\s\x00-\x1f]{4,256}$/;

export function isLocalhostUrl(urlStr: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

export function signDimeStallWebhook(
  rawBody: string,
  secret: string,
  timestampSec = Math.floor(Date.now() / 1000)
): { signatureHeader: string; timestampSec: number } {
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`, "utf8")
    .digest("hex");
  return {
    signatureHeader: `t=${timestampSec},v1=${sig}`,
    timestampSec,
  };
}

export interface VerifyOidcDiscoveryResult {
  ok: boolean;
  issuer: string;
  discoveryUrl: string;
  jwksUrl: string | null;
  activeKeyIds: string[];
  supportedScopes: string[];
  authorizationEndpoint: string | null;
  tokenEndpoint: string | null;
  issues: string[];
}

export async function verifyOidcDiscovery(params: {
  issuer?: string;
  fetchImpl?: typeof fetch;
}): Promise<VerifyOidcDiscoveryResult> {
  const issuer = normalizeIssuer(params.issuer);
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const discoveryUrl = `${issuer}/.well-known/openid-configuration`;
  const issues: string[] = [];

  const discRes = await fetchImpl(discoveryUrl, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!discRes.ok) {
    return {
      ok: false,
      issuer,
      discoveryUrl,
      jwksUrl: null,
      activeKeyIds: [],
      supportedScopes: [],
      authorizationEndpoint: null,
      tokenEndpoint: null,
      issues: [`Discovery endpoint returned HTTP ${discRes.status}.`],
    };
  }

  const disc = (await discRes.json()) as Record<string, unknown>;
  const jwksUrl = typeof disc.jwks_uri === "string" ? disc.jwks_uri : null;
  const authorizationEndpoint =
    typeof disc.authorization_endpoint === "string"
      ? disc.authorization_endpoint
      : null;
  const tokenEndpoint =
    typeof disc.token_endpoint === "string" ? disc.token_endpoint : null;
  const supportedScopes = Array.isArray(disc.scopes_supported)
    ? disc.scopes_supported.map(String)
    : [];

  if (!authorizationEndpoint) issues.push("Missing authorization_endpoint in OIDC discovery.");
  if (!tokenEndpoint) issues.push("Missing token_endpoint in OIDC discovery.");
  if (!jwksUrl) issues.push("Missing jwks_uri in OIDC discovery.");

  const activeKeyIds: string[] = [];
  if (jwksUrl) {
    const jwksRes = await fetchImpl(jwksUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!jwksRes.ok) {
      issues.push(`JWKS endpoint returned HTTP ${jwksRes.status}.`);
    } else {
      const jwks = (await jwksRes.json()) as {
        keys?: Array<{ kty?: string; alg?: string; kid?: string }>;
      };
      const rsaKeys = (jwks.keys ?? []).filter((k) => k.kty === "RSA");
      if (rsaKeys.length === 0) {
        issues.push("No RSA public keys found in JWKS.");
      }
      for (const k of rsaKeys) {
        if (k.kid) activeKeyIds.push(k.kid);
      }
    }
  }

  return {
    ok: issues.length === 0,
    issuer,
    discoveryUrl,
    jwksUrl,
    activeKeyIds,
    supportedScopes,
    authorizationEndpoint,
    tokenEndpoint,
    issues,
  };
}

export type WebhookTestEventType =
  | "purchase.provision_key"
  | "purchase.refunded"
  | "purchase.completed"
  | "webhook.test";

export interface TestWebhookInput {
  url: string;
  webhookSecret?: string;
  eventType?: WebhookTestEventType;
  toolSlug?: string;
  dryRun?: boolean;
  licenseKeyForRefund?: string;
  allowRemote?: boolean;
  fetchImpl?: typeof fetch;
}

export interface TestWebhookResult {
  ok: boolean;
  blockedBySafetyGuard?: boolean;
  targetUrl: string;
  eventType: WebhookTestEventType;
  httpStatus: number | null;
  latencyMs: number;
  usedSyntheticSecret: boolean;
  hint?: string;
  requestHeadersSent: Record<string, string>;
  responseBodyPreview: string | null;
  checks: Array<{ check: string; passed: boolean; detail: string }>;
}

export async function testFulfillmentWebhook(
  input: TestWebhookInput
): Promise<TestWebhookResult> {
  const eventType: WebhookTestEventType =
    input.eventType ?? "purchase.provision_key";
  const allowRemote =
    input.allowRemote ??
    process.env.DIMESTALL_ALLOW_REMOTE_WEBHOOK_TEST === "true";

  if (!allowRemote && !isLocalhostUrl(input.url)) {
    return {
      ok: false,
      blockedBySafetyGuard: true,
      targetUrl: input.url,
      eventType,
      httpStatus: null,
      latencyMs: 0,
      usedSyntheticSecret: false,
      requestHeadersSent: {},
      responseBodyPreview: null,
      checks: [
        {
          check: "localhost_safety_guard",
          passed: false,
          detail:
            "Blocked for safety: test_fulfillment_webhook only sends requests to localhost / 127.0.0.1 / [::1] by default to prevent SSRF. Set DIMESTALL_ALLOW_REMOTE_WEBHOOK_TEST=true in your MCP environment only if you explicitly want to test a remote staging URL, or use Creator Studio → Send Dry-Run Test.",
        },
      ],
    };
  }

  const secret =
    input.webhookSecret?.trim() || "whsec_local_mcp_test_secret_do_not_use_in_prod";
  const usedSyntheticSecret = !input.webhookSecret?.trim();
  const toolSlug = (input.toolSlug || "your-app-slug").trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const eventId = `evt_mcp_${crypto.randomBytes(6).toString("hex")}`;
  const purchaseId = `0194mcp${crypto.randomBytes(6).toString("hex")}`;
  const idempotencyKey = `prov_${purchaseId}`;

  let payload: Record<string, unknown>;
  if (eventType === "purchase.provision_key") {
    payload = {
      id: eventId,
      event: "purchase.provision_key",
      type: "purchase.provision_key",
      idempotencyKey,
      purchaseId,
      toolId: "01940000-0000-7000-8000-000000000001",
      toolSlug,
      licenseType: "personal",
      buyer: {
        id: "01940000-0000-7000-8000-000000000002",
        username: "mcp_test_buyer",
      },
      grossCents: 1500,
      dryRun: input.dryRun ?? true,
      createdAt: nowIso,
    };
  } else if (eventType === "purchase.refunded") {
    payload = {
      id: eventId,
      type: "purchase.refunded",
      createdAt: nowIso,
      data: {
        purchaseId,
        toolId: "01940000-0000-7000-8000-000000000001",
        toolSlug,
        buyerId: "01940000-0000-7000-8000-000000000002",
        refundedCents: 1500,
        reason: "MCP local dry-run 48h refund test",
        licenseKey: input.licenseKeyForRefund || "MYAPP-DRYRUN-0001-OK",
        keySource: "creator_fulfillment_webhook",
        refundedAt: nowIso,
      },
    };
  } else if (eventType === "purchase.completed") {
    payload = {
      id: eventId,
      type: "purchase.completed",
      createdAt: nowIso,
      data: {
        purchaseId,
        toolId: "01940000-0000-7000-8000-000000000001",
        toolSlug,
        buyerId: "01940000-0000-7000-8000-000000000002",
        grossCents: 1500,
        licenseType: "personal",
      },
    };
  } else {
    payload = {
      id: eventId,
      type: "webhook.test",
      createdAt: nowIso,
      data: {
        toolSlug,
        message: "DimeStall local MCP webhook test",
      },
    };
  }

  const rawBody = JSON.stringify(payload);
  const { signatureHeader } = signDimeStallWebhook(rawBody, secret);

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-DimeStall-Event": eventType,
    "X-DimeStall-Delivery": eventId,
    ...(eventType === "purchase.provision_key"
      ? { "X-DimeStall-Idempotency-Key": idempotencyKey }
      : {}),
    "X-DimeStall-Signature": signatureHeader,
  };

  const fetchImpl = input.fetchImpl ?? globalThis.fetch;
  const startedAt = Date.now();
  let res: Response;
  try {
    res = await fetchImpl(input.url, {
      method: "POST",
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    return {
      ok: false,
      targetUrl: input.url,
      eventType,
      httpStatus: null,
      latencyMs,
      usedSyntheticSecret,
      requestHeadersSent: headers,
      responseBodyPreview: null,
      checks: [
        {
          check: "http_reachability",
          passed: false,
          detail: `Request failed after ${latencyMs}ms: ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
    };
  }

  const latencyMs = Date.now() - startedAt;
  const bodyText = await res.text();
  const preview = bodyText.slice(0, 600);
  const checks: TestWebhookResult["checks"] = [];

  const statusPassed = res.status >= 200 && res.status < 300;
  const synthetic401Hint =
    res.status === 401 && usedSyntheticSecret
      ? "Note: webhookSecret was omitted, so a random synthetic test secret was used — pass webhookSecret matching your local server's DS_FULFILLMENT_SECRET (or DS_WEBHOOK_SECRET)."
      : undefined;
  checks.push({
    check: "http_status_2xx",
    passed: statusPassed,
    detail: statusPassed
      ? `Returned HTTP ${res.status}.`
      : synthetic401Hint
        ? `Expected HTTP 200 OK, received HTTP ${res.status}. ${synthetic401Hint}`
        : `Expected HTTP 200 OK, received HTTP ${res.status}.`,
  });

  const latencyPassed = latencyMs <= 8000;
  checks.push({
    check: "latency_under_8s",
    passed: latencyPassed,
    detail: `Responded in ${latencyMs}ms (DimeStall enforces an 8000ms timeout).`,
  });

  if (eventType === "purchase.provision_key" && statusPassed) {
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(bodyText) as Record<string, unknown>;
      checks.push({
        check: "valid_json_response",
        passed: true,
        detail: "Response is valid JSON.",
      });
    } catch {
      checks.push({
        check: "valid_json_response",
        passed: false,
        detail: "Response body is not valid JSON.",
      });
    }

    if (parsed) {
      const key = parsed.licenseKey;
      const keyValid =
        typeof key === "string" && LICENSE_KEY_REGEX.test(key);
      checks.push({
        check: "license_key_contract",
        passed: keyValid,
        detail: keyValid
          ? `Received valid licenseKey (${String(key).length} chars).`
          : "Missing or invalid 'licenseKey' string (must be 4–256 chars with no whitespace or control characters).",
      });

      if (parsed.redemptionUrl !== undefined && parsed.redemptionUrl !== null) {
        let validUrl = false;
        if (typeof parsed.redemptionUrl === "string") {
          try {
            const u = new URL(parsed.redemptionUrl);
            validUrl = u.protocol === "https:" || u.protocol === "http:";
          } catch {
            validUrl = false;
          }
        }
        checks.push({
          check: "optional_redemption_url",
          passed: validUrl,
          detail: validUrl
            ? "Optional redemptionUrl is a valid HTTP(S) URL."
            : "Optional redemptionUrl must be a valid http:// or https:// URL.",
        });
      }
    }
  }

  return {
    ok: checks.every((c) => c.passed),
    targetUrl: input.url,
    eventType,
    httpStatus: res.status,
    latencyMs,
    usedSyntheticSecret,
    ...(synthetic401Hint ? { hint: synthetic401Hint } : {}),
    requestHeadersSent: headers,
    responseBodyPreview: preview,
    checks,
  };
}

export async function verifyLicenseKeyTest(params: {
  toolSlug: string;
  licenseKey: string;
  deviceId: string;
  issuer?: string;
  fetchImpl?: typeof fetch;
}) {
  const issuer = normalizeIssuer(params.issuer);
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;

  const res = await fetchImpl(`${issuer}/api/v1/licenses/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      toolSlug: params.toolSlug.trim().toLowerCase(),
      licenseKey: params.licenseKey.trim(),
      deviceId: params.deviceId.trim(),
    }),
    signal: AbortSignal.timeout(8000),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return {
    httpStatus: res.status,
    endpoint: `${issuer}/api/v1/licenses/verify`,
    valid: Boolean(data.valid),
    reason: String(data.reason || (res.ok ? "VALID" : "INVALID_RESPONSE")),
    activatedDevices:
      typeof data.activatedDevices === "number" ? data.activatedDevices : 0,
    maxDevices: typeof data.maxDevices === "number" ? data.maxDevices : 0,
  };
}

export async function checkKeyPoolStatus(params: {
  toolSlug: string;
  issuer?: string;
  creatorApiKey?: string;
  credentialsFilePath?: string;
  fetchImpl?: typeof fetch;
}) {
  const issuer = normalizeIssuer(params.issuer);
  const apiKey = (
    params.creatorApiKey ??
    process.env.DIMESTALL_CREATOR_API_KEY ??
    ""
  ).trim();

  if (!apiKey) {
    const stored = loadStoredCredential(issuer, params.credentialsFilePath);
    const hasActiveStoredToken =
      Boolean(stored?.apiKey) &&
      (!stored?.expiresAt || Date.parse(stored.expiresAt) > Date.now());
    const storedScopes =
      stored?.scopes && stored.scopes.length > 0
        ? stored.scopes.join(", ")
        : "listings:read, listings:write";

    return {
      ok: false,
      error: "CREATOR_API_KEY_NOT_SET",
      message: hasActiveStoredToken
        ? `You are connected to ${issuer} via a 24h draft-only token (${storedScopes}), which does not include Creator Key Pool access. To inspect key pool stock, create a Studio API key with 'keys:read' scope at ${issuer}/studio/api-keys and set DIMESTALL_CREATOR_API_KEY in your local MCP environment.`
        : `DIMESTALL_CREATOR_API_KEY is not set in the MCP server environment. Create a Studio API key with 'keys:read' scope at ${issuer}/studio/api-keys and set DIMESTALL_CREATOR_API_KEY locally (for safety, raw secrets are never accepted in tool prompts).`,
    };
  }

  const slug = params.toolSlug.trim().toLowerCase();
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;

  const res = await fetchImpl(
    `${issuer}/api/creator/tools/${encodeURIComponent(slug)}/keys/pool?status=available`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
    }
  );

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    summary?: {
      toolSlug: string;
      availableCount: number;
      assignedCount: number;
      refundedCount: number;
      revokedCount: number;
      lowStockThreshold: number;
    };
  };

  if (!res.ok) {
    return {
      ok: false,
      httpStatus: res.status,
      error: data.error || "KEY_POOL_REQUEST_FAILED",
      message: `DimeStall returned HTTP ${res.status}. Verify your Studio API key has 'keys:read' scope and belongs to "${slug}".`,
    };
  }

  const summary = data.summary;
  const lowStock =
    summary !== undefined &&
    summary.availableCount <= summary.lowStockThreshold;

  return {
    ok: true,
    toolSlug: slug,
    summary,
    lowStock,
    warning: lowStock
      ? `Low stock alert: only ${summary?.availableCount} key(s) available (threshold: ${summary?.lowStockThreshold}). Checkout automatically blocks when availableCount reaches 0.`
      : null,
  };
}
