/**
 * Standard API response envelope shared across NestJS API and Next.js frontend.
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export function ok<T>(data: T, message?: string): ApiResponse<T> {
  return message ? { success: true, data, message } : { success: true, data };
}

export function fail(error: string, message?: string): ApiResponse<never> {
  return message ? { success: false, error, message } : { success: false, error };
}
