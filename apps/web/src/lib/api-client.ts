import type { ApiResponse } from '@flowforge/shared';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

const TOKEN_KEY = 'flowforge_auth_token';
const USER_KEY = 'flowforge_auth_user';

export interface StoredUser {
  id: string;
  email: string;
  name: string;
  kind?: 'super_admin' | 'tenant_user';
  role?: 'TENANT_ADMIN' | 'MEMBER';
  tenantId?: string;
  tenantSlug?: string;
  tenantName?: string;
}

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): StoredUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredUser;
  } catch {
    return null;
  }
}

export function setAuthSession(token: string, user: StoredUser) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<ApiResponse<T>> {
  const token = getAuthToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch {
    return {
      success: false,
      error: 'NetworkError',
      message: 'Unable to connect to the server. Please check your connection and try again.',
    };
  }

  const json = (await res.json().catch(() => ({
    success: false,
    error: `HTTP ${res.status}`,
    message: 'Received an unexpected response from the server.',
  }))) as ApiResponse<T>;

  if (!res.ok && json.success !== false) {
    return {
      success: false,
      error: json.error ?? `HTTP ${res.status}`,
      message: json.message ?? 'Request failed. Please try again.',
    };
  }
  return json;
}
