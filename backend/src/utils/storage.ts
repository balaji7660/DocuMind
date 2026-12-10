import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { BadRequestError } from './errors.js';

const PDF_MAGIC_HEADER = Buffer.from('%PDF-');

/**
 * Sanitizes a user-supplied filename for safe display metadata.
 * Never used as the on-disk storage filename.
 */
export function sanitizeDisplayFilename(rawName: string): string {
  const base = path.basename(rawName).replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_').trim();
  if (!base) {
    return 'document.pdf';
  }
  return base.slice(0, 240);
}

/**
 * Validates that the buffer starts with the PDF magic header (%PDF-).
 * Prevents spoofed extensions or non-PDF uploads.
 */
export function assertPdfMagicBytes(buffer: Buffer): void {
  if (!buffer || buffer.length < 8) {
    throw new BadRequestError('Uploaded file is empty or too small to be a valid PDF.', 'INVALID_PDF');
  }

  // Some PDFs have leading whitespace/BOM bytes before %PDF- (within first 1024 bytes per PDF spec)
  const headerSlice = buffer.subarray(0, Math.min(buffer.length, 1024));
  if (headerSlice.indexOf(PDF_MAGIC_HEADER) === -1) {
    throw new BadRequestError(
      'Invalid file content. Only genuine PDF documents are accepted.',
      'INVALID_PDF_CONTENT'
    );
  }
}

export interface FileStorage {
  saveUserPdf(userId: string, buffer: Buffer): Promise<string>;
  readUserPdf(relativeStoragePath: string): Promise<Buffer>;
  deleteUserPdf(relativeStoragePath: string): Promise<void>;
}

export class LocalPrivateFileStorage implements FileStorage {
  private readonly baseDir: string;

  constructor(baseDir: string = env.resolvedStorageDir) {
    this.baseDir = path.resolve(baseDir);
  }

  /**
   * Resolves a relative path safely inside baseDir, blocking path traversal.
   */
  private resolveSafePath(relativePath: string): string {
    const normalized = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.resolve(this.baseDir, normalized);
    const relativeCheck = path.relative(this.baseDir, fullPath);

    if (relativeCheck.startsWith('..') || path.isAbsolute(relativeCheck)) {
      throw new BadRequestError('Invalid storage path detected', 'PATH_TRAVERSAL_BLOCKED');
    }

    return fullPath;
  }

  async saveUserPdf(userId: string, buffer: Buffer): Promise<string> {
    assertPdfMagicBytes(buffer);

    // Strip anything non-alphanumeric/dash from userId segment as defense-in-depth
    const safeUserSegment = userId.replace(/[^a-zA-Z0-9-]/g, '');
    if (!safeUserSegment) {
      throw new BadRequestError('Invalid user identifier for file storage');
    }

    const serverFilename = `${crypto.randomUUID()}.pdf`;
    const relativePath = path.join(safeUserSegment, serverFilename);
    const fullPath = this.resolveSafePath(relativePath);

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer, { mode: 0o600 });

    return relativePath.replace(/\\/g, '/');
  }

  async readUserPdf(relativeStoragePath: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(relativeStoragePath);
    return fs.readFile(fullPath);
  }

  async deleteUserPdf(relativeStoragePath: string): Promise<void> {
    const fullPath = this.resolveSafePath(relativeStoragePath);
    try {
      await fs.unlink(fullPath);
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        throw err;
      }
    }
  }
}
