import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getApiReferenceDoc,
  getResourceDocument,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  normalizeIssuer,
  type ApiReferenceTopic,
} from "./knowledge.js";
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

export interface ToolsGarageMcpServerOptions {
  /** Default Tools Garage issuer origin (defaults to TOOLS_GARAGE_ISSUER or https://toolsgarage.com). */
  issuer?: string;
  /** Optional Seller API key override for testing (otherwise read strictly from process.env.TOOLS_GARAGE_SELLER_API_KEY). */
  sellerApiKey?: string;
  /** Allow test_fulfillment_webhook to target non-localhost URLs (defaults to false for SSRF safety). */
  allowRemoteWebhookTest?: boolean;
  /** Custom fetch implementation for unit tests or proxies. */
  fetch?: typeof fetch;
}

const PLATFORM_ENUM = z.enum([
  "web_spa",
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
  "tg_managed",
  "seller_key_pool",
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

export function createToolsGarageMcpServer(
  options: ToolsGarageMcpServerOptions = {}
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
        "Tools Garage Setup Assistant (read-only local MCP). Always inspect the developer's project first, recommend a compliant integration method (Android/iOS mobile store apps MUST use Sign in with Tools Garage via OIDC), generate copy-ready code, and let the user review every file edit in their IDE. Never hardcode secrets.",
    }
  );

  // ---------------------------------------------------------------------------
  // TOOLS (8 focused tools: 4 offline read-only, 1 localhost test, 3 opt-in live)
  // ---------------------------------------------------------------------------

  server.registerTool(
    "recommend_integration_path",
    {
      title: "Recommend Tools Garage Integration Path",
      description:
        "Offline read-only advisor. Given a project's platform and licensing setup, recommends the best store-compliant Tools Garage integration method (Sign in with Tools Garage OIDC, Managed License Keys, Seller Key Pool, or Dynamic Fulfillment Webhooks).",
      inputSchema: {
        platform: PLATFORM_ENUM.describe(
          "Target app platform (e.g. nextjs, react, android, ios, flutter, electron, tauri, chrome_extension, desktop_cli, backend_api, existing_keys)."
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
          .describe("Optional Tools Garage origin (defaults to https://toolsgarage.com)."),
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
      title: "Generate Tailored Tools Garage Setup Plan & Code",
      description:
        "Offline read-only code generator. Produces copy-ready files, install commands, .env variables, Seller Console steps, and verification checklists for a chosen integration path and framework (never modifies files on disk).",
      inputSchema: {
        path: PATH_ENUM.describe(
          "Integration path: oidc | tg_managed | seller_key_pool | dynamic_fulfillment."
        ),
        framework: FRAMEWORK_ENUM.describe(
          "Target framework/runtime (e.g. nextjs_app_router, react_vite, node_express, python_fastapi, chrome_mv3, electron, tauri, android_kotlin, ios_swift, flutter, python_cli, curl_http)."
        ),
        clientId: z
          .string()
          .optional()
          .describe("Your Tools Garage app slug or OAuth Client ID (defaults to 'your-app-slug')."),
        redirectUri: z
          .string()
          .optional()
          .describe("Registered OAuth callback URL (for OIDC sign-in)."),
        includeBackendVerification: z
          .boolean()
          .optional()
          .describe(
            "When true with OIDC sign-in, also includes @tools-garage/server JWKS & webhook verification boilerplate."
          ),
        includeEmailScope: z
          .boolean()
          .optional()
          .describe("Include optional 'email' scope (requires enabling email scope in Seller Console)."),
        issuer: z
          .string()
          .optional()
          .describe("Optional Tools Garage origin (defaults to https://toolsgarage.com)."),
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
      title: "Audit Tools Garage Config & Code",
      description:
        "Offline read-only static auditor. Checks mobile store compliance, OAuth redirect URI rules, webhook HTTPS rules, scope consistency, hardcoded secrets, React Strict Mode callback guards, Express raw-body handling, and exact API paths.",
      inputSchema: {
        path: PATH_ENUM.describe("Chosen Tools Garage integration path."),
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
      title: "Get Authoritative Tools Garage API Reference",
      description:
        "Offline read-only reference lookup. Returns exact Tools Garage endpoints, JSON schemas, HMAC signature formulas, SDK methods, error codes, or store compliance rules so the assistant never guesses.",
      inputSchema: {
        topic: API_TOPIC_ENUM.describe("Reference topic to retrieve."),
        issuer: z
          .string()
          .optional()
          .describe("Optional Tools Garage origin (defaults to https://toolsgarage.com)."),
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
        "Opt-in live read-only HTTP GET check. Fetches /.well-known/openid-configuration and /.well-known/jwks.json from Tools Garage (or your local dev instance) to verify connectivity and active RS256 signing keys.",
      inputSchema: {
        issuer: z
          .string()
          .optional()
          .describe("Tools Garage origin to check (defaults to https://toolsgarage.com)."),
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
        "Opt-in local webhook dry-run tester. Sends a genuine HMAC-SHA256 signed Tools Garage event (purchase.provision_key, purchase.refunded, purchase.completed, or webhook.test) to your local dev server (localhost / 127.0.0.1 only by default) and validates HTTP 200, <8s latency, and JSON schema.",
      inputSchema: {
        url: z
          .string()
          .describe(
            "Local webhook URL to test (must be localhost / 127.0.0.1 / [::1] unless TOOLS_GARAGE_ALLOW_REMOTE_WEBHOOK_TEST=true)."
          ),
        webhookSecret: z
          .string()
          .optional()
          .describe(
            "Local test signing secret matching your dev server's TG_FULFILLMENT_SECRET (defaults to a synthetic test secret if omitted)."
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
        "Opt-in live API test. Calls POST /api/v1/licenses/verify with a test license key, toolSlug, and deviceId to verify your Managed License Keys (tg_managed) integration end-to-end.",
      inputSchema: {
        toolSlug: z.string().describe("Your Tools Garage app URL slug."),
        licenseKey: z
          .string()
          .describe("TG-XXXX-XXXX-XXXX-XXXX license key to verify."),
        deviceId: z
          .string()
          .describe("Test device identifier (e.g. dev-machine-test-1)."),
        issuer: z
          .string()
          .optional()
          .describe("Optional Tools Garage origin (defaults to https://toolsgarage.com)."),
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
      title: "Check Seller Key Pool Stock (Read-Only)",
      description:
        "Opt-in live read-only check. Inspects available, assigned, and refunded key counts for your Seller Key Pool using TOOLS_GARAGE_SELLER_API_KEY from your local MCP environment (never accepts raw API keys in prompts).",
      inputSchema: {
        toolSlug: z.string().describe("Your Tools Garage app URL slug."),
        issuer: z
          .string()
          .optional()
          .describe("Optional Tools Garage origin (defaults to https://toolsgarage.com)."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ toolSlug, issuer }) => {
      const result = await checkKeyPoolStatus({
        toolSlug,
        issuer: issuer ?? defaultIssuer,
        sellerApiKey: options.sellerApiKey,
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
      uri: "toolsgarage://docs/overview",
      title: "Tools Garage Integration Overview & Compliance",
      description:
        "Integration methods comparison, mobile store compliance rules, and @tools-garage/mcp safety model.",
    },
    {
      name: "docs-oidc-and-sdks",
      uri: "toolsgarage://docs/oidc-and-sdks",
      title: "OIDC + PKCE Endpoints & Official SDK Reference",
      description:
        "Complete OIDC endpoints, live entitlement checks, @tools-garage/auth, @tools-garage/server, and error codes.",
    },
    {
      name: "docs-licenses-and-key-pool",
      uri: "toolsgarage://docs/licenses-and-key-pool",
      title: "Managed License Keys & Seller Key Pool Reference",
      description:
        "Managed License Keys (tg_managed) verification API and Seller Key Pool (seller_key_pool) CSV vault & CI/CD API.",
    },
    {
      name: "docs-webhooks-and-fulfillment",
      uri: "toolsgarage://docs/webhooks-and-fulfillment",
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
    "setup-tools-garage",
    {
      title: "Guided Tools Garage Setup",
      description:
        "Inspects the current project, recommends the right store-compliant integration path, generates tailored code, and audits the setup before asking the developer to approve edits.",
      argsSchema: {
        clientId: z
          .string()
          .optional()
          .describe("Optional Tools Garage app slug / OAuth Client ID."),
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
              "Help me integrate Tools Garage into this project safely and cleanly.",
              clientId ? `My Tools Garage app slug / clientId is: ${clientId}` : "",
              preferredPath ? `My preferred integration path is: ${preferredPath}` : "",
              "",
              "Please follow this workflow:",
              "1. Inspect my repository structure (package.json / pubspec.yaml / build.gradle / pyproject.toml) to detect the exact platform and framework.",
              "2. Call `recommend_integration_path` to confirm the lowest-effort, store-compliant path (especially enforcing Google Play / Apple App Store OIDC rules if mobile).",
              "3. Briefly explain the recommended path and confirm with me before editing any files.",
              "4. Call `generate_integration_plan` with my framework and clientId.",
              "5. Show me the exact files, env variables, and install commands — apply changes only with my approval, never hardcode secrets.",
              "6. Call `validate_integration_config` on the resulting setup and share the Seller Console checklist.",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        },
      ],
    })
  );

  server.registerPrompt(
    "audit-tools-garage-integration",
    {
      title: "Audit Existing Tools Garage Integration",
      description:
        "Reviews the current codebase's Tools Garage integration for security, store compliance, React Strict Mode callback bugs, raw-body HMAC verification, and 48-hour refund handling.",
      argsSchema: {
        clientId: z
          .string()
          .optional()
          .describe("Optional Tools Garage app slug / OAuth Client ID."),
      },
    },
    async ({ clientId }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              "Audit my project's existing Tools Garage integration for bugs, security risks, and store compliance.",
              clientId ? `App slug / clientId: ${clientId}` : "",
              "",
              "Steps:",
              "1. Locate all files referencing Tools Garage, `@tools-garage/auth`, `@tools-garage/server`, OIDC callbacks, license key checks, or `x-toolsgarage-signature` webhooks.",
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
    "test-tools-garage-webhook",
    {
      title: "Test Local Dynamic Fulfillment / Refund Webhook",
      description:
        "Sends signed dry-run Tools Garage events to your local server and verifies HTTP status, <8s latency, HMAC verification, and JSON schema.",
      argsSchema: {
        localUrl: z
          .string()
          .describe("Local webhook endpoint URL (e.g. http://localhost:3000/api/toolsgarage/fulfill)."),
        toolSlug: z.string().optional().describe("Your Tools Garage app slug."),
      },
    },
    async ({ localUrl, toolSlug }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Test my local Tools Garage webhook endpoint at ${localUrl}.`,
              toolSlug ? `App slug: ${toolSlug}` : "",
              "",
              "Steps:",
              "1. Call `test_fulfillment_webhook` with `eventType: 'purchase.provision_key'` and `dryRun: true` (ask me for my local test secret if my dev server uses a specific `TG_FULFILLMENT_SECRET`).",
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

  return server;
}
