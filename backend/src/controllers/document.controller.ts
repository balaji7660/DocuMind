import type { NextFunction, Request, Response } from 'express';
import type { DocumentService } from '../services/document.service.js';
import { BadRequestError, UnauthorizedError } from '../utils/errors.js';
import {
  checkFilenameQuerySchema,
  listDocumentsQuerySchema,
  uploadDocumentOptionsSchema,
  uuidParamSchema,
} from '../validators/document.validator.js';

export class DocumentController {
  constructor(private readonly documentService: DocumentService) {}

  checkFilename = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { filename } = checkFilenameQuerySchema.parse(req.query);
      const result = await this.documentService.checkFilenameMatch(req.user.id, filename);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  upload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      if (!req.file) {
        throw new BadRequestError('Please attach a PDF file under the "file" field.', 'FILE_REQUIRED');
      }

      const options = uploadDocumentOptionsSchema.parse({
        onConflict: req.body?.onConflict ?? req.query?.onConflict,
        replaceDocumentId: req.body?.replaceDocumentId ?? req.query?.replaceDocumentId,
      });

      const result = await this.documentService.uploadDocumentWithOptions(
        req.user.id,
        {
          originalname: req.file.originalname,
          mimetype: req.file.mimetype,
          size: req.file.size,
          buffer: req.file.buffer,
        },
        options
      );

      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const query = listDocumentsQuerySchema.parse(req.query);
      const result = await this.documentService.listDocuments(req.user.id, query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { id } = uuidParamSchema.parse(req.params);
      const result = await this.documentService.getDocument(req.user.id, id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  delete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { id } = uuidParamSchema.parse(req.params);
      const result = await this.documentService.deleteDocument(req.user.id, id);
      res.status(200).json({
        message: 'Document and all associated data permanently deleted.',
        ...result,
      });
    } catch (error) {
      next(error);
    }
  };

  uploadVersion = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { id } = uuidParamSchema.parse(req.params);
      if (!req.file) {
        throw new BadRequestError('Please attach a PDF file under the "file" field.', 'FILE_REQUIRED');
      }

      const document = await this.documentService.uploadNewVersion(req.user.id, id, {
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size,
        buffer: req.file.buffer,
      });

      res.status(201).json({ document });
    } catch (error) {
      next(error);
    }
  };

  getVersions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { id } = uuidParamSchema.parse(req.params);
      const versions = await this.documentService.getDocumentVersions(req.user.id, id);
      res.status(200).json({ versions });
    } catch (error) {
      next(error);
    }
  };

  retry = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { id } = uuidParamSchema.parse(req.params);
      const document = await this.documentService.retryProcessing(req.user.id, id);
      res.status(200).json({ document });
    } catch (error) {
      next(error);
    }
  };

  getFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { id } = uuidParamSchema.parse(req.params);
      const file = await this.documentService.getDocumentFile(req.user.id, id);

      const safeFilename = file.filename.replace(/["\\\r\n]/g, '_');
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(file.buffer);
    } catch (error) {
      next(error);
    }
  };
}
