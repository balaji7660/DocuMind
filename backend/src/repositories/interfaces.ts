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
} from '../types/index.js';
import type { ListDocumentsQuery } from '../validators/document.validator.js';

export interface UserRepository {
  create(data: { name: string; email: string; passwordHash: string }): Promise<UserRecord>;
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  updateName(id: string, name: string): Promise<UserRecord | null>;
  updatePasswordHash(id: string, passwordHash: string): Promise<UserRecord | null>;
}

export interface CreateDocumentInput {
  userId: string;
  logicalDocumentId: string;
  filename: string;
  version: number;
  isActive: boolean;
  status: DocumentStatus;
  storagePath: string;
  fileSize: number;
  mimeType: string;
}

export interface DocumentRepository {
  create(data: CreateDocumentInput): Promise<DocumentRecord>;
  /**
   * Serializes version creation for a logical document, rejecting duplicate
   * simultaneous in-flight replacements (UPLOADED/PROCESSING) with 409 Conflict
   * and atomically allocating MAX(version) + 1.
   */
  createNextVersionAtomically(
    data: Omit<CreateDocumentInput, 'version' | 'isActive'>
  ): Promise<DocumentRecord>;
  findByIdForUser(id: string, userId: string): Promise<DocumentRecord | null>;
  findByLogicalIdForUser(logicalDocumentId: string, userId: string): Promise<DocumentRecord[]>;
  /**
   * Finds an existing logical document for this user with a case-insensitive exact
   * filename match, preferring the active completed version (or latest version).
   */
  findExistingByFilenameForUser(filename: string, userId: string): Promise<DocumentRecord | null>;
  getLatestVersionNumber(logicalDocumentId: string, userId: string): Promise<number>;
  listForUser(
    userId: string,
    query: ListDocumentsQuery
  ): Promise<{ documents: DocumentRecord[]; total: number }>;
  getStatsForUser(userId: string): Promise<DocumentStats>;
  updateStatus(
    id: string,
    userId: string,
    data: {
      status: DocumentStatus;
      errorMessage?: string | null;
      pageCount?: number | null;
      chunkCount?: number;
      isActive?: boolean;
    }
  ): Promise<DocumentRecord | null>;
  /**
   * Atomically activates a newly completed document version,
   * deactivates all prior versions of the same logical document,
   * and deletes obsolete chunks from older versions.
   */
  activateVersionAtomically(params: {
    documentId: string;
    logicalDocumentId: string;
    userId: string;
    pageCount: number;
    chunks: DocumentChunkInput[];
  }): Promise<DocumentRecord>;
  /**
   * Atomically deletes a logical document (all versions and chunks)
   * and returns the storage paths to be unlinked from private storage.
   */
  deleteLogicalDocumentForUser(
    logicalDocumentId: string,
    userId: string
  ): Promise<{ deletedCount: number; storagePaths: string[] }>;
}

export interface ChunkRepository {
  replaceChunksForDocument(documentId: string, chunks: DocumentChunkInput[]): Promise<void>;
  countByDocumentId(documentId: string): Promise<number>;
  searchSimilarChunks(params: {
    userId: string;
    queryEmbedding: number[];
    topK: number;
    similarityThreshold: number;
    documentIds?: string[];
  }): Promise<RetrievedChunk[]>;
}

export interface ConversationRepository {
  create(userId: string, title?: string): Promise<ConversationRecord>;
  listForUser(userId: string): Promise<ConversationRecord[]>;
  findByIdForUser(id: string, userId: string): Promise<ConversationRecord | null>;
  updateTitle(id: string, userId: string, title: string): Promise<ConversationRecord | null>;
  deleteForUser(id: string, userId: string): Promise<boolean>;
  addMessage(data: {
    conversationId: string;
    userId: string;
    role: MessageRole;
    content: string;
    citations?: Citation[];
  }): Promise<ChatMessageRecord>;
  getMessages(conversationId: string, userId: string): Promise<ChatMessageRecord[]>;
}
