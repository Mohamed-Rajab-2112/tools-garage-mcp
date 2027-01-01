import type { IntegrationPath, PlatformType } from "./templates.js";

export interface ValidationFinding {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  fix: string;
}

export interface ValidateConfigInput {
  platform?: PlatformType;
  path: IntegrationPath;
  clientId?: string;
  redirectUris?: string[];
  webhookUrl?: string;
  scopes?: string[];
  codeSnippet?: string;
}

export interface ValidateConfigResult {
  status: "pass" | "warn" | "fail";
  summary: string;
  findings: ValidationFinding[];
}

const MOBILE_PLATFORMS = new Set<PlatformType>(["android", "ios", "flutter"]);
const VALID_SCOPES = new Set(["openid", "profile", "email", "entitlements"]);

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1";
}

export function validateIntegrationConfig(
  input: ValidateConfigInput
): ValidateConfigResult {
  const findings: ValidationFinding[] = [];

  // 1. Mobile store compliance check
  if (input.platform && MOBILE_PLATFORMS.has(input.platform) && input.path !== "oidc") {
    findings.push({
      severity: "error",
      code: "MOBILE_STORE_COMPLIANCE_VIOLATION",
      message: `Platform "${input.platform}" cannot use "${input.path}" for Google Play or Apple App Store releases.`,
      fix: 'Switch to path "oidc" (Sign in with DimeStall via OIDC + PKCE) and remove manual license-key inputs.',
    });
  }

  // 2. Client ID / Tool slug checks
  if (!input.clientId || !input.clientId.trim()) {
    findings.push({
      severity: "warning",
      code: "MISSING_CLIENT_ID",
      message: "No clientId / toolSlug was provided.",
      fix: "Pass your app's DimeStall URL slug or immutable OAuth Client ID from Creator Studio.",
    });
  } else {
    const cid = input.clientId.trim();
    if (cid === "your-app-slug" || cid.includes("<") || cid.includes(">")) {
      findings.push({
        severity: "warning",
        code: "PLACEHOLDER_CLIENT_ID",
        message: `clientId "${cid}" looks like a placeholder value.`,
        fix: "Replace it with your real app slug / Client ID from Creator Studio.",
      });
    } else if (!/^[a-zA-Z0-9._-]+$/.test(cid)) {
      findings.push({
        severity: "error",
        code: "INVALID_CLIENT_ID_FORMAT",
        message: `clientId "${cid}" contains unsupported whitespace or characters.`,
        fix: "Use only lowercase letters, numbers, hyphens, dots, or underscores matching your Creator Studio Client ID.",
      });
    }
  }

  // 3. OIDC redirect URI checks
  if (input.path === "oidc") {
    if (!input.redirectUris || input.redirectUris.length === 0) {
      findings.push({
        severity: "warning",
        code: "NO_REDIRECT_URIS_PROVIDED",
        message: "No redirectUris were provided for OIDC validation.",
        fix: "Provide the exact redirect URI(s) registered in Creator Studio → Auth & Webhooks.",
      });
    } else {
      for (const rawUri of input.redirectUris) {
        const uri = rawUri.trim();
        let parsed: URL;
        try {
          parsed = new URL(uri);
        } catch {
          findings.push({
            severity: "error",
            code: "INVALID_REDIRECT_URI",
            message: `Redirect URI "${uri}" is not a valid URL.`,
            fix: "Use a full URL such as https://myapp.com/auth/callback, http://127.0.0.1/callback, or myapp://oauth-callback.",
          });
          continue;
        }

        if (parsed.hash) {
          findings.push({
            severity: "error",
            code: "REDIRECT_URI_FRAGMENT_FORBIDDEN",
            message: `Redirect URI "${uri}" contains a URL fragment (#...). OAuth 2.0 forbids fragments in redirect URIs.`,
            fix: "Remove the #fragment from your redirect URI.",
          });
        }

        if (parsed.protocol === "http:" && !isLoopbackHost(parsed.hostname)) {
          findings.push({
            severity: "error",
            code: "INSECURE_HTTP_REDIRECT_URI",
            message: `Redirect URI "${uri}" uses plain HTTP on a non-localhost host.`,
            fix: "Use HTTPS for all non-loopback redirect URIs.",
          });
        }

        if (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname)) {
          findings.push({
            severity: "info",
            code: "LOOPBACK_REDIRECT_NOTE",
            message: `Loopback redirect URI "${uri}" is valid for local development or native RFC 8252 apps.`,
            fix: parsed.port
              ? "Because a port is specified, DimeStall enforces an exact port match. Omit the port (e.g. http://127.0.0.1/callback) if your desktop app picks an ephemeral port."
              : "Portless loopback allows any ephemeral port on this exact host and path. Also remember not to mix localhost and 127.0.0.1 in browser localStorage.",
          });
        }

        if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
          findings.push({
            severity: "warning",
            code: "TRAILING_SLASH_REDIRECT_URI",
            message: `Redirect URI "${uri}" has a trailing slash.`,
            fix: "DimeStall compares redirect URIs verbatim — make sure your app code and Creator Studio allowlist match character-for-character.",
          });
        }
      }
    }

    // Scopes check
    if (input.scopes && input.scopes.length > 0) {
      const unknown = input.scopes.filter((s) => !VALID_SCOPES.has(s));
      if (unknown.length > 0) {
        findings.push({
          severity: "error",
          code: "UNKNOWN_OAUTH_SCOPE",
          message: `Unsupported OAuth scope(s): ${unknown.join(", ")}.`,
          fix: 'Supported scopes are: "openid", "profile", "email", "entitlements".',
        });
      }
      if (!input.scopes.includes("openid")) {
        findings.push({
          severity: "warning",
          code: "MISSING_OPENID_SCOPE",
          message: '"openid" scope is missing from requested scopes.',
          fix: 'Always include "openid" (plus "profile" and "entitlements").',
        });
      }
      if (!input.scopes.includes("entitlements")) {
        findings.push({
          severity: "warning",
          code: "MISSING_ENTITLEMENTS_SCOPE",
          message: '"entitlements" scope is missing — license ownership will not be included.',
          fix: 'Include "entitlements" in your requested scopes.',
        });
      }
      if (input.scopes.includes("email")) {
        findings.push({
          severity: "info",
          code: "EMAIL_SCOPE_TOGGLE_REQUIRED",
          message: 'You requested the optional "email" scope.',
          fix: "Make sure you toggle ON 'Allow email scope' in Creator Studio → Auth & Webhooks or email will be omitted.",
        });
      }
    }
  }

  // 4. Webhook URL checks
  if (input.webhookUrl) {
    let parsed: URL | null = null;
    try {
      parsed = new URL(input.webhookUrl.trim());
    } catch {
      findings.push({
        severity: "error",
        code: "INVALID_WEBHOOK_URL",
        message: `Webhook URL "${input.webhookUrl}" is not a valid URL.`,
        fix: "Use a full HTTPS URL such as https://api.myapp.com/dimestall/fulfill.",
      });
    }

    if (parsed) {
      if (parsed.protocol !== "https:") {
        if (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname)) {
          findings.push({
            severity: "warning",
            code: "LOCALHOST_WEBHOOK_URL",
            message: `Webhook URL "${input.webhookUrl}" points to localhost.`,
            fix: "Localhost URLs work with the MCP test_fulfillment_webhook tool during development, but Creator Studio requires a public HTTPS URL in production.",
          });
        } else {
          findings.push({
            severity: "error",
            code: "WEBHOOK_HTTPS_REQUIRED",
            message: `Webhook URL "${input.webhookUrl}" must use HTTPS.`,
            fix: "Serve your fulfillment/lifecycle webhook over HTTPS with a valid TLS certificate.",
          });
        }
      }
    }
  } else if (input.path === "dynamic_fulfillment") {
    findings.push({
      severity: "warning",
      code: "MISSING_WEBHOOK_URL",
      message: "No webhookUrl provided for dynamic_fulfillment validation.",
      fix: "Configure your HTTPS fulfillment URL in Creator Studio → Keys & Licensing.",
    });
  }

  // 5. Optional static code snippet audit
  if (input.codeSnippet && input.codeSnippet.trim()) {
    const code = input.codeSnippet;

    // Hardcoded secrets
    if (/\b(whsec_[A-Za-z0-9_-]{8,}|ds_sk_[A-Za-z0-9_-]{8,})\b/.test(code)) {
      findings.push({
        severity: "error",
        code: "HARDCODED_SECRET_DETECTED",
        message: "Detected what looks like a hardcoded DimeStall secret (whsec_... or ds_sk_...) in source code.",
        fix: "Move secrets immediately to environment variables (process.env.DS_WEBHOOK_SECRET / DS_FULFILLMENT_SECRET / DS_CREATOR_API_KEY) and rotate any leaked secret in Creator Studio.",
      });
    }

    // Wrong API paths often hallucinated by LLMs
    if (/\/oauth\/token\b/.test(code) && !/\/api\/v1\/oauth\/token\b/.test(code)) {
      findings.push({
        severity: "error",
        code: "WRONG_TOKEN_ENDPOINT_PATH",
        message: "Found '/oauth/token' without '/api/v1' prefix.",
        fix: "DimeStall token endpoint is POST /api/v1/oauth/token (authorize page is /oauth/authorize).",
      });
    }
    if (
      /\/entitlements\/check\b/.test(code) &&
      !/\/api\/v1\/entitlements\/check\b/.test(code)
    ) {
      findings.push({
        severity: "error",
        code: "WRONG_ENTITLEMENTS_ENDPOINT_PATH",
        message: "Found '/entitlements/check' without '/api/v1' prefix.",
        fix: "DimeStall live entitlement endpoint is GET /api/v1/entitlements/check.",
      });
    }
    if (
      /\/licenses\/verify\b/.test(code) &&
      !/\/api\/v1\/licenses\/verify\b/.test(code)
    ) {
      findings.push({
        severity: "error",
        code: "WRONG_LICENSE_ENDPOINT_PATH",
        message: "Found '/licenses/verify' without '/api/v1' prefix.",
        fix: "DimeStall license verification endpoint is POST /api/v1/licenses/verify.",
      });
    }

    // React Strict Mode double-callback check
    if (
      /useEffect\s*\(/.test(code) &&
      /handleCallback\s*\(/.test(code) &&
      !/useRef/.test(code)
    ) {
      findings.push({
        severity: "warning",
        code: "REACT_STRICT_MODE_CALLBACK_RISK",
        message:
          "handleCallback() is called inside useEffect() without a useRef guard.",
        fix: "Add a useRef(false) guard so React Strict Mode in development does not execute handleCallback() twice and trigger INVALID_OAUTH_STATE.",
      });
    }

    // Express raw-body check
    if (
      /(verifyWebhook|x-dimestall-signature)/i.test(code) &&
      /express\s*\(/i.test(code) &&
      !/express\.raw\s*\(/.test(code)
    ) {
      findings.push({
        severity: "warning",
        code: "EXPRESS_RAW_BODY_MISSING",
        message:
          "Express webhook handler references signature verification without express.raw().",
        fix: 'Use express.raw({ type: "application/json" }) on the webhook route before express.json() so HMAC-SHA256 verifies the exact raw body.',
      });
    }

    // Mobile store external checkout anti-steering guard
    if (input.platform && MOBILE_PLATFORMS.has(input.platform)) {
      const mentionsExternalPurchase =
        /(purchaseUrl|purchase_url|\/checkout\/|BuyOnDimeStallButton|BuyOnDimestallButton|redirectToPurchaseIfUnlicensed\s*:\s*true)/i.test(
          code
        );
      const hasStoreFlavorGuard =
        /(IS_PLAY_DISTRIBUTION|isPlayStore|isAppStore|allowExternalPurchase|directFlavor|DIRECT_DISTRIBUTION)/i.test(
          code
        );
      if (mentionsExternalPurchase && !hasStoreFlavorGuard) {
        findings.push({
          severity: "warning",
          code: "MOBILE_STORE_EXTERNAL_CHECKOUT_RISK",
          message: `Mobile platform "${input.platform}" references external Dimestall checkout (purchaseUrl / Buy button / redirectToPurchaseIfUnlicensed) without an apparent store-distribution guard.`,
          fix: "Google Play and Apple App Store binaries must suppress external checkout redirects and Buy links (gate them strictly to non-store direct builds such as !BuildConfig.IS_PLAY_DISTRIBUTION). Free ($0) apps auto-claim automatically on OAuth login without any checkout link.",
        });
      }
    }

    // Dynamic fulfillment essentials
    if (/purchase\.provision_key/.test(code)) {
      if (!/dryRun/.test(code)) {
        findings.push({
          severity: "warning",
          code: "MISSING_DRY_RUN_HANDLING",
          message: "purchase.provision_key handler does not appear to check dryRun.",
          fix: "Check event.dryRun and return a synthetic sample licenseKey without writing to your database so Creator Studio Dry-Run Test works cleanly.",
        });
      }
      if (!/idempotencyKey/.test(code)) {
        findings.push({
          severity: "warning",
          code: "MISSING_IDEMPOTENCY_KEY",
          message:
            "purchase.provision_key handler does not reference idempotencyKey.",
          fix: "Key your license creation by event.idempotencyKey so retries never mint duplicate keys for the same purchase.",
        });
      }
      if (!/purchase\.refunded/.test(code)) {
        findings.push({
          severity: "warning",
          code: "MISSING_REFUND_REVOCATION_HANDLER",
          message:
            "Dynamic fulfillment handler does not appear to handle purchase.refunded.",
          fix: "Handle event.type === 'purchase.refunded' and revoke event.data.licenseKey so 48-hour refunds deactivate keys automatically.",
        });
      }
    }
  }

  const errorCount = findings.filter((f) => f.severity === "error").length;
  const warnCount = findings.filter((f) => f.severity === "warning").length;

  const status: ValidateConfigResult["status"] =
    errorCount > 0 ? "fail" : warnCount > 0 ? "warn" : "pass";

  const summary =
    status === "pass"
      ? "All checked DimeStall integration rules passed with no errors or warnings."
      : `Audit finished with ${errorCount} error(s) and ${warnCount} warning(s).`;

  return { status, summary, findings };
}
