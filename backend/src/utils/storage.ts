import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { BadRequestError } from './errors.js';
import { logger } from './logger.js';

const PDF_MAGIC_PREFIX = Buffer.from('%PDF-');
const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

// Common non-PDF / executable / web-script magic headers to explicitly reject (blocks polyglots)
const FORBIDDEN_PREFIXES: Buffer[] = [
  Buffer.from('MZ'), // Windows PE/EXE/DLL
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // Linux ELF
  Buffer.from([0x50, 0x4b, 0x03, 0x04]), // ZIP / DOCX / JAR
  Buffer.from('<!doctype', 'ascii'),
  Buffer.from('<html', 'ascii'),
  Buffer.from('<script', 'ascii'),
  Buffer.from('<?php', 'ascii'),
  Buffer.from('#!/', 'ascii'), // Shell script
];

/**
 * Sanitizes a user-supplied filename for safe display metadata.
 * Never used as the on-disk storage filename.
 */
export function sanitizeDisplayFilename(rawName: string): string {
  const withoutNulls = rawName.replace(/\0/g, '');
  const base = path.basename(withoutNulls).replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_').trim();
  if (!base || base === '.' || base === '..') {
    return 'document.pdf';
  }
  return base.slice(0, 240);
}

/**
 * Strictly validates that the buffer begins with a genuine PDF header (%PDF-1.x or %PDF-2.x)
 * and rejects executable/script/HTML polyglot payloads.
 */
export function assertPdfMagicBytes(buffer: Buffer): void {
  if (!buffer || buffer.length < 10) {
    throw new BadRequestError('Uploaded file is empty or too small to be a valid PDF.', 'INVALID_PDF');
  }

  // Reject known executable, archive, or HTML/script prefixes before anything else
  const headLower = Buffer.from(buffer.subarray(0, Math.min(buffer.length, 64)).toString('latin1').toLowerCase(), 'latin1');
  for (const forbidden of FORBIDDEN_PREFIXES) {
    if (buffer.subarray(0, forbidden.length).equals(forbidden) || headLower.subarray(0, forbidden.length).equals(forbidden)) {
      throw new BadRequestError(
        'Malicious or unsupported file signature detected. Only genuine PDF documents are allowed.',
        'MALICIOUS_FILE_REJECTED'
      );
    }
  }

  // Allow optional UTF-8 BOM only; require %PDF- immediately at the start of the file
  const offset = buffer.subarray(0, 3).equals(UTF8_BOM) ? 3 : 0;
  const header = buffer.subarray(offset, offset + 8);
  if (!header.subarray(0, 5).equals(PDF_MAGIC_PREFIX)) {
    throw new BadRequestError(
      'Invalid file content. Only genuine PDF documents are accepted.',
      'INVALID_PDF_CONTENT'
    );
  }

  const versionStr = header.subarray(5, 8).toString('ascii');
  if (!/^[12]\.\d$/.test(versionStr)) {
    throw new BadRequestError(
      'Invalid PDF header version. Only standard PDF 1.x/2.x documents are accepted.',
      'INVALID_PDF_CONTENT'
    );
  }
}

export interface PendingDeletionEntry {
  storagePath: string;
  failedAt: string;
  attempts: number;
  lastError: string;
}

export interface FileStorage {
  saveUserPdf(userId: string, buffer: Buffer): Promise<string>;
  readUserPdf(relativeStoragePath: string): Promise<Buffer>;
  deleteUserPdf(relativeStoragePath: string): Promise<void>;
  recordFailedDeletion?(storagePath: string, errorMessage: string): Promise<void>;
  retryPendingDeletions?(): Promise<{ retried: number; succeeded: number; remaining: number }>;
  getPendingDeletions?(): Promise<PendingDeletionEntry[]>;
}

export class LocalPrivateFileStorage implements FileStorage {
  private readonly baseDir: string;
  private readonly pendingLogPath: string;

  constructor(baseDir: string = env.resolvedStorageDir) {
    this.baseDir = path.resolve(baseDir);
    this.pendingLogPath = path.join(this.baseDir, '.pending-deletions.json');
  }

  /**
   * Strictly validates and resolves a relative storage path inside baseDir.
   * Explicitly rejects traversal segments (".."), null bytes, and absolute paths.
   */
  private resolveSafePath(relativePath: string): string {
    if (!relativePath || relativePath.includes('\0')) {
      throw new BadRequestError('Invalid storage path detected', 'PATH_TRAVERSAL_BLOCKED');
    }

    if (path.isAbsolute(relativePath) || /^[a-zA-Z]:/.test(relativePath)) {
      throw new BadRequestError('Absolute storage paths are prohibited', 'PATH_TRAVERSAL_BLOCKED');
    }

    const segments = relativePath.split(/[/\\]+/);
    if (segments.some((seg) => seg === '..' || seg === '.')) {
      throw new BadRequestError('Path traversal sequence detected', 'PATH_TRAVERSAL_BLOCKED');
    }

    const fullPath = path.resolve(this.baseDir, relativePath);
    const relativeCheck = path.relative(this.baseDir, fullPath);

    if (
      !relativeCheck ||
      relativeCheck.startsWith('..') ||
      path.isAbsolute(relativeCheck) ||
      !fullPath.startsWith(this.baseDir + path.sep)
    ) {
      throw new BadRequestError('Invalid storage path detected', 'PATH_TRAVERSAL_BLOCKED');
    }

    return fullPath;
  }

  async saveUserPdf(userId: string, buffer: Buffer): Promise<string> {
    assertPdfMagicBytes(buffer);

    const safeUserSegment = userId.replace(/[^a-zA-Z0-9-]/g, '');
    if (!safeUserSegment || safeUserSegment.length < 8) {
      throw new BadRequestError('Invalid user identifier for file storage');
    }

    const serverFilename = `${crypto.randomUUID()}.pdf`;
    const relativePath = path.join(safeUserSegment, serverFilename);
    const fullPath = this.resolveSafePath(relativePath);

    await fs.mkdir(path.dirname(fullPath), { recursive: true, mode: 0o700 });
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

  async getPendingDeletions(): Promise<PendingDeletionEntry[]> {
    try {
      const raw = await fs.readFile(this.pendingLogPath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as PendingDeletionEntry[]) : [];
    } catch {
      return [];
    }
  }

  private async writePendingDeletions(entries: PendingDeletionEntry[]): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true, mode: 0o700 });
    await fs.writeFile(this.pendingLogPath, JSON.stringify(entries, null, 2), { mode: 0o600 });
  }

  async recordFailedDeletion(storagePath: string, errorMessage: string): Promise<void> {
    const entries = await this.getPendingDeletions();
    const existing = entries.find((e) => e.storagePath === storagePath);
    if (existing) {
      existing.attempts += 1;
      existing.lastError = errorMessage;
      existing.failedAt = new Date().toISOString();
    } else {
      entries.push({
        storagePath,
        failedAt: new Date().toISOString(),
        attempts: 1,
        lastError: errorMessage,
      });
    }
    await this.writePendingDeletions(entries);
  }

  async retryPendingDeletions(): Promise<{
    retried: number;
    succeeded: number;
    remaining: number;
  }> {
    const entries = await this.getPendingDeletions();
    if (entries.length === 0) {
      return { retried: 0, succeeded: 0, remaining: 0 };
    }

    const stillPending: PendingDeletionEntry[] = [];
    let succeeded = 0;

    for (const entry of entries) {
      try {
        await this.deleteUserPdf(entry.storagePath);
        succeeded++;
      } catch (err) {
        logger.warn('Pending storage deletion retry failed', {
          storagePath: entry.storagePath,
          attempts: entry.attempts + 1,
        });
        stillPending.push({
          ...entry,
          attempts: entry.attempts + 1,
          failedAt: new Date().toISOString(),
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
    }

    await this.writePendingDeletions(stillPending);
    return {
      retried: entries.length,
      succeeded,
      remaining: stillPending.length,
    };
  }
}
