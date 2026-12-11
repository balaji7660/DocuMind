import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import type {
  ChunkRepository,
  ConversationRepository,
  CreateDocumentInput,
  DocumentRepository,
  UserRepository,
} from '../../src/repositories/interfaces.js';
import type { EmbeddingProvider } from '../../src/services/embedding.service.js';
import type { GenerateAnswerParams, TextGenerationProvider } from '../../src/services/gemini.service.js';
import type {
  ChatMessageRecord,
  Citation,
  ConversationRecord,
  DocumentChunkInput,
  DocumentRecord,
  DocumentStats,
  DocumentStatus,
  MessageRole,
  RetrievedChunk,
  UserRecord,
} from '../../src/types/index.js';
import { ConflictError, NotFoundError } from '../../src/utils/errors.js';
import { LocalPrivateFileStorage } from '../../src/utils/storage.js';
import type { ListDocumentsQuery } from '../../src/validators/document.validator.js';

interface StoredChunk extends DocumentChunkInput {
  id: string;
  createdAt: Date;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Deterministic hashed bag-of-words embedding provider for offline unit/integration tests.
 * Produces real normalized 768-dim vectors where semantically overlapping text achieves high cosine similarity.
 */
const TEST_STOP_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'of', 'to', 'in', 'for', 'on', 'at',
  'by', 'with', 'about', 'as', 'into', 'from', 'or', 'and', 'an', 'it', 'its', 'this', 'that',
  'these', 'those', 'what', 'which', 'who', 'whom', 'when', 'where', 'why', 'how', 'does', 'do',
  'did', 'can', 'could', 'may', 'might', 'must', 'should', 'would', 'will', 'all', 'any', 'each',
]);

export class DeterministicTestEmbeddingService implements EmbeddingProvider {
  public readonly dims = 768;

  private vectorize(text: string): number[] {
    const vec = new Array<number>(this.dims).fill(0);
    const tokens = text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !TEST_STOP_WORDS.has(t))
      .map((t) => {
        if (t.length > 4 && t.endsWith('ies')) return `${t.slice(0, -3)}y`;
        if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
        return t;
      });

    const counts = new Map<string, number>();
    for (const token of tokens) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }

    // Signed feature hashing (CountSketch) with sublinear TF prevents hash-collision false positives
    for (const [token, count] of counts.entries()) {
      const weight = 1 + Math.log(count);
      let h1 = 2166136261;
      let h2 = 33554467;
      for (let i = 0; i < token.length; i++) {
        const ch = token.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 16777619);
        h2 = Math.imul(h2 ^ (ch + 31), 2654435761);
      }
      const idx1 = Math.abs(h1) % this.dims;
      const sign1 = (h2 & 1) === 0 ? 1 : -1;
      const idx2 = Math.abs(h2 >>> 1) % this.dims;
      const sign2 = (h1 & 1) === 0 ? 1 : -1;
      vec[idx1] += sign1 * weight;
      vec[idx2] += sign2 * weight * 0.75;
    }

    let normSq = 0;
    for (const v of vec) normSq += v * v;
    const norm = Math.sqrt(normSq);
    if (norm > 0) {
      for (let i = 0; i < vec.length; i++) vec[i] /= norm;
    }
    return vec;
  }

  async embedText(text: string): Promise<number[]> {
    return this.vectorize(text);
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.vectorize(t));
  }
}

/**
 * Grounded test Gemini provider that inspects the exact <DOCUMENT_EXCERPT> prompt
 * produced by RagService and returns a grounded answer citing [Source 1].
 */
export class TestGeminiService implements TextGenerationProvider {
  public lastParams: GenerateAnswerParams | null = null;

  async generateGroundedAnswer(params: GenerateAnswerParams): Promise<string> {
    this.lastParams = params;
    const excerptMatch = params.userPrompt.match(
      /<DOCUMENT_EXCERPT id="1"[^>]*>\n([\s\S]*?)\n<\/DOCUMENT_EXCERPT>/
    );
    const firstExcerpt = excerptMatch?.[1]?.trim() ?? '';
    return `Based on the retrieved document evidence: ${firstExcerpt.slice(0, 220)} [Source 1].`;
  }
}

export class InMemoryTestDatabase {
  users = new Map<string, UserRecord>();
  documents = new Map<string, DocumentRecord>();
  chunks = new Map<string, StoredChunk>();
  conversations = new Map<string, ConversationRecord>();
  messages = new Map<string, ChatMessageRecord>();
  private versionLocks = new Map<string, Promise<void>>();

  private async withLogicalLock<T>(logicalDocumentId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.versionLocks.get(logicalDocumentId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.versionLocks.set(
      logicalDocumentId,
      prev.then(() => gate)
    );
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  userRepo: UserRepository = {
    create: async (data) => {
      const now = new Date();
      const record: UserRecord = {
        id: crypto.randomUUID(),
        name: data.name,
        email: data.email.toLowerCase(),
        passwordHash: data.passwordHash,
        createdAt: now,
        updatedAt: now,
      };
      this.users.set(record.id, record);
      return record;
    },
    findByEmail: async (email) => {
      const normalized = email.toLowerCase();
      for (const u of this.users.values()) {
        if (u.email === normalized) return u;
      }
      return null;
    },
    findById: async (id) => this.users.get(id) ?? null,
    updateName: async (id, name) => {
      const existing = this.users.get(id);
      if (!existing) return null;
      const updated = { ...existing, name, updatedAt: new Date() };
      this.users.set(id, updated);
      return updated;
    },
    updatePasswordHash: async (id, passwordHash) => {
      const existing = this.users.get(id);
      if (!existing) return null;
      const updated = { ...existing, passwordHash, updatedAt: new Date() };
      this.users.set(id, updated);
      return updated;
    },
  };

  documentRepo: DocumentRepository = {
    create: async (data: CreateDocumentInput) => {
      const now = new Date();
      const rec: DocumentRecord = {
        id: crypto.randomUUID(),
        userId: data.userId,
        logicalDocumentId: data.logicalDocumentId,
        filename: data.filename,
        version: data.version,
        isActive: data.isActive,
        status: data.status,
        errorMessage: null,
        pageCount: null,
        chunkCount: 0,
        storagePath: data.storagePath,
        fileSize: data.fileSize,
        mimeType: data.mimeType,
        createdAt: now,
        updatedAt: now,
      };
      this.documents.set(rec.id, rec);
      return rec;
    },
    createNextVersionAtomically: async (data) => {
      return this.withLogicalLock(data.logicalDocumentId, async () => {
        for (const d of this.documents.values()) {
          if (
            d.logicalDocumentId === data.logicalDocumentId &&
            d.userId === data.userId &&
            (d.status === 'UPLOADED' || d.status === 'PROCESSING')
          ) {
            throw new ConflictError(
              `Version v${d.version} of this document is currently being processed. Please wait for it to finish before uploading another replacement.`,
              'REPLACEMENT_IN_PROGRESS'
            );
          }
        }
        let max = 0;
        for (const d of this.documents.values()) {
          if (d.logicalDocumentId === data.logicalDocumentId && d.userId === data.userId && d.version > max) {
            max = d.version;
          }
        }
        const now = new Date();
        const rec: DocumentRecord = {
          id: crypto.randomUUID(),
          userId: data.userId,
          logicalDocumentId: data.logicalDocumentId,
          filename: data.filename,
          version: max + 1,
          isActive: false,
          status: data.status,
          errorMessage: null,
          pageCount: null,
          chunkCount: 0,
          storagePath: data.storagePath,
          fileSize: data.fileSize,
          mimeType: data.mimeType,
          createdAt: now,
          updatedAt: now,
        };
        this.documents.set(rec.id, rec);
        return rec;
      });
    },
    findByIdForUser: async (id, userId) => {
      const doc = this.documents.get(id);
      return doc && doc.userId === userId ? doc : null;
    },
    findByLogicalIdForUser: async (logicalDocumentId, userId) => {
      return Array.from(this.documents.values())
        .filter((d) => d.logicalDocumentId === logicalDocumentId && d.userId === userId)
        .sort((a, b) => b.version - a.version);
    },
    findExistingByFilenameForUser: async (filename, userId) => {
      const target = filename.toLowerCase();
      const matches = Array.from(this.documents.values())
        .filter((d) => d.userId === userId && d.filename.toLowerCase() === target)
        .sort((a, b) => {
          if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
          if (a.version !== b.version) return b.version - a.version;
          return b.createdAt.getTime() - a.createdAt.getTime();
        });
      return matches[0] ?? null;
    },
    getLatestVersionNumber: async (logicalDocumentId, userId) => {
      let max = 0;
      for (const d of this.documents.values()) {
        if (d.logicalDocumentId === logicalDocumentId && d.userId === userId && d.version > max) {
          max = d.version;
        }
      }
      return max;
    },
    listForUser: async (userId: string, query: ListDocumentsQuery) => {
      let items = Array.from(this.documents.values()).filter((d) => d.userId === userId);
      if (query.status) items = items.filter((d) => d.status === query.status);
      if (query.search) {
        const s = query.search.toLowerCase();
        items = items.filter((d) => d.filename.toLowerCase().includes(s));
      }

      if (!query.includeInactive) {
        items.sort((a, b) => b.version - a.version);
        const byLogical = new Map<string, DocumentRecord>();
        for (const doc of items) {
          const existing = byLogical.get(doc.logicalDocumentId);
          if (!existing) {
            byLogical.set(doc.logicalDocumentId, doc);
          } else if (doc.isActive && !existing.isActive && query.status !== 'FAILED' && existing.status === 'FAILED') {
            byLogical.set(doc.logicalDocumentId, doc);
          }
        }
        items = Array.from(byLogical.values());
      }

      items.sort((a, b) => {
        const dir = query.sortOrder === 'asc' ? 1 : -1;
        switch (query.sortBy) {
          case 'filename':
            return a.filename.localeCompare(b.filename) * dir;
          case 'fileSize':
            return (a.fileSize - b.fileSize) * dir;
          case 'version':
            return (a.version - b.version) * dir;
          default:
            return (a.createdAt.getTime() - b.createdAt.getTime()) * dir;
        }
      });

      const total = items.length;
      const start = (query.page - 1) * query.limit;
      return { documents: items.slice(start, start + query.limit), total };
    },
    getStatsForUser: async (userId: string): Promise<DocumentStats> => {
      const docs = Array.from(this.documents.values())
        .filter((d) => d.userId === userId)
        .sort((a, b) => b.version - a.version);
      const map = new Map<string, { isActive: boolean; status: DocumentStatus }>();
      for (const d of docs) {
        const prev = map.get(d.logicalDocumentId);
        if (!prev) map.set(d.logicalDocumentId, { isActive: d.isActive, status: d.status });
        else if (d.isActive && !prev.isActive && prev.status === 'FAILED') {
          map.set(d.logicalDocumentId, { isActive: d.isActive, status: d.status });
        }
      }
      let completed = 0;
      let processing = 0;
      let failed = 0;
      for (const v of map.values()) {
        if (v.status === 'COMPLETED') completed++;
        else if (v.status === 'FAILED') failed++;
        else processing++;
      }
      return { total: map.size, completed, processing, failed };
    },
    updateStatus: async (id, userId, data) => {
      const doc = this.documents.get(id);
      if (!doc || doc.userId !== userId) return null;
      const updated: DocumentRecord = {
        ...doc,
        status: data.status,
        errorMessage: data.errorMessage !== undefined ? data.errorMessage : doc.errorMessage,
        pageCount: data.pageCount !== undefined ? data.pageCount : doc.pageCount,
        chunkCount: data.chunkCount !== undefined ? data.chunkCount : doc.chunkCount,
        isActive: data.isActive !== undefined ? data.isActive : doc.isActive,
        updatedAt: new Date(),
      };
      this.documents.set(id, updated);
      return updated;
    },
    activateVersionAtomically: async (params) => {
      return this.withLogicalLock(params.logicalDocumentId, async () => {
        const doc = this.documents.get(params.documentId);
        if (!doc || doc.userId !== params.userId) {
          throw new NotFoundError('Document not found');
        }

        for (const d of this.documents.values()) {
          if (
            d.logicalDocumentId === params.logicalDocumentId &&
            d.userId === params.userId &&
            d.isActive &&
            d.status === 'COMPLETED' &&
            d.version > doc.version
          ) {
            throw new ConflictError(
              `Cannot activate v${doc.version} because a newer version (v${d.version}) is already active.`,
              'STALE_VERSION_ACTIVATION'
            );
          }
        }

        // Remove existing chunks for target doc
        for (const [cid, c] of this.chunks.entries()) {
          if (c.documentId === params.documentId) this.chunks.delete(cid);
        }

        // Insert new chunks
        for (const chunk of params.chunks) {
          const id = crypto.randomUUID();
          this.chunks.set(id, { ...chunk, id, createdAt: new Date() });
        }

        // Deactivate older versions & prune their chunks
        for (const [did, d] of this.documents.entries()) {
          if (
            d.logicalDocumentId === params.logicalDocumentId &&
            d.userId === params.userId &&
            did !== params.documentId
          ) {
            this.documents.set(did, { ...d, isActive: false, chunkCount: 0, updatedAt: new Date() });
            for (const [cid, c] of this.chunks.entries()) {
              if (c.documentId === did) this.chunks.delete(cid);
            }
          }
        }

        const completed: DocumentRecord = {
          ...doc,
          status: 'COMPLETED',
          isActive: true,
          errorMessage: null,
          pageCount: params.pageCount,
          chunkCount: params.chunks.length,
          updatedAt: new Date(),
        };
        this.documents.set(params.documentId, completed);
        return completed;
      });
    },
    deleteLogicalDocumentForUser: async (logicalDocumentId, userId) => {
      const storagePaths: string[] = [];
      let deletedCount = 0;

      for (const [did, d] of Array.from(this.documents.entries())) {
        if (d.logicalDocumentId === logicalDocumentId && d.userId === userId) {
          storagePaths.push(d.storagePath);
          this.documents.delete(did);
          deletedCount++;
          for (const [cid, c] of Array.from(this.chunks.entries())) {
            if (c.documentId === did) this.chunks.delete(cid);
          }
        }
      }

      return { deletedCount, storagePaths };
    },
  };

  chunkRepo: ChunkRepository = {
    replaceChunksForDocument: async (documentId, chunks) => {
      for (const [cid, c] of Array.from(this.chunks.entries())) {
        if (c.documentId === documentId) this.chunks.delete(cid);
      }
      for (const chunk of chunks) {
        const id = crypto.randomUUID();
        this.chunks.set(id, { ...chunk, id, createdAt: new Date() });
      }
    },
    countByDocumentId: async (documentId) => {
      let count = 0;
      for (const c of this.chunks.values()) {
        if (c.documentId === documentId) count++;
      }
      return count;
    },
    searchSimilarChunks: async (params): Promise<RetrievedChunk[]> => {
      const matches: RetrievedChunk[] = [];
      for (const chunk of this.chunks.values()) {
        if (chunk.userId !== params.userId) continue;
        const doc = this.documents.get(chunk.documentId);
        if (
          !doc ||
          doc.userId !== params.userId ||
          !doc.isActive ||
          doc.status !== 'COMPLETED' ||
          chunk.documentVersion !== doc.version
        ) {
          continue;
        }
        if (
          params.documentIds &&
          params.documentIds.length > 0 &&
          !params.documentIds.includes(doc.id) &&
          !params.documentIds.includes(doc.logicalDocumentId)
        ) {
          continue;
        }

        const similarity = cosineSimilarity(params.queryEmbedding, chunk.embedding);
        if (similarity >= params.similarityThreshold) {
          matches.push({
            id: chunk.id,
            documentId: doc.id,
            logicalDocumentId: doc.logicalDocumentId,
            filename: doc.filename,
            documentVersion: chunk.documentVersion,
            pageNumber: chunk.pageNumber,
            chunkIndex: chunk.chunkIndex,
            content: chunk.content,
            similarity,
          });
        }
      }

      return matches.sort((a, b) => b.similarity - a.similarity).slice(0, params.topK);
    },
  };

  conversationRepo: ConversationRepository = {
    create: async (userId, title = 'New Conversation') => {
      const now = new Date();
      const conv: ConversationRecord = {
        id: crypto.randomUUID(),
        userId,
        title: title.slice(0, 200),
        createdAt: now,
        updatedAt: now,
      };
      this.conversations.set(conv.id, conv);
      return conv;
    },
    listForUser: async (userId) =>
      Array.from(this.conversations.values())
        .filter((c) => c.userId === userId)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()),
    findByIdForUser: async (id, userId) => {
      const c = this.conversations.get(id);
      return c && c.userId === userId ? c : null;
    },
    updateTitle: async (id, userId, title) => {
      const c = this.conversations.get(id);
      if (!c || c.userId !== userId) return null;
      const updated = { ...c, title, updatedAt: new Date() };
      this.conversations.set(id, updated);
      return updated;
    },
    deleteForUser: async (id, userId) => {
      const c = this.conversations.get(id);
      if (!c || c.userId !== userId) return false;
      this.conversations.delete(id);
      for (const [mid, m] of Array.from(this.messages.entries())) {
        if (m.conversationId === id) this.messages.delete(mid);
      }
      return true;
    },
    addMessage: async (data: {
      conversationId: string;
      userId: string;
      role: MessageRole;
      content: string;
      citations?: Citation[];
    }) => {
      const msg: ChatMessageRecord = {
        id: crypto.randomUUID(),
        conversationId: data.conversationId,
        userId: data.userId,
        role: data.role,
        content: data.content,
        citations: data.citations ?? [],
        createdAt: new Date(),
      };
      this.messages.set(msg.id, msg);
      const conv = this.conversations.get(data.conversationId);
      if (conv) {
        this.conversations.set(conv.id, { ...conv, updatedAt: new Date() });
      }
      return msg;
    },
    getMessages: async (conversationId, userId) =>
      Array.from(this.messages.values())
        .filter((m) => m.conversationId === conversationId && m.userId === userId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
  };
}

export async function createTestPdf(pages: string[]): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (const pageText of pages) {
    const page = pdfDoc.addPage([612, 792]);
    const lines = pageText.split('\n');
    let y = 740;
    for (const line of lines) {
      if (y < 50) break;
      page.drawText(line, { x: 50, y, size: 11, font });
      y -= 16;
    }
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export async function createEmptyTextPdf(): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([612, 792]);
  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export interface TestContext {
  app: Express;
  db: InMemoryTestDatabase;
  gemini: TestGeminiService;
  storageDir: string;
  cleanup: () => Promise<void>;
}

export async function createTestApp(): Promise<TestContext> {
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'documind-test-'));
  const db = new InMemoryTestDatabase();
  const gemini = new TestGeminiService();
  const storage = new LocalPrivateFileStorage(storageDir);
  const embeddingService = new DeterministicTestEmbeddingService();

  const app = createApp({
    userRepo: db.userRepo,
    documentRepo: db.documentRepo,
    chunkRepo: db.chunkRepo,
    conversationRepo: db.conversationRepo,
    storage,
    embeddingService,
    geminiService: gemini,
    healthCheck: async () => ({ connected: true, pgvectorEnabled: true }),
    awaitDocumentProcessing: true,
    ragSimilarityThreshold: 0.15,
  });

  return {
    app,
    db,
    gemini,
    storageDir,
    cleanup: async () => {
      await fs.rm(storageDir, { recursive: true, force: true });
    },
  };
}

export function extractCookies(setCookieHeaders: string[] | string | undefined): string {
  if (!setCookieHeaders) return '';
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  return list.map((c) => c.split(';')[0]).join('; ');
}

export function extractCsrfCookie(setCookieHeaders: string[] | string | undefined): string {
  if (!setCookieHeaders) return '';
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  for (const c of list) {
    const match = c.match(/^documind_csrf=([^;]+)/);
    if (match) return match[1];
  }
  return '';
}
