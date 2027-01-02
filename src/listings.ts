import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolvePinnedCreatorAuth } from "./auth-store.js";
import { normalizeIssuer } from "./knowledge.js";

export const VALID_LISTING_CATEGORIES = [
  "Productivity & Mind Maps",
  "Personal Finance",
  "Focus & Wellbeing",
  "Developer",
  "Design & Media",
  "AI / BYOK",
  "Extensions & Plugins",
] as const;

export const VALID_LISTING_PLATFORMS = [
  "web",
  "pwa_mobile",
  "chrome",
  "android",
  "ios",
  "macos",
  "windows",
  "linux",
] as const;

export type ListingPlatform = (typeof VALID_LISTING_PLATFORMS)[number];
export type ListingDeliveryType = "companion_oauth" | "external_license";
export type ListingKeyProvisioningMode =
  | "ds_managed"
  | "creator_key_pool"
  | "creator_fulfillment_webhook";
export type ListingMediaKind = "logo" | "cover" | "screenshot";

export interface ListingDraftInput {
  title: string;
  slug?: string;
  tagline: string;
  descriptionMd: string;
  category?: string;
  tags?: string[];
  priceUsd?: number;
  priceCents?: number;
  compareAtPriceUsd?: number | null;
  compareAtPriceCents?: number | null;
  deliveryType?: ListingDeliveryType;
  keyProvisioningMode?: ListingKeyProvisioningMode;
  licenseType?: "personal" | "commercial";
  platforms: string[];
  trialDays?: number;
  trialSummary?: string;
  features?: string[];
  fullIncludes?: string[];
  privacySummary?: string;
  changelog?: string;
  externalUrl?: string;
  launchUrl?: string;
  chromeWebStore?: string;
  playStore?: string;
  appStore?: string;
  allowedRedirectUris?: string[];
  keyRedemptionUrl?: string;
  keyRedemptionInstructions?: string;
}

export interface NormalizedListingDraft {
  title: string;
  slug: string;
  tagline: string;
  descriptionMd: string;
  category: string;
  tags: string[];
  priceCents: number;
  compareAtPriceCents: number | null;
  deliveryType: ListingDeliveryType;
  keyProvisioningMode: ListingKeyProvisioningMode;
  licenseType: "personal" | "commercial";
  platforms: ListingPlatform[];
  trialDays: number;
  trialSummary: string;
  features: string[];
  fullIncludes: string[];
  privacySummary: string;
  deliveryRationale: string;
  complianceNotes: string[];
  externalUrl?: string;
  launchUrl?: string;
  chromeWebStore?: string;
  playStore?: string;
  appStore?: string;
  allowedRedirectUris?: string[];
  keyRedemptionUrl?: string;
  keyRedemptionInstructions?: string;
  changelog?: string;
}

export interface ListingDroppedField {
  field: string;
  value: string;
  reason: string;
}

const MAX_PREFILL_BYTES = 4096;

function collectListingInputDiagnostics(
  input: Partial<ListingDraftInput>,
  options: { checkDefaultPrice?: boolean } = {}
): { warnings: string[]; droppedFields: ListingDroppedField[] } {
  const warnings: string[] = [];
  const droppedFields: ListingDroppedField[] = [];

  if (
    options.checkDefaultPrice &&
    input.priceUsd === undefined &&
    input.priceCents === undefined
  ) {
    warnings.push(
      "priceUsd / priceCents was omitted, so the default one-time price of $9.99 (999 cents) was applied. Confirm the exact price ($5.99–$50.00) with the creator before submitting for review."
    );
  }

  const httpsUrlFields: Array<
    [
      keyof Pick<
        ListingDraftInput,
        | "externalUrl"
        | "launchUrl"
        | "chromeWebStore"
        | "playStore"
        | "appStore"
        | "keyRedemptionUrl"
      >,
      string | undefined,
    ]
  > = [
    ["externalUrl", input.externalUrl],
    ["launchUrl", input.launchUrl],
    ["chromeWebStore", input.chromeWebStore],
    ["playStore", input.playStore],
    ["appStore", input.appStore],
    ["keyRedemptionUrl", input.keyRedemptionUrl],
  ];

  for (const [field, raw] of httpsUrlFields) {
    if (typeof raw === "string" && raw.trim().length > 0 && !sanitizeHttpsUrl(raw)) {
      const value = raw.trim().slice(0, 200);
      const reason =
        "Storefront URLs must use https:// without embedded credentials (localhost is only allowed in allowedRedirectUris).";
      droppedFields.push({ field, value, reason });
      warnings.push(`${field} "${value}" was ignored: ${reason}`);
    }
  }

  if (Array.isArray(input.allowedRedirectUris)) {
    for (const rawUri of input.allowedRedirectUris) {
      if (
        typeof rawUri === "string" &&
        rawUri.trim().length > 0 &&
        !sanitizeRedirectUri(rawUri)
      ) {
        const value = rawUri.trim().slice(0, 200);
        const reason =
          "Redirect URIs must use https://, http://localhost, http://127.0.0.1, or a custom native URI scheme (e.g. myapp://callback).";
        droppedFields.push({ field: "allowedRedirectUris", value, reason });
        warnings.push(`allowedRedirectUris entry "${value}" was ignored: ${reason}`);
      }
    }
  }

  return { warnings, droppedFields };
}

function sanitizeHttpsUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function sanitizeRedirectUri(raw: string): string | null {
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("data:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("file:")
  ) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return trimmed;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return trimmed;
    }
    if (/^[a-z][a-z0-9+.-]*:$/.test(parsed.protocol) && parsed.protocol !== "http:") {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeListingDraftInput(
  input: ListingDraftInput
): NormalizedListingDraft {
  const title = (input.title || "Untitled Indie App").trim().slice(0, 80);
  const rawSlug = (input.slug || title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const slug = rawSlug.length >= 2 ? rawSlug : "indie-app";

  const rawPriceCents =
    typeof input.priceCents === "number" && Number.isFinite(input.priceCents)
      ? Math.round(input.priceCents)
      : typeof input.priceUsd === "number" && Number.isFinite(input.priceUsd)
        ? Math.round(input.priceUsd * 100)
        : 999;
  const priceCents = Math.min(5000, Math.max(599, rawPriceCents));

  const rawCompareCents =
    typeof input.compareAtPriceCents === "number" &&
    Number.isFinite(input.compareAtPriceCents)
      ? Math.round(input.compareAtPriceCents)
      : typeof input.compareAtPriceUsd === "number" &&
          Number.isFinite(input.compareAtPriceUsd)
        ? Math.round(input.compareAtPriceUsd * 100)
        : null;
  const compareAtPriceCents =
    rawCompareCents !== null &&
    rawCompareCents > priceCents &&
    rawCompareCents <= 50000
      ? rawCompareCents
      : null;

  const validPlatformSet = new Set<string>(VALID_LISTING_PLATFORMS);
  const filteredPlatforms = (input.platforms ?? [])
    .map((p) => String(p).trim().toLowerCase())
    .filter((p): p is ListingPlatform => validPlatformSet.has(p));
  const platforms: ListingPlatform[] =
    filteredPlatforms.length > 0 ? [...new Set(filteredPlatforms)] : ["web"];

  const hasMobileStore =
    platforms.includes("android") || platforms.includes("ios");
  const complianceNotes: string[] = [];
  let deliveryType: ListingDeliveryType;
  if (hasMobileStore) {
    deliveryType = "companion_oauth";
    if (input.deliveryType === "external_license") {
      complianceNotes.push(
        "Switched to Sign in with Dimestall (companion_oauth) because Google Play Store and Apple App Store apps cannot embed manual license-key prompts or external checkout links."
      );
    }
  } else if (input.deliveryType === "external_license") {
    deliveryType = "external_license";
  } else if (input.deliveryType === "companion_oauth") {
    deliveryType = "companion_oauth";
  } else {
    const licenseFirst =
      platforms.includes("chrome") ||
      platforms.includes("macos") ||
      platforms.includes("windows") ||
      platforms.includes("linux");
    deliveryType = licenseFirst && !platforms.includes("web")
      ? "external_license"
      : "companion_oauth";
  }

  const keyProvisioningMode: ListingKeyProvisioningMode =
    input.keyProvisioningMode === "creator_key_pool" ||
    input.keyProvisioningMode === "creator_fulfillment_webhook"
      ? input.keyProvisioningMode
      : "ds_managed";

  const category = VALID_LISTING_CATEGORIES.includes(
    input.category as (typeof VALID_LISTING_CATEGORIES)[number]
  )
    ? (input.category as string)
    : "Productivity & Mind Maps";

  const trialDays =
    typeof input.trialDays === "number" && Number.isFinite(input.trialDays)
      ? Math.min(90, Math.max(0, Math.round(input.trialDays)))
      : 0;

  const tags = (input.tags ?? [])
    .map((t) =>
      String(t)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "")
    )
    .filter(Boolean)
    .slice(0, 6);

  const features = (input.features ?? [])
    .map((f) => String(f).trim().slice(0, 160))
    .filter((f) => f.length >= 2)
    .slice(0, 6);

  const fullIncludes = (input.fullIncludes ?? [])
    .map((f) => String(f).trim().slice(0, 160))
    .filter((f) => f.length >= 2)
    .slice(0, 6);

  const externalUrl = sanitizeHttpsUrl(input.externalUrl);
  const launchUrl = sanitizeHttpsUrl(input.launchUrl);
  const chromeWebStore = sanitizeHttpsUrl(input.chromeWebStore);
  const playStore = sanitizeHttpsUrl(input.playStore);
  const appStore = sanitizeHttpsUrl(input.appStore);
  const keyRedemptionUrl = sanitizeHttpsUrl(input.keyRedemptionUrl);
  const allowedRedirectUris = Array.isArray(input.allowedRedirectUris)
    ? [
        ...new Set(
          input.allowedRedirectUris
            .map(sanitizeRedirectUri)
            .filter((u): u is string => Boolean(u))
        ),
      ].slice(0, 10)
    : undefined;

  return {
    title,
    slug,
    tagline: (input.tagline || `${title} — pay once, own it forever.`)
      .trim()
      .slice(0, 160),
    descriptionMd: (
      input.descriptionMd ||
      `${title} is a focused independent utility with a one-time price and zero subscriptions.`
    )
      .trim()
      .slice(0, 4000),
    category,
    tags: tags.length > 0 ? tags : ["indie", "one-time"],
    priceCents,
    compareAtPriceCents,
    deliveryType,
    keyProvisioningMode,
    licenseType: input.licenseType === "commercial" ? "commercial" : "personal",
    platforms,
    trialDays,
    trialSummary:
      trialDays > 0
        ? (
            input.trialSummary ||
            `Try ${title} free for ${trialDays} days before unlocking lifetime access.`
          )
            .trim()
            .slice(0, 240)
        : "",
    features:
      features.length > 0
        ? features
        : [
            "One-time purchase with lifetime access",
            "Fast license verification with Dimestall",
            "Built for focused workflows without subscription bloat",
          ],
    fullIncludes:
      fullIncludes.length > 0
        ? fullIncludes
        : ["Unlimited lifetime access", "All Pro features unlocked"],
    privacySummary: (
      input.privacySummary || "Local-first design. No third-party ad tracking."
    )
      .trim()
      .slice(0, 240),
    deliveryRationale:
      deliveryType === "companion_oauth"
        ? "Sign in with Dimestall (OIDC + PKCE) — store-compliant across Web, PWA, Desktop, Extensions, Android, and iOS."
        : `External License Keys (${keyProvisioningMode}) — great for standalone desktop apps & browser extensions.`,
    complianceNotes,
    ...(externalUrl ? { externalUrl } : {}),
    ...(launchUrl ? { launchUrl } : {}),
    ...(chromeWebStore ? { chromeWebStore } : {}),
    ...(playStore ? { playStore } : {}),
    ...(appStore ? { appStore } : {}),
    ...(allowedRedirectUris && allowedRedirectUris.length > 0
      ? { allowedRedirectUris }
      : {}),
    ...(keyRedemptionUrl ? { keyRedemptionUrl } : {}),
    ...(input.keyRedemptionInstructions?.trim()
      ? { keyRedemptionInstructions: input.keyRedemptionInstructions.trim().slice(0, 1000) }
      : {}),
    ...(input.changelog?.trim()
      ? { changelog: input.changelog.trim().slice(0, 1200) }
      : {}),
  };
}

export function encodePrefillToken(draft: NormalizedListingDraft): string {
  let json = JSON.stringify({ v: 1, d: draft });
  if (Buffer.byteLength(json, "utf8") > MAX_PREFILL_BYTES) {
    const compact: NormalizedListingDraft = {
      ...draft,
      descriptionMd: draft.descriptionMd.slice(0, 1200),
      features: draft.features.slice(0, 4).map((f) => f.slice(0, 120)),
      fullIncludes: draft.fullIncludes.slice(0, 4).map((f) => f.slice(0, 120)),
      complianceNotes: draft.complianceNotes.slice(0, 2),
      deliveryRationale: draft.deliveryRationale.slice(0, 180),
    };
    json = JSON.stringify({ v: 1, d: compact });
  }
  return Buffer.from(json, "utf8").toString("base64url");
}

export function prepareListingDraft(
  input: ListingDraftInput,
  issuerInput?: string
) {
  const issuer = normalizeIssuer(issuerInput);
  const diagnostics = collectListingInputDiagnostics(input, {
    checkDefaultPrice: true,
  });
  const draft = normalizeListingDraftInput(input);
  const token = encodePrefillToken(draft);
  const prefillUrl = `${issuer}/studio/new?prefill=${token}`;

  const missingForDraft: string[] = [];
  if (
    draft.deliveryType === "external_license" &&
    !draft.externalUrl &&
    !draft.chromeWebStore
  ) {
    missingForDraft.push(
      "Add externalUrl (download/website URL) or chromeWebStore URL before saving."
    );
  }
  if (
    draft.deliveryType === "companion_oauth" &&
    !draft.externalUrl &&
    !draft.launchUrl &&
    !draft.playStore &&
    !draft.appStore &&
    !draft.chromeWebStore
  ) {
    missingForDraft.push(
      "Add at least one URL (externalUrl, launchUrl, playStore, appStore, or chromeWebStore)."
    );
  }

  return {
    ok: true,
    draft,
    prefillUrl,
    complianceNotes: draft.complianceNotes,
    ...(diagnostics.warnings.length > 0 ? { warnings: diagnostics.warnings } : {}),
    ...(diagnostics.droppedFields.length > 0
      ? { droppedFields: diagnostics.droppedFields }
      : {}),
    missingForDraft,
    missingForReview: [
      "App Logo (1:1 square, ≥256×256 PNG/JPG/WebP)",
      "Cover Art (16:9 landscape, ≥960×540 — or use the 1-click Cover Generator in Creator Studio)",
      "1–4 Screenshots (16:9 landscape, ≥960×540)",
    ],
    nextSteps: [
      `Zero-auth option: Open ${prefillUrl} in your browser to pre-fill /studio/new in 1 click.`,
      "Or authorize this MCP (24h draft-only token via connect_dimestall_account) and call create_listing_draft to save the draft directly and receive your immutable OAuth clientId right here.",
    ],
  };
}

// ---------------------------------------------------------------------------
// SANDBOXED LOCAL IMAGE VALIDATOR (pure TypeScript — zero native deps)
// ---------------------------------------------------------------------------

const MEDIA_SPECS: Record<
  ListingMediaKind,
  {
    aspectLabel: string;
    minAspectRatio: number;
    maxAspectRatio: number;
    minWidth: number;
    minHeight: number;
    maxWidth: number;
    maxHeight: number;
    recommendedWidth: number;
    recommendedHeight: number;
    maxBytes: number;
  }
> = {
  logo: {
    aspectLabel: "1:1",
    minAspectRatio: 0.96,
    maxAspectRatio: 1.04,
    minWidth: 256,
    minHeight: 256,
    maxWidth: 2048,
    maxHeight: 2048,
    recommendedWidth: 512,
    recommendedHeight: 512,
    maxBytes: 2 * 1024 * 1024,
  },
  cover: {
    aspectLabel: "16:9",
    minAspectRatio: 1.68,
    maxAspectRatio: 1.88,
    minWidth: 960,
    minHeight: 540,
    maxWidth: 4096,
    maxHeight: 2304,
    recommendedWidth: 1280,
    recommendedHeight: 720,
    maxBytes: 5 * 1024 * 1024,
  },
  screenshot: {
    aspectLabel: "16:9",
    minAspectRatio: 1.68,
    maxAspectRatio: 1.88,
    minWidth: 960,
    minHeight: 540,
    maxWidth: 4096,
    maxHeight: 2304,
    recommendedWidth: 1280,
    recommendedHeight: 720,
    maxBytes: 5 * 1024 * 1024,
  },
};

const SENSITIVE_DIR_SEGMENTS = [
  "/.ssh/",
  "/.aws/",
  "/.gnupg/",
  "/.kube/",
  "/.docker/",
  "/.config/dimestall/",
  "/etc/",
  "/private/etc/",
  "/proc/",
  "/sys/",
  "/var/run/",
];

const SENSITIVE_BASENAME_RE =
  /(^\.env(\.|$)|^id_(rsa|ed25519|ecdsa)|credentials\.json$|\.(pem|key|p12|pfx|crt|jks|keystore)$)/i;

const ALLOWED_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function parseImageHeader(bytes: Uint8Array): {
  ext: "png" | "jpg" | "webp";
  contentType: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
} | null {
  if (bytes.byteLength < 24) return null;

  // PNG
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[12] === 0x49 &&
    bytes[13] === 0x48 &&
    bytes[14] === 0x44 &&
    bytes[15] === 0x52
  ) {
    const width =
      ((bytes[16]! << 24) >>> 0) +
      (bytes[17]! << 16) +
      (bytes[18]! << 8) +
      bytes[19]!;
    const height =
      ((bytes[20]! << 24) >>> 0) +
      (bytes[21]! << 16) +
      (bytes[22]! << 8) +
      bytes[23]!;
    if (width > 0 && height > 0) {
      return { ext: "png", contentType: "image/png", width, height };
    }
    return null;
  }

  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 1 < bytes.byteLength) {
      if (bytes[offset] !== 0xff) return null;
      while (offset < bytes.byteLength && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.byteLength) return null;
      const marker = bytes[offset]!;
      offset++;
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 1 >= bytes.byteLength) return null;
      const segLen = (bytes[offset]! << 8) | bytes[offset + 1]!;
      if (segLen < 2 || offset + segLen > bytes.byteLength) return null;
      const isSof =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc;
      if (isSof && segLen >= 7 && offset + 6 < bytes.byteLength) {
        const height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
        const width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
        if (width > 0 && height > 0) {
          return { ext: "jpg", contentType: "image/jpeg", width, height };
        }
        return null;
      }
      offset += segLen;
    }
    return null;
  }

  // WebP
  if (
    bytes.byteLength >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(
      bytes[12]!,
      bytes[13]!,
      bytes[14]!,
      bytes[15]!
    );
    if (chunk === "VP8X") {
      const width = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
      const height = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
      return { ext: "webp", contentType: "image/webp", width, height };
    }
    if (chunk === "VP8L" && bytes[20] === 0x2f) {
      const bits =
        (bytes[21]! |
          (bytes[22]! << 8) |
          (bytes[23]! << 16) |
          (bytes[24]! << 24)) >>>
        0;
      return {
        ext: "webp",
        contentType: "image/webp",
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    }
    if (
      chunk === "VP8 " &&
      bytes[23] === 0x9d &&
      bytes[24] === 0x01 &&
      bytes[25] === 0x2a
    ) {
      return {
        ext: "webp",
        contentType: "image/webp",
        width: (bytes[26]! | (bytes[27]! << 8)) & 0x3fff,
        height: (bytes[28]! | (bytes[29]! << 8)) & 0x3fff,
      };
    }
  }

  return null;
}

export type LocalImageValidationResult =
  | {
      ok: true;
      resolvedPath: string;
      filename: string;
      contentType: "image/png" | "image/jpeg" | "image/webp";
      width: number;
      height: number;
      bytes: Uint8Array;
    }
  | {
      ok: false;
      error: string;
      message: string;
    };

export function validateLocalImageFile(
  rawPath: string,
  kind: ListingMediaKind
): LocalImageValidationResult {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { ok: false, error: "EMPTY_PATH", message: "Image path cannot be empty." };
  }

  const expanded = trimmed.startsWith("~/")
    ? path.join(os.homedir(), trimmed.slice(2))
    : trimmed;
  const candidate = path.resolve(expanded);
  const normalizedCandidate = candidate.replace(/\\/g, "/").toLowerCase();

  for (const seg of SENSITIVE_DIR_SEGMENTS) {
    if (normalizedCandidate.includes(seg)) {
      return {
        ok: false,
        error: "SENSITIVE_PATH_BLOCKED",
        message: `Blocked for security: refusing to read files from sensitive directory (${seg}).`,
      };
    }
  }

  const baseName = path.basename(candidate);
  if (SENSITIVE_BASENAME_RE.test(baseName)) {
    return {
      ok: false,
      error: "SENSITIVE_PATH_BLOCKED",
      message: `Blocked for security: "${baseName}" is not an allowed image asset.`,
    };
  }

  const ext = path.extname(baseName).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) {
    return {
      ok: false,
      error: "UNSUPPORTED_IMAGE_EXTENSION",
      message: `Only .png, .jpg, .jpeg, and .webp files are allowed (got "${ext || "none"}").`,
    };
  }

  if (!fs.existsSync(candidate)) {
    return {
      ok: false,
      error: "FILE_NOT_FOUND",
      message: `Image file not found at "${candidate}".`,
    };
  }

  let realPath: string;
  try {
    realPath = fs.realpathSync(candidate);
  } catch {
    return {
      ok: false,
      error: "FILE_UNREADABLE",
      message: `Could not access "${candidate}".`,
    };
  }

  const normalizedReal = realPath.replace(/\\/g, "/").toLowerCase();
  for (const seg of SENSITIVE_DIR_SEGMENTS) {
    if (normalizedReal.includes(seg)) {
      return {
        ok: false,
        error: "SENSITIVE_PATH_BLOCKED",
        message: `Blocked for security: symlink resolves to sensitive directory (${seg}).`,
      };
    }
  }

  const stat = fs.statSync(realPath);
  if (!stat.isFile()) {
    return {
      ok: false,
      error: "NOT_A_FILE",
      message: `"${candidate}" is not a regular file.`,
    };
  }

  const spec = MEDIA_SPECS[kind];
  if (stat.size < 24 || stat.size > spec.maxBytes) {
    const maxMb = (spec.maxBytes / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      error: "FILE_SIZE_OUT_OF_RANGE",
      message: `${baseName} (${stat.size} bytes) must be a valid image up to ${maxMb} MB for ${kind}.`,
    };
  }

  const buf = fs.readFileSync(realPath);
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const header = parseImageHeader(bytes);
  if (!header) {
    return {
      ok: false,
      error: "INVALID_IMAGE_HEADER",
      message: `${baseName} is not a valid PNG, JPEG, or WebP image (magic header check failed).`,
    };
  }

  const ratio = header.width / header.height;
  if (
    header.width < spec.minWidth ||
    header.height < spec.minHeight ||
    header.width > spec.maxWidth ||
    header.height > spec.maxHeight ||
    ratio < spec.minAspectRatio ||
    ratio > spec.maxAspectRatio
  ) {
    return {
      ok: false,
      error: "INVALID_IMAGE_DIMENSIONS",
      message: `${baseName} is ${header.width}×${header.height} px. DimeStall ${kind} uploads require ${spec.aspectLabel} aspect ratio, at least ${spec.minWidth}×${spec.minHeight} px (recommended ${spec.recommendedWidth}×${spec.recommendedHeight} px). Tip: you can also crop any image or click "Generate Cover" directly inside Creator Studio.`,
    };
  }

  return {
    ok: true,
    resolvedPath: realPath,
    filename: baseName,
    contentType: header.contentType,
    width: header.width,
    height: header.height,
    bytes,
  };
}

// ---------------------------------------------------------------------------
// LIVE ORIGIN-PINNED DRAFT APIS
// ---------------------------------------------------------------------------

export async function listMyListings(params: {
  defaultIssuer: string;
  creatorApiKey?: string;
  credentialsFilePath?: string;
  fetchImpl?: typeof fetch;
}) {
  const auth = resolvePinnedCreatorAuth(params);
  if (!auth.ok) {
    return { ok: false, error: auth.reason, message: auth.message };
  }

  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const res = await fetchImpl(`${auth.issuer}/api/creator/tools`, {
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      httpStatus: res.status,
      error: String(data.error || "LIST_TOOLS_FAILED"),
      message: `Failed to list creator apps on ${auth.issuer} (HTTP ${res.status}).`,
    };
  }

  return {
    ok: true,
    issuer: auth.issuer,
    tools: data.tools ?? [],
  };
}

export async function createListingDraft(params: {
  defaultIssuer: string;
  draft: ListingDraftInput;
  creatorApiKey?: string;
  credentialsFilePath?: string;
  fetchImpl?: typeof fetch;
}) {
  const auth = resolvePinnedCreatorAuth(params);
  if (!auth.ok) {
    return { ok: false, error: auth.reason, message: auth.message };
  }

  const diagnostics = collectListingInputDiagnostics(params.draft, {
    checkDefaultPrice: true,
  });
  const normalized = normalizeListingDraftInput(params.draft);
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;

  const payload: Record<string, string> = {
    initialStatus: "draft", // Strictly draft-only invariant
    title: normalized.title,
    slug: normalized.slug,
    tagline: normalized.tagline,
    descriptionMd: normalized.descriptionMd,
    category: normalized.category,
    tags: normalized.tags.join(", "),
    priceCents: String(normalized.priceCents),
    deliveryType: normalized.deliveryType,
    keyProvisioningMode: normalized.keyProvisioningMode,
    licenseType: normalized.licenseType,
    platforms: normalized.platforms.join(","),
    features: normalized.features.join("\n"),
    fullIncludes: normalized.fullIncludes.join("\n"),
    trialDays: String(normalized.trialDays),
    privacySummary: normalized.privacySummary,
    changelog: normalized.changelog || "v1.0.0 — Initial release.",
  };

  if (normalized.compareAtPriceCents !== null) {
    payload.compareAtPriceCents = String(normalized.compareAtPriceCents);
  }
  if (normalized.trialDays > 0 && normalized.trialSummary) {
    payload.trialSummary = normalized.trialSummary;
  }
  if (normalized.externalUrl) payload.externalUrl = normalized.externalUrl;
  if (normalized.launchUrl) payload.launchUrl = normalized.launchUrl;
  if (normalized.chromeWebStore) payload.chromeWebStore = normalized.chromeWebStore;
  if (normalized.playStore) payload.playStore = normalized.playStore;
  if (normalized.appStore) payload.appStore = normalized.appStore;
  if (normalized.deliveryType === "companion_oauth") {
    payload.enableOAuth = "true";
    if (normalized.allowedRedirectUris?.length) {
      payload.allowedRedirectUris = normalized.allowedRedirectUris.join("\n");
    }
  } else {
    if (normalized.keyRedemptionUrl) {
      payload.keyRedemptionUrl = normalized.keyRedemptionUrl;
    }
    if (normalized.keyRedemptionInstructions) {
      payload.keyRedemptionInstructions = normalized.keyRedemptionInstructions;
    }
  }

  const res = await fetchImpl(`${auth.issuer}/api/tools`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12_000),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      httpStatus: res.status,
      error: String(data.error || "CREATE_DRAFT_FAILED"),
      details: Array.isArray(data.errors) ? data.errors : undefined,
      message: `Could not create draft on ${auth.issuer} (HTTP ${res.status}: ${String(data.error || "error")}).`,
    };
  }

  const tool = (data.tool ?? {}) as Record<string, unknown>;
  const slug = String(tool.slug || normalized.slug);

  return {
    ok: true,
    issuer: auth.issuer,
    status: "draft",
    tool: {
      id: tool.id,
      slug,
      title: tool.title,
      deliveryType: tool.deliveryType,
      priceCents: tool.priceCents,
    },
    oauthClient: data.oauthClient ?? null,
    mediaStatus: data.mediaStatus ?? null,
    editUrl: String(data.editUrl || `${auth.issuer}/studio/apps/${slug}/edit`),
    complianceNotes: normalized.complianceNotes,
    ...(diagnostics.warnings.length > 0 ? { warnings: diagnostics.warnings } : {}),
    ...(diagnostics.droppedFields.length > 0
      ? { droppedFields: diagnostics.droppedFields }
      : {}),
    nextSteps: [
      data.oauthClient
        ? "Your immutable OAuth clientId is ready above — call `generate_integration_plan` with this clientId to wire up Sign in with Dimestall right now."
        : "Call `generate_integration_plan` to wire up license key verification in your app.",
      "Upload local repo images with `upload_listing_media` (optional), or open editUrl in your browser to preview the storefront card, generate/crop cover art, and click Submit for Review.",
    ],
  };
}

export async function updateListingDraft(params: {
  defaultIssuer: string;
  toolSlug: string;
  patch: Partial<ListingDraftInput>;
  creatorApiKey?: string;
  credentialsFilePath?: string;
  fetchImpl?: typeof fetch;
}) {
  const auth = resolvePinnedCreatorAuth(params);
  if (!auth.ok) {
    return { ok: false, error: auth.reason, message: auth.message };
  }

  const slug = params.toolSlug.trim().toLowerCase();
  const body: Record<string, string | null> = {};
  const p = params.patch;
  const diagnostics = collectListingInputDiagnostics(p);

  if (p.title !== undefined) body.title = p.title.trim().slice(0, 80);
  if (p.tagline !== undefined) body.tagline = p.tagline.trim().slice(0, 160);
  if (p.descriptionMd !== undefined) {
    body.descriptionMd = p.descriptionMd.trim().slice(0, 5000);
  }
  if (p.category !== undefined) body.category = p.category;
  if (p.tags !== undefined) body.tags = p.tags.join(", ");
  if (p.platforms !== undefined) body.platforms = p.platforms.join(",");
  if (p.features !== undefined) body.features = p.features.join("\n");
  if (p.fullIncludes !== undefined) {
    body.fullIncludes = p.fullIncludes.join("\n");
  }
  if (p.trialDays !== undefined) {
    body.trialDays = String(Math.min(90, Math.max(0, Math.round(p.trialDays))));
  }
  if (p.trialSummary !== undefined) body.trialSummary = p.trialSummary.slice(0, 240);
  if (p.privacySummary !== undefined) body.privacySummary = p.privacySummary.slice(0, 240);
  if (p.changelog !== undefined) body.changelog = p.changelog.slice(0, 1200);
  if (p.priceCents !== undefined || p.priceUsd !== undefined) {
    const cents =
      typeof p.priceCents === "number"
        ? Math.round(p.priceCents)
        : Math.round((p.priceUsd ?? 9.99) * 100);
    body.priceCents = String(Math.min(5000, Math.max(599, cents)));
  }
  if (p.compareAtPriceCents !== undefined || p.compareAtPriceUsd !== undefined) {
    if (p.compareAtPriceCents === null || p.compareAtPriceUsd === null) {
      body.compareAtPriceCents = null;
    } else {
      const compareCents =
        typeof p.compareAtPriceCents === "number" &&
        Number.isFinite(p.compareAtPriceCents)
          ? Math.round(p.compareAtPriceCents)
          : typeof p.compareAtPriceUsd === "number" &&
              Number.isFinite(p.compareAtPriceUsd)
            ? Math.round(p.compareAtPriceUsd * 100)
            : null;
      if (compareCents !== null && compareCents > 0 && compareCents <= 50000) {
        body.compareAtPriceCents = String(compareCents);
      }
    }
  }
  if (p.deliveryType !== undefined) body.deliveryType = p.deliveryType;
  if (p.licenseType !== undefined) body.licenseType = p.licenseType;
  if (p.keyProvisioningMode !== undefined) {
    body.keyProvisioningMode = p.keyProvisioningMode;
  }
  if (p.externalUrl === "") {
    body.externalUrl = "";
  } else {
    const ext = sanitizeHttpsUrl(p.externalUrl);
    if (ext) body.externalUrl = ext;
  }
  if (p.launchUrl === "") {
    body.launchUrl = "";
  } else {
    const launch = sanitizeHttpsUrl(p.launchUrl);
    if (launch) body.launchUrl = launch;
  }
  if (p.allowedRedirectUris !== undefined) {
    const cleanRedirects = [
      ...new Set(
        p.allowedRedirectUris
          .map(sanitizeRedirectUri)
          .filter((u): u is string => Boolean(u))
      ),
    ].slice(0, 10);
    body.allowedRedirectUris = cleanRedirects.join("\n");
  }
  const cws = sanitizeHttpsUrl(p.chromeWebStore);
  if (cws) body.chromeWebStore = cws;
  const play = sanitizeHttpsUrl(p.playStore);
  if (play) body.playStore = play;
  const ios = sanitizeHttpsUrl(p.appStore);
  if (ios) body.appStore = ios;
  const redeem = sanitizeHttpsUrl(p.keyRedemptionUrl);
  if (redeem) body.keyRedemptionUrl = redeem;
  if (p.keyRedemptionInstructions !== undefined) {
    body.keyRedemptionInstructions = p.keyRedemptionInstructions.slice(0, 1000);
  }

  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const res = await fetchImpl(
    `${auth.issuer}/api/studio/tools/${encodeURIComponent(slug)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${auth.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
    }
  );

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      httpStatus: res.status,
      error: String(data.error || "UPDATE_DRAFT_FAILED"),
      details: Array.isArray(data.errors) ? data.errors : undefined,
      message: `Could not update draft "${slug}" (HTTP ${res.status}: ${String(data.error || "error")}).`,
    };
  }

  const tool = (data.tool ?? {}) as Record<string, unknown>;
  const updatedSlug = String(tool.slug || slug);

  return {
    ok: true,
    issuer: auth.issuer,
    status: String(tool.status || "draft"),
    tool: {
      id: tool.id,
      slug: updatedSlug,
      title: tool.title,
      tagline: tool.tagline,
      deliveryType: tool.deliveryType,
      priceCents: tool.priceCents,
      compareAtPriceCents: tool.compareAtPriceCents ?? null,
      trialDays: tool.trialDays ?? 0,
      platforms: tool.platforms ?? [],
    },
    oauthClient: data.oauthClient ?? null,
    mediaStatus: data.mediaStatus ?? null,
    editUrl: String(data.editUrl || `${auth.issuer}/studio/apps/${updatedSlug}/edit`),
    ...(diagnostics.warnings.length > 0 ? { warnings: diagnostics.warnings } : {}),
    ...(diagnostics.droppedFields.length > 0
      ? { droppedFields: diagnostics.droppedFields }
      : {}),
  };
}

export async function uploadListingMedia(params: {
  defaultIssuer: string;
  toolSlug: string;
  logoPath?: string;
  coverPath?: string;
  screenshotPaths?: string[];
  screenshotTitles?: string[];
  screenshotCaptions?: string[];
  creatorApiKey?: string;
  credentialsFilePath?: string;
  fetchImpl?: typeof fetch;
}) {
  const auth = resolvePinnedCreatorAuth(params);
  if (!auth.ok) {
    return { ok: false, error: auth.reason, message: auth.message };
  }

  const hasAny =
    Boolean(params.logoPath?.trim()) ||
    Boolean(params.coverPath?.trim()) ||
    Boolean(params.screenshotPaths && params.screenshotPaths.length > 0);
  if (!hasAny) {
    return {
      ok: false,
      error: "NO_MEDIA_PROVIDED",
      message: "Provide at least one of logoPath, coverPath, or screenshotPaths.",
    };
  }

  const validationErrors: Array<{ field: string; error: string; message: string }> = [];
  const form = new FormData();
  const uploadedSummary: Array<{
    field: string;
    filename: string;
    width: number;
    height: number;
  }> = [];

  if (params.logoPath?.trim()) {
    const check = validateLocalImageFile(params.logoPath, "logo");
    if (!check.ok) {
      validationErrors.push({ field: "logoPath", error: check.error, message: check.message });
    } else {
      form.append(
        "logoImage",
        new Blob([Buffer.from(check.bytes)], { type: check.contentType }),
        check.filename
      );
      uploadedSummary.push({
        field: "logoImage",
        filename: check.filename,
        width: check.width,
        height: check.height,
      });
    }
  }

  if (params.coverPath?.trim()) {
    const check = validateLocalImageFile(params.coverPath, "cover");
    if (!check.ok) {
      validationErrors.push({ field: "coverPath", error: check.error, message: check.message });
    } else {
      form.append(
        "coverImage",
        new Blob([Buffer.from(check.bytes)], { type: check.contentType }),
        check.filename
      );
      uploadedSummary.push({
        field: "coverImage",
        filename: check.filename,
        width: check.width,
        height: check.height,
      });
    }
  }

  for (const shotPath of (params.screenshotPaths ?? []).slice(0, 4)) {
    const check = validateLocalImageFile(shotPath, "screenshot");
    if (!check.ok) {
      validationErrors.push({
        field: "screenshotPaths",
        error: check.error,
        message: check.message,
      });
    } else {
      form.append(
        "screenshotImages",
        new Blob([Buffer.from(check.bytes)], { type: check.contentType }),
        check.filename
      );
      uploadedSummary.push({
        field: "screenshotImages",
        filename: check.filename,
        width: check.width,
        height: check.height,
      });
    }
  }

  if (validationErrors.length > 0) {
    return {
      ok: false,
      error: "LOCAL_MEDIA_VALIDATION_FAILED",
      validationErrors,
      message:
        "One or more local images failed safety or dimension checks before upload. No bytes were transmitted.",
    };
  }

  if (params.screenshotPaths && params.screenshotPaths.length > 0) {
    if (params.screenshotTitles && params.screenshotTitles.length > 0) {
      form.append(
        "screenshotTitles",
        JSON.stringify(
          params.screenshotTitles.slice(0, 4).map((t) => String(t).trim().slice(0, 80))
        )
      );
    }
    if (params.screenshotCaptions && params.screenshotCaptions.length > 0) {
      form.append(
        "screenshotCaptions",
        JSON.stringify(
          params.screenshotCaptions
            .slice(0, 4)
            .map((c) => String(c).trim().slice(0, 200))
        )
      );
    }
  }

  const slug = params.toolSlug.trim().toLowerCase();
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const res = await fetchImpl(
    `${auth.issuer}/api/studio/tools/${encodeURIComponent(slug)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${auth.apiKey}`,
        Accept: "application/json",
      },
      body: form,
      signal: AbortSignal.timeout(20_000),
    }
  );

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      httpStatus: res.status,
      error: String(data.error || "UPLOAD_MEDIA_FAILED"),
      details: Array.isArray(data.errors) ? data.errors : undefined,
      message: `Media upload failed on ${auth.issuer} (HTTP ${res.status}: ${String(data.error || "error")}).`,
    };
  }

  return {
    ok: true,
    issuer: auth.issuer,
    toolSlug: slug,
    uploaded: uploadedSummary,
    mediaStatus: data.mediaStatus ?? null,
    editUrl: String(data.editUrl || `${auth.issuer}/studio/apps/${slug}/edit`),
    nextStep: `Open ${String(data.editUrl || `${auth.issuer}/studio/apps/${slug}/edit`)} in your browser to preview your storefront card and click Submit for Review.`,
  };
}
