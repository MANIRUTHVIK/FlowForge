export type ExecutionContext = {
  trigger: {
    payload: Record<string, unknown>;
  };
  nodes: Record<string, { output: Record<string, unknown> }>;
};

const FULL_EXPR_RE = /^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/;
const INLINE_EXPR_RE = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

/**
 * Resolves a dot-separated path (e.g. `trigger.payload.user.email`) against an object.
 */
export function resolvePath(obj: unknown, path: string): unknown {
  if (obj === null || obj === undefined || !path) return undefined;
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Interpolates template expressions (`{{...}}`) in strings, arrays, and plain objects.
 * If a string is strictly `{{path}}`, returns the resolved raw value (preserving numbers/booleans/objects).
 */
export function interpolateValue(value: unknown, context: ExecutionContext): unknown {
  if (typeof value === 'string') {
    const exactMatch = FULL_EXPR_RE.exec(value.trim());
    if (exactMatch && exactMatch[1]) {
      const resolved = resolvePath(context, exactMatch[1]);
      return resolved !== undefined ? resolved : '';
    }
    return value.replace(INLINE_EXPR_RE, (_match, expr: string) => {
      const resolved = resolvePath(context, expr);
      if (resolved === undefined || resolved === null) return '';
      if (typeof resolved === 'object') return JSON.stringify(resolved);
      return String(resolved);
    });
  }

  if (Array.isArray(value)) {
    return value.map((item) => interpolateValue(item, context));
  }

  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      result[k] = interpolateValue(v, context);
    }
    return result;
  }

  return value;
}
