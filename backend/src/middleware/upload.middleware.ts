import multer from 'multer';
import path from 'node:path';
import { env } from '../config/env.js';
import { BadRequestError } from '../utils/errors.js';

const storage = multer.memoryStorage();

export const pdfUploadMiddleware = multer({
  storage,
  limits: {
    fileSize: env.maxFileSizeBytes,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = file.mimetype.toLowerCase();

    if (ext !== '.pdf' || (mime !== 'application/pdf' && mime !== 'application/x-pdf')) {
      cb(
        new BadRequestError(
          'Only PDF files (.pdf) with MIME type application/pdf are supported.',
          'INVALID_FILE_TYPE'
        )
      );
      return;
    }

    cb(null, true);
  },
});
