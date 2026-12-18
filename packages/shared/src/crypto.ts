import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Generates an opaque URL-safe token with a readable prefix (e.g. `wh_...`, `whsec_...`).
 */
export function generateOpaqueToken(prefix: string, byteLength = 24): string {
  return `${prefix}_${randomBytes(byteLength).toString('hex')}`;
}

/**
 * Computes an HMAC-SHA256 hex signature for a webhook payload.
 */
export function signWebhookPayload(payload: string | Buffer, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/**
 * Verifies an `X-Webhook-Signature` header (supports raw hex or `sha256=<hex>`)
 * using constant-time comparison to prevent timing attacks.
 */
export function verifyWebhookSignature(
  payload: string | Buffer,
  secret: string,
  signatureHeader: string | undefined,
): boolean {
  if (!signatureHeader) return false;
  const normalized = signatureHeader.startsWith('sha256=')
    ? signatureHeader.slice('sha256='.length)
    : signatureHeader;

  const expected = signWebhookPayload(payload, secret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(normalized, 'utf8');

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, receivedBuf);
}
