import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid resource ID format'),
});

export const checkFilenameQuerySchema = z.object({
  filename: z.string().trim().min(1, 'Filename is required').max(255),
});

export const uploadDocumentOptionsSchema = z.object({
  onConflict: z.enum(['create_new', 'replace', 'reject']).default('create_new'),
  replaceDocumentId: z.string().uuid('Invalid replaceDocumentId format').optional(),
});

export type UploadDocumentOptions = z.infer<typeof uploadDocumentOptionsSchema>;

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
