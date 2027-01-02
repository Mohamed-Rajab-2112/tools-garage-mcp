import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeIssuer } from "./knowledge.js";

export interface StoredIssuerCredential {
  apiKey: string;
  keyPrefix: string;
  scopes: string[];
  expiresAt: string | null;
  creatorHandle: string | null;
  studioName: string | null;
  connectedAt: string;
}

interface CredentialsFilePayload {
  version: 1;
  issuers: Record<string, StoredIssuerCredential>;
}

export function getDefaultCredentialsFilePath(): string {
  const override = process.env.DIMESTALL_CREDENTIALS_FILE?.trim();
  if (override) return path.resolve(override);
  if (process.platform === "win32" && process.env.APPDATA) {
    return path.join(process.env.APPDATA, "dimestall", "credentials.json");
  }
  const xdgConfig = process.env.XDG_CONFIG_HOME?.trim();
  const baseDir = xdgConfig || path.join(os.homedir(), ".config");
  return path.join(baseDir, "dimestall", "credentials.json");
}

function readCredentialsFile(filePath: string): CredentialsFilePayload {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<CredentialsFilePayload>;
    if (
      parsed &&
      parsed.version === 1 &&
      parsed.issuers &&
      typeof parsed.issuers === "object"
    ) {
      return { version: 1, issuers: { ...parsed.issuers } };
    }
  } catch {
    // File missing or malformed
  }
  return { version: 1, issuers: {} };
}

function writeCredentialsFile(
  filePath: string,
  payload: CredentialsFilePayload
): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // Windows or restricted FS
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
  try {
    fs.chmodSync(tmpPath, 0o600);
  } catch {
    // Best-effort on non-POSIX
  }
  fs.renameSync(tmpPath, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Best-effort on non-POSIX
  }
}

export function loadStoredCredential(
  issuer: string,
  credentialsFilePath = getDefaultCredentialsFilePath()
): StoredIssuerCredential | null {
  const origin = normalizeIssuer(issuer);
  const data = readCredentialsFile(credentialsFilePath);
  return data.issuers[origin] ?? null;
}

export function saveStoredCredential(
  issuer: string,
  cred: StoredIssuerCredential,
  credentialsFilePath = getDefaultCredentialsFilePath()
): void {
  const origin = normalizeIssuer(issuer);
  const data = readCredentialsFile(credentialsFilePath);
  data.issuers[origin] = cred;
  writeCredentialsFile(credentialsFilePath, data);
}

export function clearStoredCredential(
  issuer: string,
  credentialsFilePath = getDefaultCredentialsFilePath()
): boolean {
  const origin = normalizeIssuer(issuer);
  const data = readCredentialsFile(credentialsFilePath);
  if (!(origin in data.issuers)) return false;
  delete data.issuers[origin];
  writeCredentialsFile(credentialsFilePath, data);
  return true;
}

export type ResolvedPinnedAuth =
  | {
      ok: true;
      issuer: string;
      apiKey: string;
      source: "option" | "env" | "stored_file";
      keyPrefix?: string;
      expiresAt?: string | null;
      scopes?: string[];
      creatorHandle?: string | null;
      studioName?: string | null;
    }
  | {
      ok: false;
      issuer: string;
      reason: "not_connected" | "expired";
      message: string;
    };

/**
 * Resolves credentials strictly pinned to `defaultIssuer` (configured via server
 * options or DIMESTALL_ISSUER env var). Never honors prompt-controlled origins.
 */
export function resolvePinnedCreatorAuth(params: {
  defaultIssuer: string;
  creatorApiKey?: string;
  credentialsFilePath?: string;
}): ResolvedPinnedAuth {
  const issuer = normalizeIssuer(params.defaultIssuer);

  const explicit = params.creatorApiKey?.trim();
  if (explicit) {
    return { ok: true, issuer, apiKey: explicit, source: "option" };
  }

  const envKey = process.env.DIMESTALL_CREATOR_API_KEY?.trim();
  if (envKey) {
    return { ok: true, issuer, apiKey: envKey, source: "env" };
  }

  const stored = loadStoredCredential(
    issuer,
    params.credentialsFilePath ?? getDefaultCredentialsFilePath()
  );
  if (!stored || !stored.apiKey) {
    return {
      ok: false,
      issuer,
      reason: "not_connected",
      message: `Not connected to ${issuer}. Run \`connect_dimestall_account\` (1-click 24h browser approval) or \`npx @dimestall/mcp login\`, or set DIMESTALL_CREATOR_API_KEY in your local MCP environment. You can also use \`prepare_listing_draft\` completely offline with zero auth.`,
    };
  }

  if (stored.expiresAt && Date.parse(stored.expiresAt) <= Date.now()) {
    return {
      ok: false,
      issuer,
      reason: "expired",
      message: `Your local DimeStall MCP connection for ${issuer} expired at ${stored.expiresAt}. Run \`connect_dimestall_account\` or \`npx @dimestall/mcp login\` to approve a fresh 24-hour draft-only token.`,
    };
  }

  return {
    ok: true,
    issuer,
    apiKey: stored.apiKey,
    source: "stored_file",
    keyPrefix: stored.keyPrefix,
    expiresAt: stored.expiresAt,
    scopes: stored.scopes,
    creatorHandle: stored.creatorHandle,
    studioName: stored.studioName,
  };
}

export async function startDeviceAuth(params: {
  issuer: string;
  clientName?: string;
  fetchImpl?: typeof fetch;
}) {
  const issuer = normalizeIssuer(params.issuer);
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const clientName = (params.clientName?.trim() || "@dimestall/mcp").slice(0, 80);

  const res = await fetchImpl(`${issuer}/api/creator/device-auth/start`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      clientName,
      requestedScopes: ["listings:read", "listings:write"],
    }),
    signal: AbortSignal.timeout(8000),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false as const,
      issuer,
      httpStatus: res.status,
      error: String(data.error || "DEVICE_AUTH_START_FAILED"),
      message: `Could not start browser connect on ${issuer} (HTTP ${res.status}).`,
    };
  }

  return {
    ok: true as const,
    issuer,
    deviceCode: String(data.deviceCode || ""),
    userCode: String(data.userCode || ""),
    verificationUri: String(data.verificationUri || `${issuer}/studio/connect`),
    verificationUriComplete: String(
      data.verificationUriComplete ||
        `${issuer}/studio/connect?code=${encodeURIComponent(String(data.userCode || ""))}`
    ),
    requestedScopes: Array.isArray(data.requestedScopes)
      ? data.requestedScopes.map(String)
      : ["listings:read", "listings:write"],
    expiresIn: typeof data.expiresIn === "number" ? data.expiresIn : 600,
    interval: typeof data.interval === "number" ? data.interval : 3,
    safetyGuarantee:
      "Draft-only scopes (listings:read, listings:write). Default 24-hour auto-expiry. Cannot publish live, submit for review, or touch payouts/account settings.",
  };
}

export async function pollDeviceAuth(params: {
  issuer: string;
  deviceCode: string;
  credentialsFilePath?: string;
  fetchImpl?: typeof fetch;
}) {
  const issuer = normalizeIssuer(params.issuer);
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;

  const res = await fetchImpl(`${issuer}/api/creator/device-auth/poll`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ deviceCode: params.deviceCode.trim() }),
    signal: AbortSignal.timeout(8000),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false as const,
      status: "error" as const,
      issuer,
      httpStatus: res.status,
      error: String(data.error || "DEVICE_AUTH_POLL_FAILED"),
      message: `Polling failed on ${issuer} (HTTP ${res.status}).`,
    };
  }

  const status = String(data.status || "pending");
  if (status === "approved" && typeof data.apiKey === "string") {
    const creator = (data.creator ?? {}) as {
      handle?: string | null;
      studioName?: string | null;
    };
    const keyPrefix = String(data.keyPrefix || `${data.apiKey.slice(0, 14)}••••`);
    const scopes = Array.isArray(data.scopes)
      ? data.scopes.map(String)
      : ["listings:read", "listings:write"];
    const expiresAt = typeof data.expiresAt === "string" ? data.expiresAt : null;

    // Persist directly to 0o600 local credentials file; NEVER echo raw apiKey back into LLM context
    const filePath = params.credentialsFilePath ?? getDefaultCredentialsFilePath();
    saveStoredCredential(
      issuer,
      {
        apiKey: data.apiKey,
        keyPrefix,
        scopes,
        expiresAt,
        creatorHandle: creator.handle ?? null,
        studioName: creator.studioName ?? null,
        connectedAt: new Date().toISOString(),
      },
      filePath
    );

    return {
      ok: true as const,
      status: "approved" as const,
      connected: true,
      issuer,
      keyPrefix,
      scopes,
      expiresAt,
      creator: {
        handle: creator.handle ?? null,
        studioName: creator.studioName ?? null,
      },
      storedAt: filePath,
      message: `Connected to ${issuer} as ${creator.studioName || creator.handle || "Creator"} (draft-only token ${keyPrefix}${expiresAt ? `, expires ${expiresAt}` : ""}).`,
    };
  }

  return {
    ok: true as const,
    status: status as "pending" | "slow_down" | "denied" | "expired" | "consumed",
    connected: false,
    issuer,
    interval: typeof data.interval === "number" ? data.interval : 3,
    message:
      status === "pending" || status === "slow_down"
        ? "Waiting for browser approval on /studio/connect..."
        : status === "denied"
          ? "Authorization request was denied in the browser."
          : status === "consumed"
            ? "This device code was already redeemed."
            : "This device code expired. Call connect_dimestall_account to start a new 10-minute session.",
  };
}

export async function fetchCreatorWhoami(params: {
  defaultIssuer: string;
  creatorApiKey?: string;
  credentialsFilePath?: string;
  fetchImpl?: typeof fetch;
}) {
  const auth = resolvePinnedCreatorAuth(params);
  if (!auth.ok) {
    return {
      ok: false as const,
      connected: false,
      issuer: auth.issuer,
      reason: auth.reason,
      message: auth.message,
    };
  }

  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const res = await fetchImpl(`${auth.issuer}/api/creator/whoami`, {
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(8000),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errCode = String(data.error || "UNAUTHORIZED");
    return {
      ok: false as const,
      connected: false,
      issuer: auth.issuer,
      httpStatus: res.status,
      error: errCode,
      message:
        errCode === "CREATOR_API_KEY_EXPIRED"
          ? "Your MCP token has expired. Run `connect_dimestall_account` or `npx @dimestall/mcp login` to approve a fresh 24-hour token."
          : `Authentication failed on ${auth.issuer} (HTTP ${res.status}: ${errCode}).`,
    };
  }

  return {
    ok: true as const,
    connected: true,
    issuer: auth.issuer,
    authSource: auth.source,
    handle: typeof data.handle === "string" ? data.handle : null,
    studioName: typeof data.studioName === "string" ? data.studioName : null,
    countryEligible: Boolean(data.countryEligible),
    canPublishFreeTools: Boolean(data.canPublishFreeTools),
    scopes: Array.isArray(data.scopes) ? data.scopes.map(String) : [],
    keyExpiresAt: typeof data.keyExpiresAt === "string" ? data.keyExpiresAt : null,
  };
}
