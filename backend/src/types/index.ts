export type DocumentStatus = 'UPLOADED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
export type MessageRole = 'USER' | 'ASSISTANT';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface DocumentRecord {
  id: string;
  userId: string;
  logicalDocumentId: string;
  filename: string;
  version: number;
  isActive: boolean;
  status: DocumentStatus;
  errorMessage: string | null;
  pageCount: number | null;
  chunkCount: number;
  storagePath: string;
  fileSize: number;
  mimeType: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicDocument {
  id: string;
  logicalDocumentId: string;
  filename: string;
  version: number;
  isActive: boolean;
  status: DocumentStatus;
  errorMessage: string | null;
  pageCount: number | null;
  chunkCount: number;
  fileSize: number;
  mimeType: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunkInput {
  userId: string;
  documentId: string;
  documentVersion: number;
  pageNumber: number;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  embedding: number[];
}

export interface RetrievedChunk {
  id: string;
  documentId: string;
  logicalDocumentId: string;
  filename: string;
  documentVersion: number;
  pageNumber: number;
  chunkIndex: number;
  content: string;
  similarity: number;
}

export interface Citation {
  sourceIndex: number;
  chunkId: string;
  documentId: string;
  filename: string;
  documentVersion: number;
  pageNumber: number;
  excerpt: string;
  similarity: number;
}

export interface ConversationRecord {
  id: string;
  userId: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChatMessageRecord {
  id: string;
  conversationId: string;
  userId: string;
  role: MessageRole;
  content: string;
  citations: Citation[];
  createdAt: Date;
}

export interface DocumentStats {
  total: number;
  completed: number;
  processing: number;
  failed: number;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function toSafeUser(user: UserRecord): SafeUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function toPublicDocument(doc: DocumentRecord): PublicDocument {
  return {
    id: doc.id,
    logicalDocumentId: doc.logicalDocumentId,
    filename: doc.filename,
    version: doc.version,
    isActive: doc.isActive,
    status: doc.status,
    errorMessage: doc.errorMessage,
    pageCount: doc.pageCount,
    chunkCount: doc.chunkCount,
    fileSize: doc.fileSize,
    mimeType: doc.mimeType,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}
