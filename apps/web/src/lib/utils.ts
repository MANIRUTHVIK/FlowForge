import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const ROLE_LABELS: Record<string, string> = {
  TENANT_ADMIN: 'Tenant Admin',
  MEMBER: 'Member',
  SUPER_ADMIN: 'Super Admin',
  super_admin: 'Super Admin',
};

export function formatRole(role?: string | null): string {
  if (!role) return '';
  if (ROLE_LABELS[role]) return ROLE_LABELS[role];
  return role
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
