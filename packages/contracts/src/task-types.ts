import { z } from 'zod';

export const TaskFieldTypeSchema = z.enum([
  'text',
  'number',
  'date',
  'single-select',
  'multi-select',
  'file_upload',
  'user_picker',
]);
export type TaskFieldType = z.infer<typeof TaskFieldTypeSchema>;

export const TaskFieldDefinitionSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'Field name must be a valid identifier'),
  label: z.string().min(1).max(120),
  type: TaskFieldTypeSchema,
  required: z.boolean().default(false),
  defaultValue: z.union([z.string(), z.number(), z.array(z.string()), z.null()]).optional(),
  options: z.array(z.string().min(1)).optional(),
});
export type TaskFieldDefinition = z.infer<typeof TaskFieldDefinitionSchema>;

export const TaskTypeSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  fields: z.array(TaskFieldDefinitionSchema).min(1),
});
export type TaskTypeInput = z.infer<typeof TaskTypeSchema>;
