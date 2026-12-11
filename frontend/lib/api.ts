import type {
  ChatAskResponse,
  ChatMessage,
  Conversation,
  DocumentItem,
  DocumentListResponse,
  DocumentStatus,
  User,
} from '@/types';

// All browser API calls use relative same-origin `/api/...` paths so authentication
// cookies (`documind_session`, `documind_csrf`) remain strictly first-party (`SameSite=Lax`)
// and Next.js proxies `/api/:path*` server-side to `BACKEND_ORIGIN`.
const API_BASE = '';

let inMemoryCsrfToken: string | null = null;

function readCsrfFromCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)documind_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken || readCsrfFromCookie();
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, string[]>;

  constructor(
    message: string,
    status: number,
    code = 'API_ERROR',
    details?: Record<string, string[]>
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function ensureCsrfToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh) {
    const existing = getCsrfToken();
    if (existing) return existing;
  } else {
    setCsrfToken(null);
  }
  try {
    const res = await fetch(`${API_BASE}/api/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    if (res.ok) {
      const data = (await res.json()) as { csrfToken?: string };
      if (data.csrfToken) {
        setCsrfToken(data.csrfToken);
        return data.csrfToken;
      }
    }
  } catch {
    // Ignore and allow caller to handle network error
  }
  return null;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  allowCsrfRetry = true
): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers);

  if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = await ensureCsrfToken();
    if (csrf) {
      headers.set('X-CSRF-Token', csrf);
    }
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(
      'Unable to connect to the DocuMind API server. Please ensure the backend service is running and try again.',
      0,
      'NETWORK_ERROR'
    );
  }

  const headerCsrf = response.headers.get('X-CSRF-Token');
  if (headerCsrf) {
    setCsrfToken(headerCsrf);
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const errPayload = data?.error;

    // Auto-refresh CSRF cookie once if a stale token caused 403 CSRF_INVALID
    if (
      response.status === 403 &&
      errPayload?.code === 'CSRF_INVALID' &&
      allowCsrfRetry &&
      !['GET', 'HEAD', 'OPTIONS'].includes(method)
    ) {
      await ensureCsrfToken(true);
      return request<T>(path, init, false);
    }

    throw new ApiError(
      errPayload?.message || `Request failed with status ${response.status}`,
      response.status,
      errPayload?.code || 'REQUEST_FAILED',
      errPayload?.details
    );
  }

  if (data && typeof data === 'object' && 'csrfToken' in data && typeof data.csrfToken === 'string') {
    setCsrfToken(data.csrfToken);
  }

  return data as T;
}

async function uploadWithProgress<T>(
  path: string,
  file: File,
  onProgress?: (percent: number) => void,
  allowCsrfRetry = true
): Promise<T> {
  const csrf = await ensureCsrfToken();

  const attempt = (): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}${path}`, true);
      xhr.withCredentials = true;

      if (csrf) {
        xhr.setRequestHeader('X-CSRF-Token', csrf);
      }

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
          onProgress(pct);
        }
      };

      xhr.onload = () => {
        const headerCsrf = xhr.getResponseHeader('X-CSRF-Token');
        if (headerCsrf) {
          setCsrfToken(headerCsrf);
        }

        let parsed: unknown = null;
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch {
          parsed = null;
        }

        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as T);
        } else {
          const errObj = (parsed as { error?: { message?: string; code?: string } })?.error;
          reject(
            new ApiError(
              errObj?.message || `Upload failed with status ${xhr.status}`,
              xhr.status,
              errObj?.code || 'UPLOAD_FAILED'
            )
          );
        }
      };

      xhr.onerror = () => {
        reject(new ApiError('Network error while uploading PDF. Please check your connection.', 0, 'NETWORK_ERROR'));
      };

      const formData = new FormData();
      formData.append('file', file);
      xhr.send(formData);
    });

  try {
    return await attempt();
  } catch (err) {
    if (err instanceof ApiError && err.status === 403 && err.code === 'CSRF_INVALID' && allowCsrfRetry) {
      await ensureCsrfToken(true);
      return uploadWithProgress<T>(path, file, onProgress, false);
    }
    throw err;
  }
}

export interface HealthStatus {
  status: 'ok' | 'degraded';
  timestamp: string;
  services: {
    database: 'connected' | 'disconnected';
    pgvector: 'enabled' | 'missing';
    geminiConfigured: boolean;
  };
}

export const api = {
  health: {
    check: async (): Promise<HealthStatus | null> => {
      try {
        const res = await fetch(`${API_BASE}/api/health`, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) return null;
        return (await res.json()) as HealthStatus;
      } catch {
        return null;
      }
    },
  },

  auth: {
    register: (payload: { name?: string; email: string; password: string }) =>
      request<{ user: User; csrfToken: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    login: (payload: { email: string; password: string }) =>
      request<{ user: User; csrfToken: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    logout: () =>
      request<{ message: string }>('/api/auth/logout', {
        method: 'POST',
      }),
    me: () => request<{ user: User; csrfToken: string }>('/api/auth/me'),
    updateProfile: (payload: { name: string }) =>
      request<{ user: User }>('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    changePassword: (payload: { currentPassword: string; newPassword: string }) =>
      request<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  documents: {
    list: (params?: {
      search?: string;
      status?: DocumentStatus | '';
      sortBy?: 'createdAt' | 'filename' | 'fileSize' | 'version';
      sortOrder?: 'asc' | 'desc';
      includeInactive?: boolean;
      page?: number;
      limit?: number;
    }) => {
      const sp = new URLSearchParams();
      if (params?.search) sp.set('search', params.search);
      if (params?.status) sp.set('status', params.status);
      if (params?.sortBy) sp.set('sortBy', params.sortBy);
      if (params?.sortOrder) sp.set('sortOrder', params.sortOrder);
      if (params?.includeInactive) sp.set('includeInactive', 'true');
      if (params?.page) sp.set('page', String(params.page));
      if (params?.limit) sp.set('limit', String(params.limit));
      const qs = sp.toString();
      return request<DocumentListResponse>(`/api/documents${qs ? `?${qs}` : ''}`);
    },
    getById: (id: string) =>
      request<{ document: DocumentItem; versions: DocumentItem[] }>(`/api/documents/${id}`),
    getFileUrl: (id: string) => `${API_BASE}/api/documents/${id}/file`,
    fetchFileBuffer: async (id: string): Promise<ArrayBuffer> => {
      let response: Response;
      try {
        response = await fetch(`${API_BASE}/api/documents/${id}/file`, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
      } catch {
        throw new ApiError(
          'Unable to connect to the DocuMind API server to load this PDF.',
          0,
          'NETWORK_ERROR'
        );
      }

      if (!response.ok) {
        const contentType = response.headers.get('content-type') || '';
        const data = contentType.includes('application/json') ? await response.json() : null;
        throw new ApiError(
          data?.error?.message || `Failed to load PDF preview (${response.status}).`,
          response.status,
          data?.error?.code || 'PDF_PREVIEW_FAILED'
        );
      }

      return response.arrayBuffer();
    },
    checkFilename: (filename: string) =>
      request<{
        exists: boolean;
        sanitizedFilename: string;
        existingDocument: DocumentItem | null;
      }>(`/api/documents/check-filename?filename=${encodeURIComponent(filename)}`),
    getVersions: (id: string) =>
      request<{ versions: DocumentItem[] }>(`/api/documents/${id}/versions`),
    upload: (file: File, onProgress?: (percent: number) => void) =>
      uploadWithProgress<{
        document: DocumentItem;
        replacedExisting?: boolean;
        duplicateOf?: DocumentItem | null;
      }>('/api/documents/upload', file, onProgress),
    replace: (documentId: string, file: File, onProgress?: (percent: number) => void) =>
      uploadWithProgress<{ document: DocumentItem }>(
        `/api/documents/${documentId}/replace`,
        file,
        onProgress
      ),
    uploadVersion: (documentId: string, file: File, onProgress?: (percent: number) => void) =>
      uploadWithProgress<{ document: DocumentItem }>(
        `/api/documents/${documentId}/versions`,
        file,
        onProgress
      ),
    retry: (id: string) =>
      request<{ document: DocumentItem }>(`/api/documents/${id}/retry`, {
        method: 'POST',
      }),
    delete: (id: string) =>
      request<{ message: string; deletedVersions: number }>(`/api/documents/${id}`, {
        method: 'DELETE',
      }),
  },

  chat: {
    ask: (payload: { question: string; conversationId?: string; documentIds?: string[] }) =>
      request<ChatAskResponse>('/api/chat', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    listConversations: () => request<{ conversations: Conversation[] }>('/api/conversations'),
    createConversation: (title?: string) =>
      request<{ conversation: Conversation }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify(title ? { title } : {}),
      }),
    getConversation: (id: string) =>
      request<{ conversation: Conversation; messages: ChatMessage[] }>(`/api/conversations/${id}`),
    renameConversation: (id: string, title: string) =>
      request<{ conversation: Conversation }>(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      }),
    deleteConversation: (id: string) =>
      request<{ message: string }>(`/api/conversations/${id}`, {
        method: 'DELETE',
      }),
  },
};
