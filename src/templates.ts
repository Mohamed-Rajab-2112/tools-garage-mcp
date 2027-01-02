import { normalizeIssuer } from "./knowledge.js";

export type PlatformType =
  | "web_spa"
  | "pwa"
  | "pwa_mobile"
  | "nextjs"
  | "react"
  | "android"
  | "ios"
  | "flutter"
  | "electron"
  | "tauri"
  | "chrome_extension"
  | "desktop_cli"
  | "backend_api"
  | "existing_keys";

export type IntegrationPath =
  | "oidc"
  | "ds_managed"
  | "creator_key_pool"
  | "dynamic_fulfillment";

export type FrameworkType =
  | "nextjs_app_router"
  | "react_vite"
  | "vanilla_web"
  | "node_express"
  | "node_fastify"
  | "python_fastapi"
  | "chrome_mv3"
  | "electron"
  | "tauri"
  | "android_kotlin"
  | "ios_swift"
  | "flutter"
  | "python_cli"
  | "curl_http";

export interface RecommendPathInput {
  platform: PlatformType;
  hasExistingLicenseSystem?: boolean;
  hasBackend?: boolean;
  wantsMobileAppStore?: boolean;
  alreadyGeneratesKeys?: boolean;
  issuer?: string;
}

export interface RecommendPathResult {
  recommendedPath: IntegrationPath;
  pathTitle: string;
  effort: string;
  why: string[];
  complianceWarnings: string[];
  packagesToInstall: string[];
  creatorStudioSteps: string[];
  suggestedFramework: FrameworkType;
  alternativePaths: Array<{ path: IntegrationPath; whenToPick: string }>;
  nextStepHint: string;
}

const MOBILE_PLATFORMS = new Set<PlatformType>(["android", "ios", "flutter"]);
const MOBILE_FRAMEWORKS = new Set<FrameworkType>([
  "android_kotlin",
  "ios_swift",
  "flutter",
]);

function inferFramework(platform: PlatformType, path: IntegrationPath): FrameworkType {
  switch (platform) {
    case "nextjs":
      return "nextjs_app_router";
    case "react":
      return "react_vite";
    case "web_spa":
    case "pwa":
    case "pwa_mobile":
      return "vanilla_web";
    case "android":
      return "android_kotlin";
    case "ios":
      return "ios_swift";
    case "flutter":
      return "flutter";
    case "electron":
      return "electron";
    case "tauri":
      return "tauri";
    case "chrome_extension":
      return "chrome_mv3";
    case "desktop_cli":
      return path === "ds_managed" ? "python_cli" : "curl_http";
    case "backend_api":
      return "node_express";
    case "existing_keys":
      return path === "dynamic_fulfillment" ? "nextjs_app_router" : "curl_http";
  }
}

export function recommendIntegrationPath(
  input: RecommendPathInput
): RecommendPathResult {
  const issuer = normalizeIssuer(input.issuer);
  const isMobile =
    MOBILE_PLATFORMS.has(input.platform) || Boolean(input.wantsMobileAppStore);

  const complianceWarnings: string[] = [];
  if (isMobile) {
    complianceWarnings.push(
      "Google Play & Apple App Store Rule: Native mobile store binaries must NEVER include manual license-key inputs or external checkout links. You MUST use Sign in with DimeStall (OIDC + PKCE)."
    );
  }

  let recommendedPath: IntegrationPath;
  const why: string[] = [];

  if (isMobile) {
    recommendedPath = "oidc";
    why.push(
      "Sign in with DimeStall (OIDC + PKCE) is the only Google Play and Apple App Store compliant integration method."
    );
    why.push(
      "No proprietary mobile SDK needed — standard OIDC Discovery (/.well-known/openid-configuration) works with net.openid:appauth (Android), ASWebAuthenticationSession (iOS), and flutter_appauth (Flutter)."
    );
    why.push(
      "Instant 48-hour refund revocation via GET /api/v1/entitlements/check."
    );
  } else if (input.hasExistingLicenseSystem && input.hasBackend) {
    recommendedPath = "dynamic_fulfillment";
    why.push(
      "You already run a licensing backend/SaaS — Dynamic Fulfillment pulls fresh keys on-demand at checkout with infinite stock and zero client-app changes."
    );
    why.push(
      "Only requires one ~20-line HTTPS endpoint verifying X-DimeStall-Signature + automatic 48h purchase.refunded revocation."
    );
    why.push(
      "Includes built-in failure rollback (zero buyer credits charged if your endpoint fails) and dry-run testing."
    );
  } else if (
    input.platform === "existing_keys" ||
    (input.alreadyGeneratesKeys && !input.hasBackend)
  ) {
    recommendedPath = "creator_key_pool";
    why.push(
      "Zero code and zero server required — upload a 1-column CSV or paste up to 5,000 keys directly into your AES-256-GCM encrypted Creator Key Pool."
    );
    why.push(
      "PostgreSQL FOR UPDATE SKIP LOCKED claims one unique key atomically at checkout, and automatically pauses purchases if stock hits 0."
    );
    why.push(
      "Optionally automate batch uploads and refunded-key CSV exports later with @dimestall/server."
    );
  } else if (
    input.platform === "nextjs" ||
    input.platform === "react" ||
    input.platform === "web_spa" ||
    input.platform === "pwa" ||
    input.platform === "pwa_mobile" ||
    input.platform === "chrome_extension"
  ) {
    recommendedPath = "oidc";
    why.push(
      "Sign in with DimeStall (OIDC + PKCE S256) gives users a seamless one-click login with zero manual license keys to copy/paste."
    );
    why.push(
      "@dimestall/auth (0 runtime dependencies) handles PKCE, silent token refresh locking, React hooks, and Chrome MV3 storage out of the box."
    );
    why.push(
      "48-hour refunds revoke access immediately via live entitlement checks."
    );
  } else if (input.platform === "backend_api") {
    recommendedPath = input.hasExistingLicenseSystem
      ? "dynamic_fulfillment"
      : "oidc";
    why.push(
      recommendedPath === "dynamic_fulfillment"
        ? "Dynamic Fulfillment connects your existing backend license generator to DimeStall checkout with HMAC-SHA256 verification."
        : "Pair OIDC access tokens from your client with @dimestall/server offline RS256 JWKS verification and live entitlement checks."
    );
  } else {
    // electron, tauri, desktop_cli without existing license server
    recommendedPath = "ds_managed";
    why.push(
      "DimeStall Managed Keys require zero backend — just one POST /api/v1/licenses/verify call (or verifyLicenseKey() from @dimestall/auth)."
    );
    why.push(
      "DimeStall automatically generates DS-XXXX-XXXX-XXXX-XXXX keys, tracks 1–10 device activations per buyer, and handles 48h refund revocation."
    );
    why.push(
      "Buyers can self-deactivate old devices from their DimeStall Library."
    );
  }

  const suggestedFramework = inferFramework(input.platform, recommendedPath);

  const metaByPath: Record<
    IntegrationPath,
    {
      title: string;
      effort: string;
      packages: string[];
      consoleSteps: string[];
    }
  > = {
    oidc: {
      title: "Sign in with DimeStall (OIDC)",
      effort: "Standard OAuth 2.0 PKCE sign-in",
      packages:
        input.platform === "android"
          ? ["net.openid:appauth:0.11.1 (Gradle)"]
          : input.platform === "flutter"
            ? ["flutter_appauth", "http", "flutter_secure_storage (pubspec.yaml)"]
            : input.platform === "ios"
              ? ["AuthenticationServices (Apple built-in ASWebAuthenticationSession)"]
              : input.platform === "backend_api"
                ? ["@dimestall/server"]
                : input.hasBackend
                  ? ["@dimestall/auth", "@dimestall/server"]
                  : ["@dimestall/auth"],
      consoleSteps: [
        `Open ${issuer}/studio/apps/<your-app-slug>/auth`,
        "Enable OIDC / OAuth 2.0 Sign-In.",
        "Add your exact Allowed Redirect URIs (including local dev URL such as http://localhost:3000/auth/callback).",
        "Copy your Client ID (or use your app URL slug).",
        "Test sign-in with your Creator account (creators automatically receive ownershipSource: 'creator' while testing).",
      ],
    },
    ds_managed: {
      title: "Managed License Keys (ds_managed)",
      effort: "No backend required · single verify call inside your app",
      packages:
        input.platform === "desktop_cli"
          ? ["Optional: @dimestall/auth (JS/TS) or standard HTTP client (Python/Rust/Go)"]
          : ["@dimestall/auth"],
      consoleSteps: [
        `Open ${issuer}/studio/apps/<your-app-slug>/keys`,
        "Select 'DimeStall Managed Keys (ds_managed)'.",
        "Set your device activation limit (1–10 devices, default 3) and optional buyer instructions.",
        "Call POST /api/v1/licenses/verify (or verifyLicenseKey()) with toolSlug, licenseKey, and stable deviceId.",
      ],
    },
    creator_key_pool: {
      title: "Creator Key Pool (creator_key_pool)",
      effort: "No code or server — upload CSV or paste keys",
      packages: [
        "None required (optional: @dimestall/server for CI/CD automated uploads)",
      ],
      consoleSteps: [
        `Open ${issuer}/studio/apps/<your-app-slug>/keys`,
        "Select 'Creator Key Pool (CSV Vault)'.",
        "Configure optional Redemption URL, buyer instructions, and low-stock alert threshold.",
        "Upload a 1-column CSV/TXT file or paste up to 5,000 keys (1 per line, 4–256 chars, no whitespace).",
        "Use 'Export Refunded Keys CSV' or a purchase.refunded webhook to revoke 48h refunded keys.",
      ],
    },
    dynamic_fulfillment: {
      title: "Dynamic Fulfillment Webhooks (creator_fulfillment_webhook)",
      effort: "One HTTPS endpoint (~20 lines), no client-app changes",
      packages:
        input.platform === "backend_api" || input.hasBackend
          ? ["@dimestall/server (Node.js) or built-in HMAC-SHA256 in Python/Go/etc."]
          : ["@dimestall/server"],
      consoleSteps: [
        `Open ${issuer}/studio/apps/<your-app-slug>/keys`,
        "Select 'Dynamic Fulfillment Webhook' and enter your HTTPS endpoint URL.",
        "Save and copy the generated HMAC signing secret (whsec_...) shown once.",
        "Test locally first with the MCP tool 'test_fulfillment_webhook', then click 'Send Dry-Run Test' in Creator Studio.",
      ],
    },
  };

  const chosen = metaByPath[recommendedPath];

  const alternativePaths: Array<{ path: IntegrationPath; whenToPick: string }> = (
    [
      {
        path: "oidc" as const,
        whenToPick:
          "Want zero manual license keys, cross-device login, or Play Store / App Store compliance.",
      },
      {
        path: "ds_managed" as const,
        whenToPick:
          "Desktop/CLI/Extension app wanting instant DS-XXXX keys with zero backend.",
      },
      {
        path: "creator_key_pool" as const,
        whenToPick:
          "Already generate offline keys/serials and want zero code changes.",
      },
      {
        path: "dynamic_fulfillment" as const,
        whenToPick:
          "Already run Keygen, Cryptlex, LicenseSeat, or a custom license server and want infinite stock.",
      },
    ] as const
  )
    .filter((alt) => alt.path !== recommendedPath)
    .filter((alt) => !(isMobile && alt.path !== "oidc"));

  return {
    recommendedPath,
    pathTitle: chosen.title,
    effort: chosen.effort,
    why,
    complianceWarnings,
    packagesToInstall: chosen.packages,
    creatorStudioSteps: chosen.consoleSteps,
    suggestedFramework,
    alternativePaths,
    nextStepHint: `Call generate_integration_plan with path="${recommendedPath}" and framework="${suggestedFramework}" (plus your real app slug as clientId) to get copy-ready code and env setup.`,
  };
}

export interface GeneratePlanInput {
  path: IntegrationPath;
  framework: FrameworkType;
  clientId?: string;
  redirectUri?: string;
  includeBackendVerification?: boolean;
  includeEmailScope?: boolean;
  issuer?: string;
}

export interface GeneratedFileSnippet {
  suggestedPath: string;
  purpose: string;
  language: string;
  code: string;
}

export interface GeneratePlanResult {
  path: IntegrationPath;
  framework: FrameworkType;
  issuer: string;
  clientId: string;
  complianceWarnings: string[];
  installCommands: string[];
  envVariables: Array<{ name: string; example: string; required: boolean; secret: boolean; note: string }>;
  files: GeneratedFileSnippet[];
  creatorStudioChecklist: string[];
  verificationChecklist: string[];
}

export function generateIntegrationPlan(
  input: GeneratePlanInput
): GeneratePlanResult {
  const issuer = normalizeIssuer(input.issuer);
  const clientId = (input.clientId || "your-app-slug").trim().toLowerCase();
  const scopes = input.includeEmailScope
    ? ["openid", "profile", "email", "entitlements"]
    : ["openid", "profile", "entitlements"];
  const scopeString = scopes.join(" ");
  const customScheme = clientId.replace(/[^a-z0-9]/g, "") || "myapp";

  const complianceWarnings: string[] = [];
  if (MOBILE_FRAMEWORKS.has(input.framework) && input.path !== "oidc") {
    complianceWarnings.push(
      `BLOCKING COMPLIANCE WARNING: "${input.framework}" targets mobile app stores (Google Play / Apple App Store), which prohibit manual license-key inputs. Switch to path="oidc" (Sign in with DimeStall) before submitting to mobile stores.`
    );
  }

  const installCommands: string[] = [];
  const envVariables: GeneratePlanResult["envVariables"] = [];
  const files: GeneratedFileSnippet[] = [];
  const creatorStudioChecklist: string[] = [];
  const verificationChecklist: string[] = [];

  if (input.path === "oidc") {
    const defaultRedirect =
      input.framework === "android_kotlin" ||
      input.framework === "ios_swift" ||
      input.framework === "flutter"
        ? `${customScheme}://oauth-callback`
        : input.framework === "electron" || input.framework === "tauri"
          ? "http://127.0.0.1:45800/callback"
          : input.framework === "chrome_mv3"
            ? 'chrome.identity.getRedirectURL("dimestall")'
            : "http://localhost:3000/auth/callback";

    const redirectUri = input.redirectUri || defaultRedirect;

    creatorStudioChecklist.push(
      `Open ${issuer}/studio/apps/${clientId}/auth and enable OIDC / OAuth 2.0 Sign-In.`,
      `Add Allowed Redirect URI: ${redirectUri} (plus your production callback URL).`,
      ...(input.includeEmailScope
        ? [
            "Toggle ON the optional 'email' scope in Creator Studio → Auth & Webhooks (required because includeEmailScope=true).",
          ]
        : [])
    );

    verificationChecklist.push(
      "Sign in using your own Creator account — DimeStall automatically grants ownershipSource: 'creator' so you can verify Pro unlock end-to-end while your app is in draft.",
      "For free ($0) published apps, verify a fresh test buyer auto-claims on OAuth login with ownershipSource: 'free_claim' and unlocks immediately.",
      "For paid apps on Web/Desktop/Extensions/Direct APKs, verify unlicensed login redirects once to validated purchaseUrl, does NOT loop on Back, shows 'Buy through Dimestall', and unlocks on return; for Google Play / Apple App Store builds, confirm purchaseUrl redirects and external Buy CTAs are strictly suppressed.",
      "Verify live entitlement re-check on launch (reflects instant 48-hour refunds).",
      "If your listing advertises a free trial (trialDays > 0), remember trials are creator-managed inside your app — DimeStall entitlement and license APIs report active lifetime ownership only.",
      "Run validate_integration_config on your final redirect URIs and code before deploying."
    );

    switch (input.framework) {
      case "nextjs_app_router": {
        installCommands.push(
          input.includeBackendVerification
            ? "npm install @dimestall/auth @dimestall/server"
            : "npm install @dimestall/auth"
        );
        envVariables.push(
          {
            name: "NEXT_PUBLIC_DS_CLIENT_ID",
            example: clientId,
            required: true,
            secret: false,
            note: "Your DimeStall OAuth Client ID (or app slug).",
          },
          {
            name: "NEXT_PUBLIC_DS_ISSUER",
            example: issuer,
            required: false,
            secret: false,
            note: "Defaults to https://dimestall.com.",
          }
        );
        files.push(
          {
            suggestedPath: "src/lib/ds-auth.ts",
            purpose: "Shared browser OIDC + PKCE client instance",
            language: "ts",
            code: `"use client";

import { createDimeStallAuth } from "@dimestall/auth";

export const dsAuth = createDimeStallAuth({
  clientId: process.env.NEXT_PUBLIC_DS_CLIENT_ID || "${clientId}",
  redirectUri:
    typeof window !== "undefined"
      ? \`\${window.location.origin}/auth/callback\`
      : "${redirectUri}",
  issuer: process.env.NEXT_PUBLIC_DS_ISSUER || "${issuer}",
  scopes: ${JSON.stringify(scopes)},
});`,
          },
          {
            suggestedPath: "src/components/DimeStallGate.tsx",
            purpose: "React provider & Pro license gate UI (with free auto-claim & Buy through Dimestall CTA)",
            language: "tsx",
            code: `"use client";

import {
  BuyOnDimeStallButton,
  DimeStallProvider,
  SignInWithDimeStallButton,
  useDimeStall,
} from "@dimestall/auth/react";
import { dsAuth } from "@/lib/ds-auth";

function LicenseGate({ children }: { children: React.ReactNode }) {
  const { loading, user, isLicensed, error, refreshEntitlement, signOut } =
    useDimeStall();

  if (loading) return <p>Checking DimeStall license...</p>;
  if (!user) return <SignInWithDimeStallButton returnTo="/dashboard" />;

  if (!isLicensed) {
    return (
      <div>
        <p>Signed in as @{user.username}, but no active license was found.</p>
        {/* Free ($0) apps auto-claim on login; for paid Web/Desktop apps, offer checkout + auto-refresh on return */}
        <BuyOnDimeStallButton />
        <button type="button" onClick={refreshEntitlement}>
          Refresh License Status
        </button>
        <button type="button" onClick={signOut}>
          Sign out
        </button>
      </div>
    );
  }

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {children}
    </>
  );
}

export function DimeStallGate({ children }: { children: React.ReactNode }) {
  return (
    <DimeStallProvider client={dsAuth} autoRefreshOnFocus>
      <LicenseGate>{children}</LicenseGate>
    </DimeStallProvider>
  );
}`,
          },
          {
            suggestedPath: "src/app/auth/callback/page.tsx",
            purpose:
              "Dedicated OAuth callback page with React Strict Mode useRef guard & one-shot paid checkout redirect",
            language: "tsx",
            code: `"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useDimeStall } from "@dimestall/auth/react";

export default function AuthCallbackPage() {
  const router = useRouter();
  const { handleCallback, error } = useDimeStall();
  const started = useRef(false);

  useEffect(() => {
    // Guard against React Strict Mode double-effect (prevents INVALID_OAUTH_STATE)
    if (started.current) return;
    started.current = true;

    // Saves session first; if the app is paid & unlicensed, redirects once to Dimestall checkout
    // (free apps auto-claim during OAuth login so session.entitlement.licensed is already true).
    handleCallback(undefined, { redirectToPurchaseIfUnlicensed: true })
      .then((session) => {
        if (session.entitlement.licensed) {
          router.replace(session.returnTo || "/dashboard");
        }
      })
      .catch(() => {
        /* Error is surfaced via useDimeStall().error */
      });
  }, [handleCallback, router]);

  if (error) return <p role="alert">Sign-in failed: {error}</p>;
  return <p>Completing Sign in with DimeStall...</p>;
}`,
          }
        );
        break;
      }

      case "react_vite": {
        installCommands.push("npm install @dimestall/auth");
        envVariables.push({
          name: "VITE_DS_CLIENT_ID",
          example: clientId,
          required: true,
          secret: false,
          note: "Your DimeStall OAuth Client ID (or app slug).",
        });
        files.push(
          {
            suggestedPath: "src/lib/ds-auth.ts",
            purpose: "DimeStall OIDC client configured for Vite/React",
            language: "ts",
            code: `import { createDimeStallAuth } from "@dimestall/auth";

export const dsAuth = createDimeStallAuth({
  clientId: import.meta.env.VITE_DS_CLIENT_ID || "${clientId}",
  redirectUri: \`\${window.location.origin}/auth/callback\`,
  issuer: "${issuer}",
  scopes: ${JSON.stringify(scopes)},
});`,
          },
          {
            suggestedPath: "src/pages/AuthCallback.tsx",
            purpose: "Strict-Mode safe OAuth callback handler",
            language: "tsx",
            code: `import { useEffect, useRef } from "react";
import { useDimeStall } from "@dimestall/auth/react";

export function AuthCallback({ onDone }: { onDone: (path: string) => void }) {
  const { handleCallback, error } = useDimeStall();
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    handleCallback(undefined, { redirectToPurchaseIfUnlicensed: true })
      .then((session) => {
        if (session.entitlement.licensed) {
          window.history.replaceState({}, "", session.returnTo || "/");
          onDone(session.returnTo || "/");
        }
      })
      .catch(() => {});
  }, [handleCallback, onDone]);

  if (error) return <p role="alert">Sign-in failed: {error}</p>;
  return <p>Signing you in...</p>;
}`,
          }
        );
        break;
      }

      case "vanilla_web": {
        installCommands.push("npm install @dimestall/auth");
        files.push({
          suggestedPath: "src/auth.ts",
          purpose: "Zero-dependency browser PKCE sign-in, callback, and entitlement check",
          language: "ts",
          code: `import { createDimeStallAuth, DimeStallAuthError } from "@dimestall/auth";

export const dsAuth = createDimeStallAuth({
  clientId: "${clientId}",
  redirectUri: "${redirectUri}",
  issuer: "${issuer}",
  scopes: ${JSON.stringify(scopes)},
});

export async function startSignIn() {
  await dsAuth.signIn({ returnTo: "/" });
}

export async function completeCallback() {
  try {
    // Saves session first; if paid & unlicensed, opens validated Dimestall checkout once.
    // Free ($0) listings auto-claim during OAuth login (ownershipSource: "free_claim").
    const session = await dsAuth.handleCallback(undefined, {
      redirectToPurchaseIfUnlicensed: true,
    });
    if (session.entitlement.licensed) {
      window.history.replaceState({}, "", session.returnTo || "/");
    }
    return session;
  } catch (err) {
    if (err instanceof DimeStallAuthError) {
      console.error("DimeStall Auth Error:", err.code, err.message);
    }
    throw err;
  }
}

export async function checkLicenseOrPurchaseUrl() {
  const { authenticated, licensed, entitlement } = await dsAuth.getEntitlement({
    forceRefresh: true,
  });
  return {
    authenticated,
    licensed,
    purchaseUrl: authenticated && !licensed ? dsAuth.resolvePurchaseUrl(entitlement) : null,
  };
}`,
        });
        break;
      }

      case "chrome_mv3": {
        installCommands.push("npm install @dimestall/auth");
        files.push(
          {
            suggestedPath: "manifest.json (permissions snippet)",
            purpose: "Required Chrome MV3 permissions",
            language: "json",
            code: `{
  "permissions": ["identity", "storage"]
}`,
          },
          {
            suggestedPath: "src/background/ds-auth.ts",
            purpose: "Chrome MV3 OAuth flow using chrome.identity + chrome.storage.local",
            language: "ts",
            code: `import {
  createDimeStallAuth,
  createChromeStorageAdapter,
} from "@dimestall/auth";

const redirectUri = chrome.identity.getRedirectURL("dimestall");

export const dsAuth = createDimeStallAuth({
  clientId: "${clientId}",
  redirectUri,
  issuer: "${issuer}",
  scopes: ${JSON.stringify(scopes)},
  storage: createChromeStorageAdapter(chrome.storage.local),
});

export async function signInExtension(): Promise<boolean> {
  const { authorizeUrl } = await dsAuth.signIn({ redirect: false });
  const callbackUrl = await chrome.identity.launchWebAuthFlow({
    url: authorizeUrl,
    interactive: true,
  });
  if (!callbackUrl) throw new Error("Sign-in window closed.");

  const session = await dsAuth.handleCallback(callbackUrl, {
    redirectToPurchaseIfUnlicensed: true,
    navigateToPurchase: (url) => {
      void chrome.tabs.create({ url });
    },
  });
  return session.entitlement.licensed;
}`,
          }
        );
        break;
      }

      case "electron":
      case "tauri": {
        installCommands.push("npm install @dimestall/auth");
        const openerImport =
          input.framework === "electron"
            ? `import { shell } from "electron";`
            : `import { openUrl } from "@tauri-apps/plugin-opener";`;
        const openCall =
          input.framework === "electron"
            ? `shell.openExternal(url)`
            : `openUrl(url)`;
        files.push({
          suggestedPath: "src/ds-auth.ts",
          purpose: `System-browser OIDC PKCE flow for ${input.framework} (never use an embedded WebView)`,
          language: "ts",
          code: `${openerImport}
import { createDimeStallAuth, type TokenStorage } from "@dimestall/auth";

// Replace with OS keychain/Credential Manager storage in production
const secureStorage: TokenStorage = {
  getItem: (key) => mySecureStore.get(key),
  setItem: (key, value) => mySecureStore.set(key, value),
  removeItem: (key) => mySecureStore.delete(key),
};

// Tip: Register "http://127.0.0.1/callback" (portless RFC 8252 loopback)
// or "${customScheme}://oauth-callback" in Creator Studio -> Auth & Webhooks.
export const dsAuth = createDimeStallAuth({
  clientId: "${clientId}",
  redirectUri: "${redirectUri}",
  issuer: "${issuer}",
  scopes: ${JSON.stringify(scopes)},
  storage: secureStorage,
});

export async function signInDesktop() {
  await dsAuth.signIn({
    navigate: (url) => ${openCall},
  });
}

export async function finishDesktopSignIn(receivedCallbackUrl: string) {
  // Saves session first; if paid & unlicensed, opens validated Dimestall checkout once in system browser.
  const session = await dsAuth.handleCallback(receivedCallbackUrl, {
    redirectToPurchaseIfUnlicensed: true,
    navigateToPurchase: (url) => ${openCall},
  });
  return session.entitlement.licensed;
}`,
        });
        break;
      }

      case "android_kotlin": {
        installCommands.push(
          'Add to app/build.gradle.kts: implementation("net.openid:appauth:0.11.1")'
        );
        files.push({
          suggestedPath: "app/src/main/java/com/example/auth/DimeStallAuth.kt",
          purpose: "Google Play compliant Android OIDC + PKCE using net.openid:appauth",
          language: "kotlin",
          code: `// build.gradle.kts:
// defaultConfig { manifestPlaceholders["appAuthRedirectScheme"] = "${customScheme}" }

import android.net.Uri
import net.openid.appauth.*

val issuerUri = Uri.parse("${issuer}")
val redirectUri = Uri.parse("${redirectUri}")

fun startDimeStallSignIn(authService: AuthorizationService, launch: (android.content.Intent) -> Unit) {
    AuthorizationServiceConfiguration.fetchFromIssuer(issuerUri) { config, _ ->
        if (config == null) return@fetchFromIssuer
        val request = AuthorizationRequest.Builder(
            config,
            "${clientId}",
            ResponseTypeValues.CODE,
            redirectUri
        )
            .setScopes(${scopes.map((s) => `"${s}"`).join(", ")})
            .build() // AppAuth handles PKCE S256 automatically

        launch(authService.getAuthorizationRequestIntent(request))
    }
}

// After exchanging code for accessToken & refreshToken (store in EncryptedSharedPreferences):
// GET ${issuer}/api/v1/entitlements/check
// Authorization: Bearer <accessToken>
// Active (purchased, free auto-claimed, or creator):
//   -> { "active": true, "toolSlug": "${clientId}", "ownershipSource": "purchase" | "free_claim" | "creator", "pricingType": "paid" | "free", "priceCents": 0, "currency": "USD", "purchaseUrl": null }
// Unlicensed paid:
//   -> { "active": false, ..., "pricingType": "paid", "priceCents": 999, "currency": "USD", "purchaseUrl": "${issuer}/checkout/${clientId}" }
//
// GOOGLE PLAY COMPLIANCE RULE:
// - Play Store flavor (BuildConfig.IS_PLAY_DISTRIBUTION == true): IGNORE purchaseUrl completely
//   (zero checkout redirect and zero "Buy through Dimestall" button; free auto-claim still works!).
// - Direct APK flavor (!BuildConfig.IS_PLAY_DISTRIBUTION): You may open validated HTTPS purchaseUrl
//   once after fresh sign-in, auto-refresh on ON_RESUME, and show "Buy through Dimestall" if they return without buying.`,
        });
        break;
      }

      case "flutter": {
        installCommands.push(
          "flutter pub add flutter_appauth http flutter_secure_storage"
        );
        files.push({
          suggestedPath: "lib/services/dimestall_auth.dart",
          purpose: "Play Store & App Store compliant Flutter OIDC + live entitlement check",
          language: "dart",
          code: `import 'dart:convert';
import 'package:flutter_appauth/flutter_appauth.dart';
import 'package:http/http.dart' as http;

const _appAuth = FlutterAppAuth();

Future<bool> signInAndVerifyLicense() async {
  final result = await _appAuth.authorizeAndExchangeCode(
    AuthorizationTokenRequest(
      '${clientId}',
      '${redirectUri}',
      discoveryUrl: '${issuer}/.well-known/openid-configuration',
      scopes: ${JSON.stringify(scopes)},
    ),
  );

  if (result?.accessToken == null) return false;
  // Save result!.refreshToken in flutter_secure_storage for silent refresh on next launch.

  final res = await http.get(
    Uri.parse('${issuer}/api/v1/entitlements/check'),
    headers: {'Authorization': 'Bearer \${result!.accessToken}'},
  );
  if (res.statusCode != 200) return false;

  final body = jsonDecode(res.body) as Map<String, dynamic>;
  // Free ($0) apps auto-claim during OAuth login (active == true, ownershipSource == "free_claim").
  // STORE RULE: In Google Play & Apple App Store builds, ignore body['purchaseUrl'] (never redirect to external web checkout or render Buy links).
  return body['active'] == true;
}`,
        });
        break;
      }

      case "ios_swift": {
        installCommands.push(
          "Uses built-in Apple AuthenticationServices (ASWebAuthenticationSession) + CryptoKit — no external packages required."
        );
        files.push({
          suggestedPath: "Services/DimeStallAuth.swift",
          purpose: "App Store compliant iOS/macOS OIDC PKCE flow",
          language: "swift",
          code: `import AuthenticationServices
import CryptoKit
import Foundation

// 1. Generate 32-byte random PKCE verifier + SHA-256 base64url codeChallenge + state.
// 2. Present ASWebAuthenticationSession with:
let authURL = URL(string:
  "${issuer}/oauth/authorize" +
  "?client_id=${clientId}" +
  "&redirect_uri=${encodeURIComponent(redirectUri)}" +
  "&response_type=code" +
  "&code_challenge=\\(codeChallenge)" +
  "&code_challenge_method=S256" +
  "&scope=${encodeURIComponent(scopeString)}" +
  "&state=\\(state)"
)!

// 3. Parse ?code= from callbackURL -> POST ${issuer}/api/v1/oauth/token
// 4. Persist refresh_token in Keychain -> check GET ${issuer}/api/v1/entitlements/check
//    Free ($0) apps auto-claim on login (active: true, ownershipSource: "free_claim").
//    App Store rule: ignore purchaseUrl in iOS App Store builds (no external checkout links or redirects).`,
        });
        break;
      }

      case "node_express":
      case "node_fastify":
      case "python_fastapi":
      case "python_cli":
      case "curl_http": {
        // Backend / HTTP token verification for OIDC
        if (input.framework === "node_express" || input.framework === "node_fastify") {
          installCommands.push("npm install @dimestall/server");
          envVariables.push(
            {
              name: "DS_CLIENT_ID",
              example: clientId,
              required: true,
              secret: false,
              note: "Your DimeStall OAuth Client ID / slug.",
            },
            {
              name: "DS_WEBHOOK_SECRET",
              example: "whsec_...",
              required: false,
              secret: true,
              note: "Signing secret from Creator Studio → Auth & Webhooks.",
            }
          );
          files.push({
            suggestedPath: "src/ds-server.ts",
            purpose: "Offline RS256 JWKS verification, live entitlements, and signed refund webhooks",
            language: "ts",
            code: `import { createDimeStallServer } from "@dimestall/server";

export const dsServer = createDimeStallServer({
  clientId: process.env.DS_CLIENT_ID || "${clientId}",
  webhookSecret: process.env.DS_WEBHOOK_SECRET,
  issuer: "${issuer}",
});

export async function requireLicensedUser(authHeader: string | undefined) {
  if (!authHeader) throw new Error("Missing Authorization header");
  // Fast offline cryptographic verification (auto-caches JWKS & handles key rotation)
  const claims = await dsServer.verifyToken(authHeader, {
    expectedTokenUse: "access",
  });
  // Optional: call dsServer.checkEntitlement(authHeader) for real-time 48h refund status
  if (!claims.ds_entitlement?.licensed) {
    throw new Error("Active DimeStall license required");
  }
  return claims;
}`,
          });
        } else {
          files.push({
            suggestedPath: "entitlement-check.sh",
            purpose: "Language-agnostic OIDC discovery & live entitlement check",
            language: "bash",
            code: `# 1. OIDC Discovery & Public JWKS
curl "${issuer}/.well-known/openid-configuration"
curl "${issuer}/.well-known/jwks.json"

# 2. Live Entitlement Check (reflects instant 48-hour refunds)
curl "${issuer}/api/v1/entitlements/check" \\
  -H "Authorization: Bearer <USER_ACCESS_TOKEN>"`,
          });
        }
        break;
      }
    }

    if (
      input.includeBackendVerification &&
      input.framework !== "node_express" &&
      input.framework !== "node_fastify"
    ) {
      if (!installCommands.some((c) => c.includes("@dimestall/server"))) {
        installCommands.push("npm install @dimestall/server");
      }
      envVariables.push({
        name: "DS_WEBHOOK_SECRET",
        example: "whsec_...",
        required: false,
        secret: true,
        note: "OAuth webhook secret from Creator Studio → Auth & Webhooks.",
      });
      files.push({
        suggestedPath: "src/lib/ds-server.ts",
        purpose: "Server-side RS256 JWKS verification + live entitlement & refund webhook checks",
        language: "ts",
        code: `import { createDimeStallServer } from "@dimestall/server";

export const dsServer = createDimeStallServer({
  clientId: "${clientId}",
  webhookSecret: process.env.DS_WEBHOOK_SECRET,
  issuer: "${issuer}",
});

// Verify Bearer token offline via cached JWKS:
// const claims = await dsServer.verifyToken(authHeader, { expectedTokenUse: "access" });
// Live 48h-refund-safe check:
// const ent = await dsServer.checkEntitlement(authHeader);`,
      });
    }
  } else if (input.path === "ds_managed") {
    creatorStudioChecklist.push(
      `Open ${issuer}/studio/apps/${clientId}/keys.`,
      "Select 'DimeStall Managed Keys (ds_managed)' and configure device limit (1–10 devices, default 3)."
    );
    verificationChecklist.push(
      "Grant yourself a complimentary test key in Creator Studio → Keys & Licensing and verify it with verify_license_key_test.",
      "Cache verification locally and re-check on app launch (API limit is 60 req/min per IP).",
      "If your listing advertises a free trial (trialDays > 0), remember trials are creator-managed inside your app — DimeStall license verification reports active lifetime keys only."
    );

    if (input.framework === "python_cli" || input.framework === "python_fastapi") {
      installCommands.push("pip install requests");
      files.push({
        suggestedPath: "license_check.py",
        purpose: "Verify DS-XXXX license key and activate stable device slot",
        language: "python",
        code: `import requests

def verify_dimestall_license(license_key: str, device_id: str) -> dict:
    res = requests.post(
        "${issuer}/api/v1/licenses/verify",
        json={
            "toolSlug": "${clientId}",
            "licenseKey": license_key.strip(),
            "deviceId": device_id.strip(),
        },
        timeout=10,
    )
    data = res.json()
    # valid=True  -> {"valid": True, "reason": "VALID", "activatedDevices": 1, "maxDevices": 3}
    # valid=False -> reason in {"INVALID_KEY", "TOOL_MISMATCH", "REVOKED", "MAX_ACTIVATIONS_REACHED"}
    return data`,
      });
    } else if (input.framework === "curl_http") {
      files.push({
        suggestedPath: "verify-license.sh",
        purpose: "Direct HTTPS verification via cURL",
        language: "bash",
        code: `curl -X POST "${issuer}/api/v1/licenses/verify" \\
  -H "Content-Type: application/json" \\
  -d '{
    "toolSlug": "${clientId}",
    "licenseKey": "DS-XXXX-XXXX-XXXX-XXXX",
    "deviceId": "stable-device-uuid"
  }'`,
      });
    } else {
      installCommands.push("npm install @dimestall/auth");
      files.push({
        suggestedPath: "src/lib/license.ts",
        purpose: "Verify DS-Managed license key (1–10 devices) with @dimestall/auth",
        language: "ts",
        code: `import { verifyLicenseKey } from "@dimestall/auth";

export async function activateLicense(licenseKey: string, deviceId: string) {
  const result = await verifyLicenseKey({
    toolSlug: "${clientId}",
    licenseKey,
    deviceId, // Persist a stable UUID per installation
    apiBaseUrl: "${issuer}",
  });

  if (result.valid) {
    return {
      ok: true as const,
      activatedDevices: result.activatedDevices,
      maxDevices: result.maxDevices,
    };
  }

  return {
    ok: false as const,
    reason: result.reason, // INVALID_KEY | TOOL_MISMATCH | REVOKED | MAX_ACTIVATIONS_REACHED
  };
}`,
      });
    }
  } else if (input.path === "creator_key_pool") {
    creatorStudioChecklist.push(
      `Open ${issuer}/studio/apps/${clientId}/keys and choose 'Creator Key Pool (CSV Vault)'.`,
      "Optionally configure Redemption URL, buyer activation instructions, and low-stock alert threshold.",
      "Upload a 1-column CSV/TXT or paste up to 5,000 keys (4–256 chars, no whitespace).",
      "For optional CI/CD automation, generate a Studio API Key (ds_sk_...) in Creator Studio → Studio & API Keys."
    );
    verificationChecklist.push(
      "Confirm availableCount > 0 in Creator Studio (or run check_key_pool_status with DIMESTALL_CREATOR_API_KEY).",
      "Plan a routine or webhook to revoke any keys returned by Export Refunded Keys CSV within 48h."
    );

    if (input.framework === "python_cli" || input.framework === "python_fastapi") {
      installCommands.push("pip install requests (optional — only for CI/CD automation)");
      envVariables.push({
        name: "DS_CREATOR_API_KEY",
        example: "ds_sk_...",
        required: false,
        secret: true,
        note: "Only needed for automated CI/CD key pool uploads/exports.",
      });
      files.push({
        suggestedPath: "scripts/sync_key_pool.py",
        purpose: "Optional CI/CD script to top up Creator Key Pool & export refunded keys",
        language: "python",
        code: `import os
import requests

HEADERS = {"Authorization": f"Bearer {os.environ['DS_CREATOR_API_KEY']}"}

res = requests.post(
    "${issuer}/api/creator/tools/${clientId}/keys/pool/upload",
    headers=HEADERS,
    json={
        "batchLabel": "release-v1",
        "keysText": "\\n".join(["MYAPP-KEY-0001", "MYAPP-KEY-0002"]),
    },
    timeout=15,
)
res.raise_for_status()
print(res.json())`,
      });
    } else if (input.framework === "curl_http") {
      envVariables.push({
        name: "DS_CREATOR_API_KEY",
        example: "ds_sk_...",
        required: false,
        secret: true,
        note: "Only needed for automated CI/CD key pool uploads/exports.",
      });
      files.push({
        suggestedPath: "scripts/key-pool.sh",
        purpose: "Upload keys, check stock, and export 48h refunded keys via cURL",
        language: "bash",
        code: `# Upload keys (up to 5,000 per call)
curl -X POST "${issuer}/api/creator/tools/${clientId}/keys/pool/upload" \\
  -H "Authorization: Bearer $DS_CREATOR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"batchLabel":"release-v1","keysText":"MYAPP-0001\\nMYAPP-0002"}'

# Check stock summary
curl "${issuer}/api/creator/tools/${clientId}/keys/pool?status=available" \\
  -H "Authorization: Bearer $DS_CREATOR_API_KEY"

# Export 48h refunded keys CSV
curl "${issuer}/api/creator/tools/${clientId}/keys/pool/refunded.csv" \\
  -H "Authorization: Bearer $DS_CREATOR_API_KEY" -o refunded-keys.csv`,
      });
    } else {
      installCommands.push(
        "npm install @dimestall/server (optional — only for CI/CD automation; CSV upload requires zero code)"
      );
      envVariables.push({
        name: "DS_CREATOR_API_KEY",
        example: "ds_sk_...",
        required: false,
        secret: true,
        note: "Scoped Studio API Key (keys:read + keys:write) for CI/CD uploads.",
      });
      files.push({
        suggestedPath: "scripts/upload-keys.ts",
        purpose: "Optional CI/CD script using @dimestall/server",
        language: "ts",
        code: `import { createDimeStallServer } from "@dimestall/server";

const ds = createDimeStallServer({
  clientId: "${clientId}",
  creatorApiKey: process.env.DS_CREATOR_API_KEY,
  issuer: "${issuer}",
});

const upload = await ds.uploadKeyPool({
  batchLabel: "release-v1",
  keys: ["MYAPP-PRO-0001", "MYAPP-PRO-0002"],
});
console.log("Imported:", upload.importedCount, "Available:", upload.summary.availableCount);

// Pull 48-hour refunded keys CSV to revoke in your own system:
const refundedCsv = await ds.exportRefundedKeysCsv();
console.log(refundedCsv);`,
      });
    }
  } else {
    // Dynamic Fulfillment Webhooks (dynamic_fulfillment)
    creatorStudioChecklist.push(
      `Open ${issuer}/studio/apps/${clientId}/keys and select 'Dynamic Fulfillment Webhook'.`,
      "Enter your production HTTPS endpoint URL and save.",
      "Copy the generated HMAC signing secret (whsec_...) shown once and store it in DS_FULFILLMENT_SECRET.",
      "Click 'Send Dry-Run Test' in Creator Studio to validate signature, latency (<8s), and JSON response."
    );
    verificationChecklist.push(
      "Run the MCP tool test_fulfillment_webhook against your local http://localhost:... endpoint BEFORE deploying (verifies real HMAC signatures, 8s timeout, and response schema).",
      "Ensure license minting is idempotent on event.idempotencyKey so retries never mint duplicate keys.",
      "Ensure purchase.refunded revokes event.data.licenseKey."
    );

    envVariables.push({
      name: "DS_FULFILLMENT_SECRET",
      example: "whsec_...",
      required: true,
      secret: true,
      note: "HMAC signing secret generated in Creator Studio → Keys & Licensing.",
    });

    if (input.framework === "python_fastapi") {
      installCommands.push("pip install fastapi uvicorn");
      files.push({
        suggestedPath: "dimestall_fulfillment.py",
        purpose: "FastAPI Dynamic Fulfillment + 48h refund revocation endpoint",
        language: "python",
        code: `import hashlib
import hmac
import json
import os
import time
from fastapi import FastAPI, HTTPException, Request

app = FastAPI()
SECRET = os.environ["DS_FULFILLMENT_SECRET"].encode("utf-8")


def verify_ds_signature(raw_body: bytes, sig_header: str) -> bool:
    parts = dict(kv.strip().split("=", 1) for kv in sig_header.split(",") if "=" in kv)
    ts, v1 = parts.get("t"), parts.get("v1")
    if not ts or not v1 or abs(int(time.time()) - int(ts)) > 300:
        return False
    expected = hmac.new(SECRET, f"{ts}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(v1, expected)


@app.post("/dimestall/fulfill")
async def fulfill(request: Request):
    raw_body = await request.body()
    sig = request.headers.get("x-dimestall-signature", "")
    if not verify_ds_signature(raw_body, sig):
        raise HTTPException(status_code=401, detail="Invalid signature")

    body = json.loads(raw_body)
    if body.get("event") == "purchase.provision_key":
        if body.get("dryRun"):
            return {
                "licenseKey": "DRYRUN-OK-0001",
                "instructions": "Dry-run verified.",
            }
        # TODO: Idempotently create or look up key using body["idempotencyKey"]
        key = f"MYAPP-{body['idempotencyKey'][:12].upper()}"
        return {
            "licenseKey": key,
            "redemptionUrl": f"https://myapp.com/activate?key={key}",
            "instructions": "Open Settings -> License and paste this key.",
        }

    if body.get("type") == "purchase.refunded":
        revoked_key = (body.get("data") or {}).get("licenseKey")
        if revoked_key:
            # TODO: Revoke revoked_key in your license database
            pass

    return {"ok": True}`,
      });
    } else if (input.framework === "node_express") {
      installCommands.push("npm install @dimestall/server");
      files.push({
        suggestedPath: "src/routes/dimestall-fulfill.ts",
        purpose:
          "Express Dynamic Fulfillment route using express.raw() BEFORE JSON parsing",
        language: "ts",
        code: `import express from "express";
import {
  createDimeStallServer,
  DimeStallServerError,
  type FulfillmentKeyResponse,
} from "@dimestall/server";

const ds = createDimeStallServer({
  clientId: "${clientId}",
  webhookSecret: process.env.DS_FULFILLMENT_SECRET,
  issuer: "${issuer}",
});

export const dimeStallRouter = express.Router();

// CRITICAL: Mount express.raw({ type: "application/json" }) BEFORE express.json()!
dimeStallRouter.post(
  "/webhooks/dimestall/fulfill",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body.toString("utf8")
      : String(req.body || "");
    const sig = req.header("x-dimestall-signature");

    let event;
    try {
      event = ds.verifyWebhook(rawBody, sig);
    } catch (err) {
      const code =
        err instanceof DimeStallServerError ? err.code : "INVALID_SIGNATURE";
      return res.status(401).json({ error: code });
    }

    if (event.type === "purchase.provision_key") {
      if (event.dryRun) {
        const dryRunRes: FulfillmentKeyResponse = {
          licenseKey: "MYAPP-DRYRUN-0001-OK",
          instructions: "Dry-run verified.",
        };
        return res.json(dryRunRes);
      }

      // TODO: Make key generation idempotent on event.idempotencyKey
      const key = \`MYAPP-\${event.idempotencyKey.slice(0, 12).toUpperCase()}\`;
      const response: FulfillmentKeyResponse = {
        licenseKey: key,
        redemptionUrl: \`https://myapp.com/activate?key=\${encodeURIComponent(key)}\`,
        instructions: "Open Settings -> License and paste this key.",
      };
      return res.json(response);
    }

    if (
      event.type === "purchase.refunded" &&
      typeof event.data.licenseKey === "string"
    ) {
      // TODO: Revoke event.data.licenseKey in your database
    }

    return res.json({ ok: true });
  }
);`,
      });
    } else {
      installCommands.push("npm install @dimestall/server");
      files.push({
        suggestedPath: "src/app/api/dimestall/fulfill/route.ts",
        purpose:
          "Next.js App Router / Web-Standard Request Dynamic Fulfillment + Refund Handler",
        language: "ts",
        code: `import {
  createDimeStallServer,
  DimeStallServerError,
  type FulfillmentKeyResponse,
} from "@dimestall/server";

const ds = createDimeStallServer({
  clientId: "${clientId}",
  webhookSecret: process.env.DS_FULFILLMENT_SECRET,
  issuer: "${issuer}",
});

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get("x-dimestall-signature") ?? undefined;

  let event;
  try {
    event = ds.verifyWebhook(rawBody, sig);
  } catch (err) {
    const code =
      err instanceof DimeStallServerError ? err.code : "INVALID_SIGNATURE";
    return Response.json({ error: code }, { status: 401 });
  }

  // 1. Live Checkout Key Issuance (must respond within 8 seconds)
  if (event.type === "purchase.provision_key") {
    if (event.dryRun) {
      const dryRunRes: FulfillmentKeyResponse = {
        licenseKey: "MYAPP-DRYRUN-0001-OK",
        redemptionUrl: "https://myapp.com/activate",
        instructions: "Dry-run verified successfully.",
      };
      return Response.json(dryRunRes);
    }

    // TODO: Idempotently mint or look up key using event.idempotencyKey
    const key = \`MYAPP-\${event.idempotencyKey.slice(0, 12).toUpperCase()}\`;
    const response: FulfillmentKeyResponse = {
      licenseKey: key,
      redemptionUrl: \`https://myapp.com/activate?key=\${encodeURIComponent(key)}\`,
      instructions: "Open Settings -> License and paste this key.",
    };
    return Response.json(response);
  }

  // 2. Automatic 48-Hour Refund Revocation
  if (
    event.type === "purchase.refunded" &&
    typeof event.data.licenseKey === "string"
  ) {
    // TODO: Revoke event.data.licenseKey in your database
  }

  return Response.json({ ok: true });
}`,
      });
    }
  }

  return {
    path: input.path,
    framework: input.framework,
    issuer,
    clientId,
    complianceWarnings,
    installCommands,
    envVariables,
    files,
    creatorStudioChecklist,
    verificationChecklist,
  };
}
