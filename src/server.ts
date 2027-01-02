import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  fetchCreatorWhoami,
  pollDeviceAuth,
  startDeviceAuth,
} from "./auth-store.js";
import {
  getApiReferenceDoc,
  getResourceDocument,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  normalizeIssuer,
  type ApiReferenceTopic,
} from "./knowledge.js";
import {
  createListingDraft,
  listMyListings,
  prepareListingDraft,
  updateListingDraft,
  uploadListingMedia,
  VALID_LISTING_CATEGORIES,
  VALID_LISTING_PLATFORMS,
} from "./listings.js";
import {
  checkKeyPoolStatus,
  testFulfillmentWebhook,
  verifyLicenseKeyTest,
  verifyOidcDiscovery,
} from "./live-checks.js";
import {
  generateIntegrationPlan,
  recommendIntegrationPath,
} from "./templates.js";
import { validateIntegrationConfig } from "./validators.js";

export interface DimeStallMcpServerOptions {
  /** Default DimeStall issuer origin (defaults to DIMESTALL_ISSUER or https://dimestall.com). Authenticated calls are strictly pinned to this origin. */
  issuer?: string;
  /** Optional Studio API key override for testing (otherwise read strictly from process.env.DIMESTALL_CREATOR_API_KEY or ~/.config/dimestall/credentials.json). */
  creatorApiKey?: string;
  /** Optional custom credentials file path (primarily for isolated tests). */
  credentialsFilePath?: string;
  /** Allow test_fulfillment_webhook to target non-localhost URLs (defaults to false for SSRF safety). */
  allowRemoteWebhookTest?: boolean;
  /** Custom fetch implementation for unit tests or proxies. */
  fetch?: typeof fetch;
}

const PLATFORM_ENUM = z.enum([
  "web_spa",
  "pwa",
  "pwa_mobile",
  "nextjs",
  "react",
  "android",
  "ios",
  "flutter",
  "electron",
  "tauri",
  "chrome_extension",
  "desktop_cli",
  "backend_api",
  "existing_keys",
]);

const PATH_ENUM = z.enum([
  "oidc",
  "ds_managed",
  "creator_key_pool",
  "dynamic_fulfillment",
]);

const FRAMEWORK_ENUM = z.enum([
  "nextjs_app_router",
  "react_vite",
  "vanilla_web",
  "node_express",
  "node_fastify",
  "python_fastapi",
  "chrome_mv3",
  "electron",
  "tauri",
  "android_kotlin",
  "ios_swift",
  "flutter",
  "python_cli",
  "curl_http",
]);

const API_TOPIC_ENUM = z.enum([
  "oidc_endpoints",
  "entitlements",
  "license_verify",
  "key_pool_api",
  "fulfillment_webhook",
  "lifecycle_webhooks",
  "error_codes",
  "sdk_auth",
  "sdk_server",
  "store_compliance",
]);

const WEBHOOK_EVENT_ENUM = z.enum([
  "purchase.provision_key",
  "purchase.refunded",
  "purchase.completed",
  "webhook.test",
]);

function jsonContent(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export function createDimeStallMcpServer(
  options: DimeStallMcpServerOptions = {}
): McpServer {
  const defaultIssuer = normalizeIssuer(options.issuer);
  const fetchImpl = options.fetch;

  const server = new McpServer(
    {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
      },
      instructions:
        "DimeStall Setup & Listing Assistant (safe local MCP). Inspect the developer's project first, enforce store compliance (Android/iOS mobile store apps MUST use Sign in with DimeStall via OIDC), and ask only the few missing questions (price, optional free trial, URLs). For listings: either generate a zero-auth Magic Prefill Link via `prepare_listing_draft`, or—if the user opts in via 24h Draft-Only `connect_dimestall_account`—create a private Draft via `create_listing_draft`, optionally upload local repo images via `upload_listing_media`, wire up integration using the returned OAuth clientId, and hand the user their Creator Studio edit URL to preview and click Submit for Review. Never hardcode secrets.",
    }
  );

  // ---------------------------------------------------------------------------
  // TOOLS (8 focused tools: 4 offline read-only, 1 localhost test, 3 opt-in live)
  // ---------------------------------------------------------------------------

  server.registerTool(
    "recommend_integration_path",
    {
      title: "Recommend DimeStall Integration Path",
      description:
        "Offline read-only advisor. Given a project's platform and licensing setup, recommends the best store-compliant DimeStall integration method (Sign in with DimeStall OIDC, Managed License Keys, Creator Key Pool, or Dynamic Fulfillment Webhooks).",
      inputSchema: {
        platform: PLATFORM_ENUM.describe(
          "Target app platform (e.g. web_spa, pwa, pwa_mobile, nextjs, react, android, ios, flutter, electron, tauri, chrome_extension, desktop_cli, backend_api, existing_keys)."
        ),
        hasExistingLicenseSystem: z
          .boolean()
          .optional()
          .describe(
            "True if the developer already runs Keygen, Cryptlex, LicenseSeat, or a custom license backend."
          ),
        hasBackend: z
          .boolean()
          .optional()
          .describe("True if the project includes its own backend API server."),
        wantsMobileAppStore: z
          .boolean()
          .optional()
          .describe(
            "True if the app will be distributed on Google Play Store or Apple App Store."
          ),
        alreadyGeneratesKeys: z
          .boolean()
          .optional()
          .describe(
            "True if the developer already generates offline keys, serials, or vouchers (e.g. Ed25519 keys)."
          ),
        issuer: z
          .string()
          .optional()
          .describe("Optional DimeStall origin (defaults to https://dimestall.com)."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const recommendation = recommendIntegrationPath({
        ...args,
        issuer: args.issuer ?? defaultIssuer,
      });
      return jsonContent(recommendation);
    }
  );

  server.registerTool(
    "generate_integration_plan",
    {
      title: "Generate Tailored DimeStall Setup Plan & Code",
      description:
        "Offline read-only code generator. Produces copy-ready files, install commands, .env variables, Creator Studio steps, and verification checklists for a chosen integration path and framework (never modifies files on disk).",
      inputSchema: {
        path: PATH_ENUM.describe(
          "Integration path: oidc | ds_managed | creator_key_pool | dynamic_fulfillment."
        ),
        framework: FRAMEWORK_ENUM.describe(
          "Target framework/runtime (e.g. nextjs_app_router, react_vite, node_express, python_fastapi, chrome_mv3, electron, tauri, android_kotlin, ios_swift, flutter, python_cli, curl_http)."
        ),
        clientId: z
          .string()
          .optional()
          .describe("Your DimeStall app slug or OAuth Client ID (defaults to 'your-app-slug')."),
        redirectUri: z
          .string()
          .optional()
          .describe("Registered OAuth callback URL (for OIDC sign-in)."),
        includeBackendVerification: z
          .boolean()
          .optional()
          .describe(
            "When true with OIDC sign-in, also includes @dimestall/server JWKS & webhook verification boilerplate."
          ),
        includeEmailScope: z
          .boolean()
          .optional()
          .describe("Include optional 'email' scope (requires enabling email scope in Creator Studio)."),
        issuer: z
          .string()
          .optional()
          .describe("Optional DimeStall origin (defaults to https://dimestall.com)."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const plan = generateIntegrationPlan({
        ...args,
        issuer: args.issuer ?? defaultIssuer,
      });
      return jsonContent(plan);
    }
  );

  server.registerTool(
    "validate_integration_config",
    {
      title: "Audit DimeStall Config & Code",
      description:
        "Offline read-only static auditor. Checks mobile store compliance, OAuth redirect URI rules, webhook HTTPS rules, scope consistency, hardcoded secrets, React Strict Mode callback guards, Express raw-body handling, and exact API paths.",
      inputSchema: {
        path: PATH_ENUM.describe("Chosen DimeStall integration path."),
        platform: PLATFORM_ENUM.optional().describe("Target platform for compliance checks."),
        clientId: z.string().optional().describe("Configured clientId / toolSlug."),
        redirectUris: z
          .array(z.string())
          .optional()
          .describe("Configured OAuth redirect URIs to validate."),
        webhookUrl: z
          .string()
          .optional()
          .describe("Configured webhook or dynamic fulfillment URL."),
        scopes: z
          .array(z.string())
          .optional()
          .describe("Requested OIDC scopes."),
        codeSnippet: z
          .string()
          .optional()
          .describe(
            "Optional snippet of the developer's integration code to scan for common bugs (Strict Mode, raw body, wrong paths, hardcoded secrets)."
          ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const report = validateIntegrationConfig(args);
      return jsonContent(report);
    }
  );

  server.registerTool(
    "get_api_reference",
    {
      title: "Get Authoritative DimeStall API Reference",
      description:
        "Offline read-only reference lookup. Returns exact DimeStall endpoints, JSON schemas, HMAC signature formulas, SDK methods, error codes, or store compliance rules so the assistant never guesses.",
      inputSchema: {
        topic: API_TOPIC_ENUM.describe("Reference topic to retrieve."),
        issuer: z
          .string()
          .optional()
          .describe("Optional DimeStall origin (defaults to https://dimestall.com)."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ topic, issuer }) => {
      const text = getApiReferenceDoc(
        topic as ApiReferenceTopic,
        issuer ?? defaultIssuer
      );
      return {
        content: [{ type: "text" as const, text }],
      };
    }
  );

  server.registerTool(
    "verify_oidc_discovery",
    {
      title: "Verify Live OIDC Discovery & JWKS",
      description:
        "Opt-in live read-only HTTP GET check. Fetches /.well-known/openid-configuration and /.well-known/jwks.json from DimeStall (or your local dev instance) to verify connectivity and active RS256 signing keys.",
      inputSchema: {
        issuer: z
          .string()
          .optional()
          .describe("DimeStall origin to check (defaults to https://dimestall.com)."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ issuer }) => {
      const result = await verifyOidcDiscovery({
        issuer: issuer ?? defaultIssuer,
        fetchImpl,
      });
      return jsonContent(result);
    }
  );

  server.registerTool(
    "test_fulfillment_webhook",
    {
      title: "Test Local Fulfillment / Refund Webhook",
      description:
        "Opt-in local webhook dry-run tester. Sends a genuine HMAC-SHA256 signed DimeStall event (purchase.provision_key, purchase.refunded, purchase.completed, or webhook.test) to your local dev server (localhost / 127.0.0.1 only by default) and validates HTTP 200, <8s latency, and JSON schema.",
      inputSchema: {
        url: z
          .string()
          .describe(
            "Local webhook URL to test (must be localhost / 127.0.0.1 / [::1] unless DIMESTALL_ALLOW_REMOTE_WEBHOOK_TEST=true)."
          ),
        webhookSecret: z
          .string()
          .optional()
          .describe(
            "Local test signing secret matching your dev server's DS_FULFILLMENT_SECRET (defaults to a synthetic test secret if omitted)."
          ),
        eventType: WEBHOOK_EVENT_ENUM.optional().describe(
          "Event to simulate (default: purchase.provision_key)."
        ),
        toolSlug: z
          .string()
          .optional()
          .describe("App slug included in the test payload."),
        dryRun: z
          .boolean()
          .optional()
          .describe("For purchase.provision_key, sets dryRun flag (default: true)."),
        licenseKeyForRefund: z
          .string()
          .optional()
          .describe("For purchase.refunded, optional licenseKey to include in event.data."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const result = await testFulfillmentWebhook({
        ...args,
        allowRemote: options.allowRemoteWebhookTest,
        fetchImpl,
      });
      return jsonContent(result);
    }
  );

  server.registerTool(
    "verify_license_key_test",
    {
      title: "Test Managed License Key Verification",
      description:
        "Opt-in live API test. Calls POST /api/v1/licenses/verify with a test license key, toolSlug, and deviceId to verify your Managed License Keys (ds_managed) integration end-to-end.",
      inputSchema: {
        toolSlug: z.string().describe("Your DimeStall app URL slug."),
        licenseKey: z
          .string()
          .describe("DS-XXXX-XXXX-XXXX-XXXX license key to verify."),
        deviceId: z
          .string()
          .describe("Test device identifier (e.g. dev-machine-test-1)."),
        issuer: z
          .string()
          .optional()
          .describe("Optional DimeStall origin (defaults to https://dimestall.com)."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      const result = await verifyLicenseKeyTest({
        ...args,
        issuer: args.issuer ?? defaultIssuer,
        fetchImpl,
      });
      return jsonContent(result);
    }
  );

  server.registerTool(
    "check_key_pool_status",
    {
      title: "Check Creator Key Pool Stock (Read-Only)",
      description:
        "Opt-in live read-only check. Inspects available, assigned, and refunded key counts for your Creator Key Pool using DIMESTALL_CREATOR_API_KEY from your local MCP environment. Strictly origin-pinned to the configured DimeStall issuer (never sends credentials to untrusted hosts).",
      inputSchema: {
        toolSlug: z.string().describe("Your DimeStall app URL slug."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ toolSlug }) => {
      const result = await checkKeyPoolStatus({
        toolSlug,
        issuer: defaultIssuer,
        creatorApiKey: options.creatorApiKey,
        credentialsFilePath: options.credentialsFilePath,
        fetchImpl,
      });
      return jsonContent(result);
    }
  );

  // ---------------------------------------------------------------------------
  // LISTING FAST-TRACK TOOLS (1 offline zero-auth + 6 opt-in origin-pinned)
  // ---------------------------------------------------------------------------

  const LISTING_PLATFORM_Z = z.enum(VALID_LISTING_PLATFORMS);
  const LISTING_CATEGORY_Z = z.enum(VALID_LISTING_CATEGORIES);
  const LISTING_DELIVERY_Z = z.enum(["companion_oauth", "external_license"]);
  const LISTING_KEY_MODE_Z = z.enum([
    "ds_managed",
    "creator_key_pool",
    "creator_fulfillment_webhook",
  ]);

  const listingFieldsShape = {
    title: z.string().min(2).max(80).describe("App display name."),
    slug: z
      .string()
      .optional()
      .describe("Optional URL slug (auto-derived from title if omitted)."),
    tagline: z
      .string()
      .min(5)
      .max(160)
      .describe("Short 1-sentence value pitch."),
    descriptionMd: z
      .string()
      .min(10)
      .max(4000)
      .describe("Clear markdown description of what the app does."),
    category: LISTING_CATEGORY_Z.optional().describe("Dimestall catalog category."),
    tags: z.array(z.string()).max(8).optional().describe("Up to 6 short tags."),
    priceUsd: z
      .number()
      .min(5.99)
      .max(50)
      .optional()
      .describe(
        "One-time USD price ($5.99–$50.00). ALWAYS confirm with the creator before calling; defaults to $9.99 if omitted."
      ),
    priceCents: z
      .number()
      .int()
      .min(599)
      .max(5000)
      .optional()
      .describe(
        "Optional exact price in cents (599–5000). ALWAYS confirm with the creator before calling."
      ),
    compareAtPriceUsd: z
      .number()
      .optional()
      .describe("Optional regular/before-discount USD anchor."),
    deliveryType: LISTING_DELIVERY_Z.optional().describe(
      "companion_oauth (Sign in with Dimestall — required for Android/iOS) or external_license."
    ),
    keyProvisioningMode: LISTING_KEY_MODE_Z.optional().describe(
      "For external_license: ds_managed | creator_key_pool | creator_fulfillment_webhook."
    ),
    licenseType: z
      .enum(["personal", "commercial"])
      .optional()
      .describe("License scope (personal or commercial)."),
    platforms: z
      .array(LISTING_PLATFORM_Z)
      .min(1)
      .max(8)
      .describe("Supported platforms (web, pwa_mobile, chrome, android, ios, macos, windows, linux)."),
    trialDays: z
      .number()
      .int()
      .min(0)
      .max(90)
      .optional()
      .describe(
        "Optional creator-managed free trial duration in days (0 = no trial, 1–90 days). Always confirm with the creator; DimeStall displays this on the storefront while your app enforces the trial window."
      ),
    trialSummary: z
      .string()
      .max(240)
      .optional()
      .describe("Short note explaining what the free trial includes."),
    features: z
      .array(z.string())
      .max(6)
      .optional()
      .describe("Up to 6 concise feature bullets."),
    fullIncludes: z
      .array(z.string())
      .max(6)
      .optional()
      .describe("What buyers unlock permanently."),
    privacySummary: z
      .string()
      .max(240)
      .optional()
      .describe("Short privacy guarantee (e.g. local-first, no third-party ad tracking)."),
    changelog: z.string().max(1200).optional().describe("Initial release notes."),
    externalUrl: z
      .string()
      .optional()
      .describe("Primary HTTPS web app or download URL."),
    launchUrl: z
      .string()
      .optional()
      .describe("Optional HTTPS app launch URL for OAuth apps."),
    chromeWebStore: z
      .string()
      .optional()
      .describe("Optional Chrome Web Store HTTPS URL."),
    playStore: z
      .string()
      .optional()
      .describe("Optional Google Play Store HTTPS URL."),
    appStore: z
      .string()
      .optional()
      .describe("Optional Apple App Store HTTPS URL."),
    allowedRedirectUris: z
      .array(z.string())
      .max(10)
      .optional()
      .describe("Allowed OAuth callback URLs (HTTPS, localhost, or native URI scheme)."),
    keyRedemptionUrl: z
      .string()
      .optional()
      .describe("Optional HTTPS license redemption URL for external_license apps."),
    keyRedemptionInstructions: z
      .string()
      .max(1000)
      .optional()
      .describe("Optional activation instructions shown to buyers."),
  };

  server.registerTool(
    "prepare_listing_draft",
    {
      title: "Prepare Listing Draft & Zero-Auth Prefill Link",
      description:
        "Offline read-only tool (zero auth required). Validates and normalizes listing fields from the developer's repository against Dimestall pricing, category, and mobile store compliance rules, and emits a 1-click Magic Prefill Link (/studio/new?prefill=...) so the seller can open their browser with the form already filled. IMPORTANT: Before calling this tool, always confirm the creator's exact one-time price ($5.99–$50.00) and optional free trial duration (0 = no trial, or 1–90 days) rather than guessing or relying on defaults.",
      inputSchema: {
        ...listingFieldsShape,
        issuer: z
          .string()
          .optional()
          .describe(
            "Optional DimeStall origin for the Magic Prefill Link (defaults to DIMESTALL_ISSUER or https://dimestall.com)."
          ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ issuer, ...draftArgs }) => {
      const result = prepareListingDraft(draftArgs, issuer ?? defaultIssuer);
      return jsonContent(result);
    }
  );

  server.registerTool(
    "connect_dimestall_account",
    {
      title: "Connect DimeStall Creator Studio (24h Draft-Only)",
      description:
        "Opt-in 1-click browser authorization (Device-Code flow, origin-pinned to your configured DimeStall issuer). Returns a clickable verification URL and 8-character code (DIME-XXXX). Approving in the browser mints a 24-hour auto-expiring, draft-only token (listings:read + listings:write) that cannot publish live or touch payouts/account settings.",
      inputSchema: {
        clientName: z
          .string()
          .min(2)
          .max(80)
          .optional()
          .describe("Friendly label for your IDE/agent (e.g. 'Cursor', 'Claude Code', 'Antigravity')."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ clientName }) => {
      const result = await startDeviceAuth({
        issuer: defaultIssuer,
        clientName: clientName || "@dimestall/mcp",
        fetchImpl,
      });
      return jsonContent(result);
    }
  );

  server.registerTool(
    "check_dimestall_connection",
    {
      title: "Check or Complete DimeStall Connection",
      description:
        "Origin-pinned status & pairing tool. Pass `deviceCode` right after the user approves /studio/connect in their browser to store the 24h draft-only token safely on disk (0o600, never echoed into chat), OR omit `deviceCode` to check your current connected Creator Studio account and token expiry.",
      inputSchema: {
        deviceCode: z
          .string()
          .min(32)
          .max(128)
          .optional()
          .describe("Device code returned by connect_dimestall_account."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ deviceCode }) => {
      if (deviceCode) {
        const result = await pollDeviceAuth({
          issuer: defaultIssuer,
          deviceCode,
          credentialsFilePath: options.credentialsFilePath,
          fetchImpl,
        });
        return jsonContent(result);
      }
      const status = await fetchCreatorWhoami({
        defaultIssuer,
        creatorApiKey: options.creatorApiKey,
        credentialsFilePath: options.credentialsFilePath,
        fetchImpl,
      });
      return jsonContent(status);
    }
  );

  server.registerTool(
    "list_my_listings",
    {
      title: "List My DimeStall Listings (Read-Only)",
      description:
        "Opt-in origin-pinned read of your Creator Studio apps, statuses, OAuth clientIds, media completeness, and Studio edit links. Requires listings:read scope.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      const result = await listMyListings({
        defaultIssuer,
        creatorApiKey: options.creatorApiKey,
        credentialsFilePath: options.credentialsFilePath,
        fetchImpl,
      });
      return jsonContent(result);
    }
  );

  server.registerTool(
    "create_listing_draft",
    {
      title: "Create Private DimeStall Listing Draft",
      description:
        "Opt-in origin-pinned draft creation (strictly Draft-Only — NEVER publishes live or submits for review). Creates a private Draft in Creator Studio, immediately returns your immutable OAuth clientId for SDK integration, and returns the Studio edit URL so the seller can visually preview and click Submit for Review. IMPORTANT: Always confirm the creator's exact one-time price ($5.99–$50.00), optional free trial duration (0–90 days), and live URL before calling — never guess or assume defaults. Requires listings:write scope.",
      inputSchema: listingFieldsShape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      const result = await createListingDraft({
        defaultIssuer,
        draft: args,
        creatorApiKey: options.creatorApiKey,
        credentialsFilePath: options.credentialsFilePath,
        fetchImpl,
      });
      return jsonContent(result);
    }
  );

  server.registerTool(
    "update_listing_draft",
    {
      title: "Update Private DimeStall Listing Draft",
      description:
        "Opt-in origin-pinned draft update (only edits draft or rejected listings — live published apps are strictly protected). Updates copy, pricing, trial, platforms, or URLs on an existing draft. Requires listings:write scope.",
      inputSchema: {
        toolSlug: z.string().min(2).max(64).describe("Slug of your existing draft app."),
        title: listingFieldsShape.title.optional(),
        tagline: listingFieldsShape.tagline.optional(),
        descriptionMd: listingFieldsShape.descriptionMd.optional(),
        category: listingFieldsShape.category,
        tags: listingFieldsShape.tags,
        priceUsd: listingFieldsShape.priceUsd,
        priceCents: listingFieldsShape.priceCents,
        compareAtPriceUsd: z
          .number()
          .nullable()
          .optional()
          .describe("Optional regular/before-discount USD anchor (pass null to clear)."),
        compareAtPriceCents: z
          .number()
          .int()
          .nullable()
          .optional()
          .describe("Optional compare-at price in cents (pass null to clear)."),
        deliveryType: listingFieldsShape.deliveryType,
        licenseType: listingFieldsShape.licenseType,
        keyProvisioningMode: listingFieldsShape.keyProvisioningMode,
        platforms: listingFieldsShape.platforms.optional(),
        trialDays: listingFieldsShape.trialDays,
        trialSummary: listingFieldsShape.trialSummary,
        features: listingFieldsShape.features,
        fullIncludes: listingFieldsShape.fullIncludes,
        privacySummary: listingFieldsShape.privacySummary,
        changelog: listingFieldsShape.changelog,
        externalUrl: listingFieldsShape.externalUrl,
        launchUrl: listingFieldsShape.launchUrl,
        allowedRedirectUris: listingFieldsShape.allowedRedirectUris,
        chromeWebStore: listingFieldsShape.chromeWebStore,
        playStore: listingFieldsShape.playStore,
        appStore: listingFieldsShape.appStore,
        keyRedemptionUrl: listingFieldsShape.keyRedemptionUrl,
        keyRedemptionInstructions: listingFieldsShape.keyRedemptionInstructions,
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ toolSlug, ...patch }) => {
      const result = await updateListingDraft({
        defaultIssuer,
        toolSlug,
        patch,
        creatorApiKey: options.creatorApiKey,
        credentialsFilePath: options.credentialsFilePath,
        fetchImpl,
      });
      return jsonContent(result);
    }
  );

  server.registerTool(
    "upload_listing_media",
    {
      title: "Upload Local Images to DimeStall Draft",
      description:
        "Opt-in origin-pinned local media upload for a draft/rejected listing. Validates PNG/JPEG/WebP magic bytes, non-sensitive file paths, and exact Dimestall dimensions locally BEFORE transmitting (logo: 1:1 >=256px <=2MB; cover & screenshots: 16:9 >=960x540 <=5MB). Requires listings:write scope.",
      inputSchema: {
        toolSlug: z.string().min(2).max(64).describe("Slug of your existing draft app."),
        logoPath: z
          .string()
          .optional()
          .describe("Local path to a 1:1 PNG/JPG/WebP app logo (>=256x256)."),
        coverPath: z
          .string()
          .optional()
          .describe("Local path to a 16:9 PNG/JPG/WebP cover image (>=960x540)."),
        screenshotPaths: z
          .array(z.string())
          .max(4)
          .optional()
          .describe("Up to 4 local paths to 16:9 PNG/JPG/WebP screenshots (>=960x540)."),
        screenshotTitles: z
          .array(z.string().max(80))
          .max(4)
          .optional()
          .describe(
            "Optional custom titles matching screenshotPaths order (up to 4, max 80 chars each)."
          ),
        screenshotCaptions: z
          .array(z.string().max(200))
          .max(4)
          .optional()
          .describe(
            "Optional custom captions matching screenshotPaths order (up to 4, max 200 chars each)."
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      const result = await uploadListingMedia({
        defaultIssuer,
        toolSlug: args.toolSlug,
        logoPath: args.logoPath,
        coverPath: args.coverPath,
        screenshotPaths: args.screenshotPaths,
        screenshotTitles: args.screenshotTitles,
        screenshotCaptions: args.screenshotCaptions,
        creatorApiKey: options.creatorApiKey,
        credentialsFilePath: options.credentialsFilePath,
        fetchImpl,
      });
      return jsonContent(result);
    }
  );

  // ---------------------------------------------------------------------------
  // RESOURCES (4 structured documentation resources)
  // ---------------------------------------------------------------------------

  const resources: Array<{
    name: string;
    uri: string;
    title: string;
    description: string;
  }> = [
    {
      name: "docs-overview",
      uri: "dimestall://docs/overview",
      title: "DimeStall Integration Overview & Compliance",
      description:
        "Integration methods comparison, mobile store compliance rules, and @dimestall/mcp safety model.",
    },
    {
      name: "docs-oidc-and-sdks",
      uri: "dimestall://docs/oidc-and-sdks",
      title: "OIDC + PKCE Endpoints & Official SDK Reference",
      description:
        "Complete OIDC endpoints, live entitlement checks, @dimestall/auth, @dimestall/server, and error codes.",
    },
    {
      name: "docs-licenses-and-key-pool",
      uri: "dimestall://docs/licenses-and-key-pool",
      title: "Managed License Keys & Creator Key Pool Reference",
      description:
        "Managed License Keys (ds_managed) verification API and Creator Key Pool (creator_key_pool) CSV vault & CI/CD API.",
    },
    {
      name: "docs-webhooks-and-fulfillment",
      uri: "dimestall://docs/webhooks-and-fulfillment",
      title: "Dynamic Fulfillment & Lifecycle Webhooks",
      description:
        "Dynamic Fulfillment Webhooks purchase.provision_key contract, HMAC-SHA256 verification formula, and 48h purchase.refunded revocation.",
    },
  ];

  for (const res of resources) {
    server.registerResource(
      res.name,
      res.uri,
      {
        title: res.title,
        description: res.description,
        mimeType: "text/markdown",
      },
      async () => ({
        contents: [
          {
            uri: res.uri,
            mimeType: "text/markdown",
            text: getResourceDocument(res.uri, defaultIssuer),
          },
        ],
      })
    );
  }

  // ---------------------------------------------------------------------------
  // PROMPTS (3 guided setup & audit workflows)
  // ---------------------------------------------------------------------------

  server.registerPrompt(
    "setup-dimestall",
    {
      title: "Guided DimeStall Setup",
      description:
        "Inspects the current project, recommends the right store-compliant integration path, generates tailored code, and audits the setup before asking the developer to approve edits.",
      argsSchema: {
        clientId: z
          .string()
          .optional()
          .describe("Optional DimeStall app slug / OAuth Client ID."),
        preferredPath: PATH_ENUM.optional().describe(
          "Optional preferred integration path if already decided."
        ),
      },
    },
    async ({ clientId, preferredPath }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              "Help me integrate DimeStall into this project safely and cleanly.",
              clientId ? `My DimeStall app slug / clientId is: ${clientId}` : "",
              preferredPath ? `My preferred integration path is: ${preferredPath}` : "",
              "",
              "Please follow this workflow:",
              "1. Inspect my repository structure (package.json / pubspec.yaml / build.gradle / pyproject.toml) to detect the exact platform and framework.",
              "2. Call `recommend_integration_path` to confirm the lowest-effort, store-compliant path (especially enforcing Google Play / Apple App Store OIDC rules if mobile).",
              "3. Briefly explain the recommended path and confirm with me before editing any files.",
              "4. Call `generate_integration_plan` with my framework and clientId.",
              "5. Show me the exact files, env variables, and install commands — apply changes only with my approval, never hardcode secrets.",
              "6. Call `validate_integration_config` on the resulting setup and share the Creator Studio checklist.",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        },
      ],
    })
  );

  server.registerPrompt(
    "audit-dimestall-integration",
    {
      title: "Audit Existing DimeStall Integration",
      description:
        "Reviews the current codebase's DimeStall integration for security, store compliance, React Strict Mode callback bugs, raw-body HMAC verification, and 48-hour refund handling.",
      argsSchema: {
        clientId: z
          .string()
          .optional()
          .describe("Optional DimeStall app slug / OAuth Client ID."),
      },
    },
    async ({ clientId }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              "Audit my project's existing DimeStall integration for bugs, security risks, and store compliance.",
              clientId ? `App slug / clientId: ${clientId}` : "",
              "",
              "Steps:",
              "1. Locate all files referencing DimeStall, `@dimestall/auth`, `@dimestall/server`, OIDC callbacks, license key checks, or `x-dimestall-signature` webhooks.",
              "2. Call `validate_integration_config` with the detected platform, path, redirect URIs / webhook URL, and relevant code snippets.",
              "3. Cross-check against `get_api_reference` for any subtle contract mismatches (48h refund revocation, `dryRun: true`, `idempotencyKey`, React Strict Mode `useRef`, raw body capture).",
              "4. Report findings prioritized by severity with concrete fixes.",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        },
      ],
    })
  );

  server.registerPrompt(
    "test-dimestall-webhook",
    {
      title: "Test Local Dynamic Fulfillment / Refund Webhook",
      description:
        "Sends signed dry-run DimeStall events to your local server and verifies HTTP status, <8s latency, HMAC verification, and JSON schema.",
      argsSchema: {
        localUrl: z
          .string()
          .describe("Local webhook endpoint URL (e.g. http://localhost:3000/api/dimestall/fulfill)."),
        toolSlug: z.string().optional().describe("Your DimeStall app slug."),
      },
    },
    async ({ localUrl, toolSlug }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Test my local DimeStall webhook endpoint at ${localUrl}.`,
              toolSlug ? `App slug: ${toolSlug}` : "",
              "",
              "Steps:",
              "1. Call `test_fulfillment_webhook` with `eventType: 'purchase.provision_key'` and `dryRun: true` (ask me for my local test secret if my dev server uses a specific `DS_FULFILLMENT_SECRET`).",
              "2. Also test `eventType: 'purchase.refunded'` to confirm my 48-hour refund revocation handler returns HTTP 200.",
              "3. Summarize every check (HMAC verification, latency < 8s, licenseKey schema) and suggest fixes if any check fails.",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        },
      ],
    })
  );

  server.registerPrompt(
    "publish-dimestall-app",
    {
      title: "Draft & Publish App on DimeStall from This Repo",
      description:
        "Inspects your project repository, asks only the 2–3 missing decisions (price, trial, URL), creates a private Draft (or zero-auth Magic Prefill Link), optionally uploads local images, and wires up Dimestall SDK integration using the returned OAuth clientId.",
      argsSchema: {
        priceUsd: z
          .string()
          .optional()
          .describe("Optional target one-time USD price ($5.99–$50.00)."),
        appUrl: z
          .string()
          .optional()
          .describe("Optional live website or store URL."),
      },
    },
    async ({ priceUsd, appUrl }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              "Help me create my DimeStall app listing directly from this project with minimal effort.",
              priceUsd ? `Target one-time price: $${priceUsd}` : "",
              appUrl ? `App/Store URL: ${appUrl}` : "",
              "",
              "Please follow this workflow:",
              "1. Inspect my repository (README.md, package.json, manifest.json, pubspec.yaml, icons, screenshots) to infer app title, tagline, description, category, platforms, privacy model, and features.",
              "2. Ask me ONLY the few missing questions in one short message: (a) one-time price ($5.99–$50), (b) optional free trial days (0/3/7/14/30), (c) live website or store URL if not found in the repo, and (d) whether I prefer a zero-auth Magic Prefill Link (`prepare_listing_draft`) or creating the private Draft directly (`connect_dimestall_account` -> `create_listing_draft`).",
              "3. If creating a Draft directly: call `check_dimestall_connection` first; if not connected, call `connect_dimestall_account`, show me the verification URL + DIME-XXXX code (24h draft-only token), wait for my confirmation, then call `check_dimestall_connection` with `deviceCode` and create the draft via `create_listing_draft`.",
              "4. If valid local PNG/JPG/WebP logo/cover/screenshots exist in the repo, offer to upload them via `upload_listing_media`.",
              "5. If DimeStall auth/licensing isn't integrated in this codebase yet, immediately call `generate_integration_plan` using the real `oauthClient.clientId` returned by `create_listing_draft`.",
              "6. Finish by giving me my Creator Studio edit URL (`/studio/apps/<slug>/edit`) so I can visually preview the storefront card, optionally click Generate Cover, and click Submit for Review myself.",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        },
      ],
    })
  );

  return server;
}
