import { z } from 'zod';
import { TriggerModeSchema, UserRoleSchema } from './common.js';
import { TaskTypeSchema } from './task-types.js';
import { WorkflowGraphSchema } from './workflow-graph.js';

export const LoginDtoSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  tenantSlug: z.string().min(1).optional(),
});
export type LoginDto = z.infer<typeof LoginDtoSchema>;

export const CreateTenantDtoSchema = z.object({
  name: z.string().min(2).max(120),
  slug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
  adminEmail: z.string().email(),
  adminName: z.string().min(2).max(100),
  adminPassword: z.string().min(8),
  timezone: z.string().default('UTC'),
  rateLimitCeiling: z.number().int().min(1).max(10000).default(60),
});
export type CreateTenantDto = z.infer<typeof CreateTenantDtoSchema>;

export const UpdateTenantSettingsDtoSchema = z.object({
  timezone: z.string().min(1).optional(),
  rateLimitCeiling: z.number().int().min(1).max(10000).optional(),
  rotateWebhookSecret: z.boolean().optional(),
});
export type UpdateTenantSettingsDto = z.infer<typeof UpdateTenantSettingsDtoSchema>;

export const CreateUserDtoSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(100),
  password: z.string().min(8),
  role: UserRoleSchema.default('MEMBER'),
});
export type CreateUserDto = z.infer<typeof CreateUserDtoSchema>;

export const CreateWorkflowDtoSchema = z.object({
  name: z.string().min(1).max(150),
  description: z.string().max(500).optional(),
  graph: WorkflowGraphSchema.optional(),
});
export type CreateWorkflowDto = z.infer<typeof CreateWorkflowDtoSchema>;

export const UpdateWorkflowDraftDtoSchema = z.object({
  name: z.string().min(1).max(150).optional(),
  description: z.string().max(500).optional(),
  graph: WorkflowGraphSchema,
});
export type UpdateWorkflowDraftDto = z.infer<typeof UpdateWorkflowDraftDtoSchema>;

export const TriggerWorkflowQuerySchema = z.object({
  mode: TriggerModeSchema.default('async'),
});

export const CompleteTaskDtoSchema = z.object({
  action: z.enum(['complete', 'reject']),
  formData: z.record(z.string(), z.unknown()).default({}),
  comment: z.string().max(1000).optional(),
});
export type CompleteTaskDto = z.infer<typeof CompleteTaskDtoSchema>;

export const ReassignTaskDtoSchema = z.object({
  newAssigneeUserId: z.string().uuid(),
});
export type ReassignTaskDto = z.infer<typeof ReassignTaskDtoSchema>;

export const CreateTaskTypeDtoSchema = TaskTypeSchema;
export type CreateTaskTypeDto = z.infer<typeof CreateTaskTypeDtoSchema>;

export const AiChatMessageDtoSchema = z.object({
  conversationId: z.string().uuid().optional(),
  workflowId: z.string().uuid().optional(),
  message: z.string().min(1).max(4000),
  currentGraph: WorkflowGraphSchema.optional(),
});
export type AiChatMessageDto = z.infer<typeof AiChatMessageDtoSchema>;
