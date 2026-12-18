import { z } from 'zod';

export const UuidSchema = z.string().uuid();

export const TenantStatusSchema = z.enum(['ACTIVE', 'SUSPENDED']);
export type TenantStatus = z.infer<typeof TenantStatusSchema>;

export const UserRoleSchema = z.enum(['TENANT_ADMIN', 'MEMBER']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const WorkflowStatusSchema = z.enum(['ACTIVE', 'ARCHIVED']);
export type WorkflowStatus = z.infer<typeof WorkflowStatusSchema>;

export const WorkflowRunStatusSchema = z.enum([
  'PENDING',
  'QUEUED',
  'RUNNING',
  'WAITING_FOR_TASK',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
]);
export type WorkflowRunStatus = z.infer<typeof WorkflowRunStatusSchema>;

export const NodeRunStatusSchema = z.enum([
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'PAUSED',
]);
export type NodeRunStatus = z.infer<typeof NodeRunStatusSchema>;

export const TaskStatusSchema = z.enum(['PENDING', 'COMPLETED', 'REJECTED']);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TriggerModeSchema = z.enum(['sync', 'async']);
export type TriggerMode = z.infer<typeof TriggerModeSchema>;
