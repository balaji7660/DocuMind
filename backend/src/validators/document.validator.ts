import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid resource ID format'),
});

export const listDocumentsQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  status: z.enum(['UPLOADED', 'PROCESSING', 'COMPLETED', 'FAILED']).optional(),
  sortBy: z.enum(['createdAt', 'filename', 'fileSize', 'version']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ListDocumentsQuery = z.infer<typeof listDocumentsQuerySchema>;
