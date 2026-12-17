const encoder = new TextEncoder();

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const DEFAULT_MAX_SKEW_SECONDS = 300; // 5 minutes replay window

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Constant-time string equality check to mitigate timing side-channels.
 */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Computes HMAC-SHA256 over `${timestamp}.${payload}` using Web Crypto.
 */
export async function computeHmacSha256Hex(
  secret: string,
  timestamp: string,
  payload: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const message = `${timestamp}.${payload}`;
  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message)
  );
  return bytesToHex(new Uint8Array(signatureBuffer));
}

export async function signWebhookPayload(
  secret: string,
  payload: string,
  nowUnixSeconds: number = Math.floor(Date.now() / 1000)
): Promise<{ timestamp: string; signature: string }> {
  const timestamp = String(nowUnixSeconds);
  const hex = await computeHmacSha256Hex(secret, timestamp, payload);
  return {
    timestamp,
    signature: `sha256=${hex}`,
  };
}

export async function verifyWebhookSignature(params: {
  secret: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  payload: string;
  nowUnixSeconds?: number;
  maxSkewSeconds?: number;
}): Promise<{ ok: boolean; reason?: string }> {
  const {
    secret,
    timestampHeader,
    signatureHeader,
    payload,
    nowUnixSeconds = Math.floor(Date.now() / 1000),
    maxSkewSeconds = DEFAULT_MAX_SKEW_SECONDS,
  } = params;

  if (!secret) {
    return { ok: false, reason: "Missing shared secret configuration." };
  }
  if (!timestampHeader || !signatureHeader) {
    return { ok: false, reason: "Missing signature or timestamp header." };
  }

  const parsedTs = Number(timestampHeader);
  if (!Number.isFinite(parsedTs) || Math.abs(nowUnixSeconds - parsedTs) > maxSkewSeconds) {
    return { ok: false, reason: "Timestamp outside allowed replay window." };
  }

  const providedHex = signatureHeader.startsWith("sha256=")
    ? signatureHeader.slice("sha256=".length).toLowerCase()
    : signatureHeader.toLowerCase();

  const expectedHex = await computeHmacSha256Hex(
    secret,
    timestampHeader,
    payload
  );

  if (!timingSafeEqualHex(providedHex, expectedHex)) {
    return { ok: false, reason: "Invalid HMAC signature." };
  }

  return { ok: true };
}
