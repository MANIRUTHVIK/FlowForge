import type { OutboundWebhookConfig } from '@flowforge/contracts';
import { interpolateValue, type ExecutionContext } from './template.js';

export type FetchLike = typeof fetch;

export interface WebhookResult {
  ok: boolean;
  statusCode: number;
  body: unknown;
  attempts: number;
  error?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function executeOutboundWebhook(
  config: OutboundWebhookConfig,
  context: ExecutionContext,
  fetchImpl: FetchLike = fetch,
): Promise<WebhookResult> {
  const url = String(interpolateValue(config.url, context));
  const headers = (interpolateValue(config.headers ?? {}, context) as Record<string, string>) ?? {};
  const bodyValue =
    config.method !== 'GET' && config.body !== undefined
      ? interpolateValue(config.body, context)
      : undefined;

  const maxAttempts = config.retryPolicy?.maxAttempts ?? 1;
  const backoffMs = config.retryPolicy?.backoffMs ?? 500;

  let lastError = 'Webhook request failed';
  let lastStatus = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const requestHeaders: Record<string, string> = { ...headers };
      let serializedBody: string | undefined;
      if (bodyValue !== undefined) {
        if (typeof bodyValue === 'string') {
          serializedBody = bodyValue;
        } else {
          serializedBody = JSON.stringify(bodyValue);
          if (!requestHeaders['Content-Type'] && !requestHeaders['content-type']) {
            requestHeaders['Content-Type'] = 'application/json';
          }
        }
      }

      const response = await fetchImpl(url, {
        method: config.method,
        headers: requestHeaders,
        body: serializedBody,
        signal: AbortSignal.timeout(config.timeoutMs),
      });

      const contentType = response.headers.get('content-type') ?? '';
      let parsedBody: unknown;
      if (contentType.includes('application/json')) {
        parsedBody = await response.json().catch(() => null);
      } else {
        parsedBody = await response.text().catch(() => '');
      }

      lastStatus = response.status;
      if (response.ok) {
        return {
          ok: true,
          statusCode: response.status,
          body: parsedBody,
          attempts: attempt,
        };
      }

      lastError = `HTTP ${response.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (attempt < maxAttempts) {
      await sleep(backoffMs * attempt);
    }
  }

  return {
    ok: false,
    statusCode: lastStatus,
    body: null,
    attempts: maxAttempts,
    error: lastError,
  };
}
