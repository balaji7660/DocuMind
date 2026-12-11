import crypto from 'node:crypto';
import type { DocumentRepository } from '../repositories/interfaces.js';
import {
  toPublicDocument,
  type DocumentChunkInput,
  type DocumentRecord,
  type DocumentStats,
  type PublicDocument,
} from '../types/index.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import {
  assertPdfMagicBytes,
  sanitizeDisplayFilename,
  type FileStorage,
} from '../utils/storage.js';
import type {
  ListDocumentsQuery,
  UploadDocumentOptions,
} from '../validators/document.validator.js';
import { chunkPdfPages } from './chunking.service.js';
import type { EmbeddingProvider } from './embedding.service.js';
import type { PdfExtractor } from './pdf.service.js';

export interface UploadFileInput {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export class DocumentService {
  constructor(
    private readonly documentRepo: DocumentRepository,
    private readonly storage: FileStorage,
    private readonly pdfExtractor: PdfExtractor,
    private readonly embeddingService: EmbeddingProvider,
    private readonly options?: { awaitProcessing?: boolean }
  ) {}

  async checkFilenameMatch(
    userId: string,
    rawFilename: string
  ): Promise<{
    exists: boolean;
    sanitizedFilename: string;
    existingDocument: PublicDocument | null;
  }> {
    const sanitizedFilename = sanitizeDisplayFilename(rawFilename);
    const existing = await this.documentRepo.findExistingByFilenameForUser(
      sanitizedFilename,
      userId
    );
    return {
      exists: Boolean(existing),
      sanitizedFilename,
      existingDocument: existing ? toPublicDocument(existing) : null,
    };
  }

  async uploadDocument(userId: string, file: UploadFileInput): Promise<PublicDocument> {
    const { document } = await this.uploadDocumentWithOptions(userId, file);
    return document;
  }

  async uploadDocumentWithOptions(
    userId: string,
    file: UploadFileInput,
    options?: Partial<UploadDocumentOptions>
  ): Promise<{
    document: PublicDocument;
    replacedExisting: boolean;
    duplicateOf: PublicDocument | null;
  }> {
    assertPdfMagicBytes(file.buffer);
    const filename = sanitizeDisplayFilename(file.originalname);

    if (options?.replaceDocumentId) {
      const target = await this.documentRepo.findByIdForUser(options.replaceDocumentId, userId);
      if (!target) {
        throw new NotFoundError('Document to replace was not found.');
      }
      const replaced = await this.uploadNewVersion(userId, target.id, file);
      return {
        document: replaced,
        replacedExisting: true,
        duplicateOf: toPublicDocument(target),
      };
    }

    const existingMatch = await this.documentRepo.findExistingByFilenameForUser(filename, userId);
    const onConflict = options?.onConflict ?? 'create_new';

    if (existingMatch && onConflict === 'reject') {
      const err = new ConflictError(
        `A document named "${existingMatch.filename}" already exists (v${existingMatch.version}). Confirm replacement to upload v${existingMatch.version + 1}.`,
        'DUPLICATE_DOCUMENT_FILENAME'
      );
      (err as { details?: unknown }).details = {
        existingDocument: toPublicDocument(existingMatch),
      };
      throw err;
    }

    if (existingMatch && onConflict === 'replace') {
      const replaced = await this.uploadNewVersion(userId, existingMatch.id, file);
      return {
        document: replaced,
        replacedExisting: true,
        duplicateOf: toPublicDocument(existingMatch),
      };
    }

    const storagePath = await this.storage.saveUserPdf(userId, file.buffer);
    const logicalDocumentId = crypto.randomUUID();

    const doc = await this.documentRepo.create({
      userId,
      logicalDocumentId,
      filename,
      version: 1,
      isActive: false,
      status: 'UPLOADED',
      storagePath,
      fileSize: file.size,
      mimeType: 'application/pdf',
    });

    if (this.options?.awaitProcessing) {
      const processed = await this.processDocument(doc.id, userId);
      return {
        document: toPublicDocument(processed),
        replacedExisting: false,
        duplicateOf: existingMatch ? toPublicDocument(existingMatch) : null,
      };
    }

    // Trigger asynchronous processing pipeline without blocking HTTP response
    void this.processDocument(doc.id, userId).catch((err) => {
      logger.error('Background document processing crashed', {
        documentId: doc.id,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    return {
      document: toPublicDocument(doc),
      replacedExisting: false,
      duplicateOf: existingMatch ? toPublicDocument(existingMatch) : null,
    };
  }

  async uploadNewVersion(
    userId: string,
    existingDocumentId: string,
    file: UploadFileInput
  ): Promise<PublicDocument> {
    const existing = await this.documentRepo.findByIdForUser(existingDocumentId, userId);
    if (!existing) {
      throw new NotFoundError('Document not found.');
    }

    assertPdfMagicBytes(file.buffer);
    const filename = sanitizeDisplayFilename(file.originalname);
    const storagePath = await this.storage.saveUserPdf(userId, file.buffer);

    let newVersionDoc: DocumentRecord;
    try {
      newVersionDoc = await this.documentRepo.createNextVersionAtomically({
        userId,
        logicalDocumentId: existing.logicalDocumentId,
        filename,
        status: 'UPLOADED',
        storagePath,
        fileSize: file.size,
        mimeType: 'application/pdf',
      });
    } catch (error) {
      // Remove the saved PDF file if atomic version creation rejected (e.g. concurrent replacement)
      await this.storage.deleteUserPdf(storagePath).catch(() => undefined);
      throw error;
    }

    if (this.options?.awaitProcessing) {
      const processed = await this.processDocument(newVersionDoc.id, userId);
      return toPublicDocument(processed);
    }

    void this.processDocument(newVersionDoc.id, userId).catch((err) => {
      logger.error('Background document version processing crashed', {
        documentId: newVersionDoc.id,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    return toPublicDocument(newVersionDoc);
  }

  async retryProcessing(userId: string, documentId: string): Promise<PublicDocument> {
    const doc = await this.documentRepo.findByIdForUser(documentId, userId);
    if (!doc) {
      throw new NotFoundError('Document not found.');
    }
    if (doc.status !== 'FAILED' && doc.status !== 'UPLOADED') {
      throw new BadRequestError(
        `Cannot retry processing for a document with status ${doc.status}.`,
        'INVALID_RETRY_STATE'
      );
    }

    const siblings = await this.documentRepo.findByLogicalIdForUser(doc.logicalDocumentId, userId);
    const newerActive = siblings.find(
      (s) => s.id !== doc.id && s.version > doc.version && s.isActive && s.status === 'COMPLETED'
    );
    if (newerActive) {
      throw new ConflictError(
        `Cannot retry v${doc.version} because newer version v${newerActive.version} is already active.`,
        'SUPERSEDED_VERSION'
      );
    }

    const otherInFlight = siblings.find(
      (s) => s.id !== doc.id && (s.status === 'UPLOADED' || s.status === 'PROCESSING')
    );
    if (otherInFlight) {
      throw new ConflictError(
        `Version v${otherInFlight.version} is currently being processed. Please wait for it to finish.`,
        'REPLACEMENT_IN_PROGRESS'
      );
    }

    await this.documentRepo.updateStatus(doc.id, userId, {
      status: 'UPLOADED',
      errorMessage: null,
    });

    if (this.options?.awaitProcessing) {
      const processed = await this.processDocument(doc.id, userId);
      return toPublicDocument(processed);
    }

    void this.processDocument(doc.id, userId).catch((err) => {
      logger.error('Background retry processing crashed', {
        documentId: doc.id,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    const refreshed = await this.documentRepo.findByIdForUser(doc.id, userId);
    return toPublicDocument(refreshed ?? doc);
  }

  /**
   * Executes the full 10-step PDF ingestion pipeline:
   * Load PDF -> Validate -> Extract page text -> Chunk with overlap ->
   * Generate Gemini embeddings -> Atomically store chunks & activate version.
   *
   * On any failure, marks ONLY this version FAILED without corrupting any previous active version.
   */
  async processDocument(documentId: string, userId: string): Promise<DocumentRecord> {
    const doc = await this.documentRepo.findByIdForUser(documentId, userId);
    if (!doc) {
      throw new NotFoundError('Document not found for processing.');
    }

    await this.documentRepo.updateStatus(doc.id, userId, {
      status: 'PROCESSING',
      errorMessage: null,
    });

    try {
      const pdfBuffer = await this.storage.readUserPdf(doc.storagePath);
      const extraction = await this.pdfExtractor.extract(pdfBuffer);
      const chunks = chunkPdfPages(extraction.pages);

      if (chunks.length === 0) {
        throw new BadRequestError(
          'Document contains no usable text chunks after extraction.',
          'NO_CHUNKS_EXTRACTED'
        );
      }

      const embeddings = await this.embeddingService.embedBatch(
        chunks.map((c) => c.content),
        'RETRIEVAL_DOCUMENT'
      );

      const chunkInputs: DocumentChunkInput[] = chunks.map((chunk, idx) => ({
        userId: doc.userId,
        documentId: doc.id,
        documentVersion: doc.version,
        pageNumber: chunk.pageNumber,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        tokenCount: chunk.tokenCount,
        embedding: embeddings[idx],
      }));

      // Atomically persist chunks, activate this version, deactivate & prune obsolete versions
      const completedDoc = await this.documentRepo.activateVersionAtomically({
        documentId: doc.id,
        logicalDocumentId: doc.logicalDocumentId,
        userId: doc.userId,
        pageCount: extraction.pageCount,
        chunks: chunkInputs,
      });

      logger.info('Document processed successfully', {
        documentId: doc.id,
        version: doc.version,
        pages: extraction.pageCount,
        chunks: chunkInputs.length,
      });

      return completedDoc;
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'An unexpected error occurred while processing this PDF.';

      logger.warn('Document processing failed', {
        documentId: doc.id,
        version: doc.version,
        error: errorMessage,
      });

      const failedDoc = await this.documentRepo.updateStatus(doc.id, userId, {
        status: 'FAILED',
        isActive: false,
        errorMessage,
      });

      return failedDoc ?? { ...doc, status: 'FAILED', isActive: false, errorMessage };
    }
  }

  async listDocuments(
    userId: string,
    query: ListDocumentsQuery
  ): Promise<{
    documents: PublicDocument[];
    stats: DocumentStats;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const [{ documents, total }, stats] = await Promise.all([
      this.documentRepo.listForUser(userId, query),
      this.documentRepo.getStatsForUser(userId),
    ]);

    return {
      documents: documents.map(toPublicDocument),
      stats,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getDocument(
    userId: string,
    documentId: string
  ): Promise<{ document: PublicDocument; versions: PublicDocument[] }> {
    const doc = await this.documentRepo.findByIdForUser(documentId, userId);
    if (!doc) {
      throw new NotFoundError('Document not found.');
    }

    const versions = await this.documentRepo.findByLogicalIdForUser(
      doc.logicalDocumentId,
      userId
    );

    return {
      document: toPublicDocument(doc),
      versions: versions.map(toPublicDocument),
    };
  }

  async getDocumentVersions(userId: string, documentId: string): Promise<PublicDocument[]> {
    const doc = await this.documentRepo.findByIdForUser(documentId, userId);
    if (!doc) {
      throw new NotFoundError('Document not found.');
    }

    const versions = await this.documentRepo.findByLogicalIdForUser(
      doc.logicalDocumentId,
      userId
    );
    return versions.map(toPublicDocument);
  }

  async getDocumentFile(
    userId: string,
    documentId: string
  ): Promise<{ filename: string; mimeType: string; buffer: Buffer }> {
    const doc = await this.documentRepo.findByIdForUser(documentId, userId);
    if (!doc) {
      throw new NotFoundError('Document not found.');
    }

    try {
      const buffer = await this.storage.readUserPdf(doc.storagePath);
      return {
        filename: doc.filename,
        mimeType: doc.mimeType || 'application/pdf',
        buffer,
      };
    } catch {
      throw new NotFoundError('Stored PDF file could not be found.');
    }
  }

  async deleteDocument(
    userId: string,
    documentId: string
  ): Promise<{ deletedVersions: number; pendingStorageCleanup: number }> {
    const doc = await this.documentRepo.findByIdForUser(documentId, userId);
    if (!doc) {
      throw new NotFoundError('Document not found.');
    }

    // 1. Atomically remove chunks, embeddings, and all version records in a DB transaction
    // so the document can never be retrieved or downloaded again immediately.
    const { deletedCount, storagePaths } = await this.documentRepo.deleteLogicalDocumentForUser(
      doc.logicalDocumentId,
      userId
    );

    // 2. Delete every stored PDF version file from private storage;
    // on transient I/O failure, record to persistent cleanup queue for safe retry.
    let pendingStorageCleanup = 0;
    for (const storagePath of storagePaths) {
      try {
        await this.storage.deleteUserPdf(storagePath);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        pendingStorageCleanup++;
        logger.error('Failed to remove stored PDF file after DB deletion; queued for retry', {
          storagePath,
          error: message,
        });
        if (this.storage.recordFailedDeletion) {
          await this.storage.recordFailedDeletion(storagePath, message).catch(() => undefined);
        }
      }
    }

    // Opportunistically retry any previously failed deletions
    if (pendingStorageCleanup === 0 && this.storage.retryPendingDeletions) {
      await this.storage.retryPendingDeletions().catch(() => undefined);
    }

    return { deletedVersions: deletedCount, pendingStorageCleanup };
  }

  async retryPendingStorageCleanup(): Promise<{
    retried: number;
    succeeded: number;
    remaining: number;
  }> {
    if (!this.storage.retryPendingDeletions) {
      return { retried: 0, succeeded: 0, remaining: 0 };
    }
    return this.storage.retryPendingDeletions();
  }
}
