import { Router, type RequestHandler } from 'express';
import type { DocumentController } from '../controllers/document.controller.js';
import { uploadRateLimiter } from '../middleware/rateLimit.middleware.js';
import { pdfUploadMiddleware } from '../middleware/upload.middleware.js';

export function createDocumentRoutes(
  controller: DocumentController,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  router.use(requireAuth);

  router.get('/check-filename', controller.checkFilename);
  router.post(
    '/upload',
    uploadRateLimiter,
    pdfUploadMiddleware.single('file'),
    controller.upload
  );
  router.get('/', controller.list);
  router.get('/:id', controller.getById);
  router.get('/:id/file', controller.getFile);
  router.delete('/:id', controller.delete);
  router.post(
    '/:id/versions',
    uploadRateLimiter,
    pdfUploadMiddleware.single('file'),
    controller.uploadVersion
  );
  router.post(
    '/:id/replace',
    uploadRateLimiter,
    pdfUploadMiddleware.single('file'),
    controller.uploadVersion
  );
  router.get('/:id/versions', controller.getVersions);
  router.post('/:id/retry', controller.retry);

  return router;
}
