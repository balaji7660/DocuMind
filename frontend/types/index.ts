export type DocumentStatus = 'UPLOADED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
export type MessageRole = 'USER' | 'ASSISTANT';

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentItem {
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

export interface DocumentStats {
  total: number;
  completed: number;
  processing: number;
  failed: number;
}

export interface Citation {
  sourceIndex: number;
  chunkId?: string;
  documentId: string;
  filename: string;
  documentVersion: number;
  pageNumber: number;
  excerpt: string;
  similarity: number;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  userId: string;
  role: MessageRole;
  content: string;
  citations: Citation[];
  createdAt: string;
}

export interface DocumentListResponse {
  documents: DocumentItem[];
  stats: DocumentStats;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ChatAskResponse {
  conversation: Conversation;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  citations: Citation[];
}
