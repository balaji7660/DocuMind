'use client';

import {
  AlertCircle,
  BookOpen,
  Check,
  FileText,
  Loader2,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CitationCard } from '@/components/chat/CitationCard';
import { PdfPreviewModal, type PdfPreviewTarget } from '@/components/documents/PdfPreviewModal';
import { api, ApiError } from '@/lib/api';
import { formatTime } from '@/lib/format';
import type { ChatMessage, Citation, Conversation, DocumentItem } from '@/types';

const SUGGESTED_QUESTIONS = [
  'Summarize the key obligations and deadlines in my uploaded documents.',
  'What are the termination terms or cancellation notice periods?',
  'List any key financial figures, pricing tiers, or fees mentioned.',
  'Are there any compliance, privacy, or security requirements specified?',
];

export function ChatWorkspace() {
  const searchParams = useSearchParams();
  const initialDocParam = searchParams.get('doc');
  const initialConversationParam = searchParams.get('conversation');

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(
    initialDocParam ? [initialDocParam] : []
  );

  // Rename conversation inline state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  // Source panel & PDF preview state
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [showSourcesPanel, setShowSourcesPanel] = useState(true);
  const [mobilePanel, setMobilePanel] = useState<'none' | 'sidebar' | 'sources'>('none');
  const [previewTarget, setPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(true);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const selectConversation = useCallback(async (convId: string) => {
    setActiveConversationId(convId);
    setSelectedMessageId(null);
    setMobilePanel('none');
    setError(null);
    setLoadingMessages(true);
    try {
      const res = await api.chat.getConversation(convId);
      setMessages(res.messages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load conversation.');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const loadSidebarData = useCallback(async () => {
    try {
      const [convRes, docsRes, healthRes] = await Promise.all([
        api.chat.listConversations(),
        api.documents.list({ status: 'COMPLETED', limit: 100 }),
        api.health.check(),
      ]);
      setConversations(convRes.conversations);
      setDocuments(docsRes.documents);
      if (healthRes) {
        setGeminiConfigured(healthRes.services.geminiConfigured);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load workspace data.');
    } finally {
      setLoadingInitial(false);
    }
  }, []);

  useEffect(() => {
    void loadSidebarData();
  }, [loadSidebarData]);

  useEffect(() => {
    if (initialDocParam) {
      setSelectedDocIds((prev) =>
        prev.includes(initialDocParam) ? prev : [...prev, initialDocParam]
      );
    }
  }, [initialDocParam]);

  useEffect(() => {
    if (initialConversationParam) {
      void selectConversation(initialConversationParam);
    }
  }, [initialConversationParam, selectConversation]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // Active citations for the right-hand Source Panel (selected assistant message or latest cited answer)
  const activePanelCitations = useMemo<Citation[]>(() => {
    if (selectedMessageId) {
      const target = messages.find((m) => m.id === selectedMessageId);
      if (target && target.citations.length > 0) return target.citations;
    }
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'ASSISTANT' && messages[i].citations.length > 0) {
        return messages[i].citations;
      }
    }
    return [];
  }, [messages, selectedMessageId]);

  const handleOpenCitationPreview = useCallback((citation: Citation) => {
    setPreviewTarget({
      documentId: citation.documentId,
      filename: citation.filename,
      version: citation.documentVersion,
      initialPage: citation.pageNumber,
      highlightedExcerpt: citation.excerpt,
    });
  }, []);

  const handleNewChat = () => {
    setActiveConversationId(null);
    setMessages([]);
    setSelectedMessageId(null);
    setMobilePanel('none');
    setError(null);
  };

  const startRename = (e: React.MouseEvent, conv: Conversation) => {
    e.stopPropagation();
    setRenamingId(conv.id);
    setRenameValue(conv.title);
  };

  const submitRename = async (convId: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    setSavingRename(true);
    try {
      const res = await api.chat.renameConversation(convId, trimmed);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? res.conversation : c))
      );
      setRenamingId(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to rename conversation.');
    } finally {
      setSavingRename(false);
    }
  };

  const handleDeleteConversation = async (e: React.MouseEvent, convId: string) => {
    e.stopPropagation();
    try {
      await api.chat.deleteConversation(convId);
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConversationId === convId) {
        setActiveConversationId(null);
        setMessages([]);
        setSelectedMessageId(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete conversation.');
    }
  };

  const toggleDocumentSelection = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleSend = async (overrideQuestion?: string) => {
    const promptText = (overrideQuestion ?? question).trim();
    if (!promptText || sending) return;

    setError(null);
    setQuestion('');
    setSending(true);

    const tempUserMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      conversationId: activeConversationId ?? 'pending',
      userId: 'me',
      role: 'USER',
      content: promptText,
      citations: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);

    try {
      const res = await api.chat.ask({
        question: promptText,
        conversationId: activeConversationId ?? undefined,
        documentIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
      });

      setActiveConversationId(res.conversation.id);
      setSelectedMessageId(res.assistantMessage.id);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempUserMsg.id),
        res.userMessage,
        res.assistantMessage,
      ]);

      setConversations((prev) => {
        const without = prev.filter((c) => c.id !== res.conversation.id);
        return [res.conversation, ...without];
      });
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempUserMsg.id));
      setQuestion(promptText);
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to get an answer from DocuMind. Please try again.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const sidebarPanelContent = (
    <div className="flex h-full flex-col bg-slate-50/80">
      <div className="flex items-center gap-2 border-b border-slate-200/80 p-3.5">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2.5 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Chat
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('none')}
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/70 lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-1 flex-col overflow-y-auto">
        {/* Recent Conversations */}
        <div className="border-b border-slate-200/80 p-3.5">
          <p className="px-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Conversations
          </p>
          <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">
            {loadingInitial ? (
              <p className="px-2 py-2 text-xs text-slate-400">Loading chats...</p>
            ) : conversations.length === 0 ? (
              <p className="px-2 py-2 text-xs text-slate-500">No conversations yet.</p>
            ) : (
              conversations.map((conv) => {
                const isEditing = renamingId === conv.id;
                const isSelected = activeConversationId === conv.id;

                if (isEditing) {
                  return (
                    <form
                      key={conv.id}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitRename(conv.id);
                      }}
                      className="flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-2 py-1.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        disabled={savingRename}
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setRenamingId(null);
                        }}
                        aria-label="Rename conversation"
                        className="min-w-0 flex-1 text-xs text-slate-900 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={savingRename}
                        className="rounded p-1 text-blue-600 hover:bg-blue-50"
                        aria-label="Save title"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100"
                        aria-label="Cancel rename"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  );
                }

                return (
                  <div
                    key={conv.id}
                    onClick={() => void selectConversation(conv.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void selectConversation(conv.id);
                      }
                    }}
                    className={`group flex cursor-pointer items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                      isSelected
                        ? 'bg-blue-50 font-semibold text-blue-700'
                        : 'text-slate-700 hover:bg-slate-200/60'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
                      <span className="truncate">{conv.title}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={(e) => startRename(e, conv)}
                        className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-800"
                        aria-label={`Rename ${conv.title}`}
                        title="Rename conversation"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => void handleDeleteConversation(e, conv.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600"
                        aria-label={`Delete ${conv.title}`}
                        title="Delete conversation"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Document Scope Selector */}
        <div className="flex-1 p-3.5">
          <div className="flex items-center justify-between px-1">
            <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Document Scope
            </p>
            {selectedDocIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedDocIds([])}
                className="text-[11px] font-medium text-blue-600 hover:text-blue-700"
              >
                All ({documents.length})
              </button>
            )}
          </div>
          <p className="mt-1 px-1 text-[11px] text-slate-500">
            {selectedDocIds.length === 0
              ? 'Searching across all active indexed PDFs'
              : `Scoped to ${selectedDocIds.length} selected PDF${selectedDocIds.length === 1 ? '' : 's'}`}
          </p>

          <div className="mt-2.5 space-y-1.5">
            {documents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center">
                <p className="text-xs text-slate-500">No indexed PDFs yet.</p>
                <Link
                  href="/documents/upload"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Upload PDF
                </Link>
              </div>
            ) : (
              documents.map((doc) => {
                const selected = selectedDocIds.includes(doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleDocumentSelection(doc.id)}
                    className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left text-xs transition-colors ${
                      selected
                        ? 'border-blue-300 bg-blue-50/80 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        selected
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>
                    <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate font-medium">{doc.filename}</span>
                    <span className="shrink-0 text-[10px] text-slate-400">v{doc.version}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );

  const sourcePanelContent = (
    <div className="flex h-full flex-col bg-slate-50/70">
      <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          <h2 className="text-xs font-semibold tracking-wider text-slate-700 uppercase">
            Cited Sources ({activePanelCitations.length})
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowSourcesPanel(false);
            setMobilePanel('none');
          }}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
          aria-label="Close sources panel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        {activePanelCitations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center">
            <BookOpen className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
            <p className="mt-2.5 text-xs font-semibold text-slate-700">No sources yet</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Ask a question to inspect exact PDF pages and supporting excerpts here. Click any
              source to open the PDF viewer directly at that page.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="px-0.5 text-[11px] text-slate-500">
              Click any citation to open the PDF preview at the exact cited page.
            </p>
            {activePanelCitations.map((citation) => (
              <CitationCard
                key={`panel-${citation.sourceIndex}-${citation.documentId}-${citation.pageNumber}`}
                citation={citation}
                onOpenPreview={handleOpenCitationPreview}
                compact
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative flex h-[calc(100vh-3.5rem)] overflow-hidden bg-white lg:h-screen">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-72 shrink-0 border-r border-slate-200/80 lg:block">
        {sidebarPanelContent}
      </aside>

      {/* Mobile Left Drawer */}
      {mobilePanel === 'sidebar' && (
        <div
          className="fixed inset-0 z-40 flex bg-slate-900/40 backdrop-blur-[2px] lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Conversations and documents"
          onClick={() => setMobilePanel('none')}
        >
          <div className="w-72 max-w-[85vw] shadow-xl" onClick={(e) => e.stopPropagation()}>
            {sidebarPanelContent}
          </div>
        </div>
      )}

      {/* Center Chat Area */}
      <div className="flex min-w-0 flex-1 flex-col bg-white">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobilePanel('sidebar')}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open conversations and document selector"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <Sparkles className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
            <h1 className="truncate text-sm font-semibold text-slate-900">
              {activeConversationId
                ? conversations.find((c) => c.id === activeConversationId)?.title || 'Conversation'
                : 'DocuMind AI Assistant'}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 sm:inline-flex">
              {selectedDocIds.length > 0
                ? `${selectedDocIds.length} doc${selectedDocIds.length === 1 ? '' : 's'} scoped`
                : `${documents.length} active doc${documents.length === 1 ? '' : 's'}`}
            </span>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && window.innerWidth < 1280) {
                  setMobilePanel((p) => (p === 'sources' ? 'none' : 'sources'));
                } else {
                  setShowSourcesPanel((p) => !p);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                showSourcesPanel || mobilePanel === 'sources'
                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
              aria-label="Toggle cited sources panel"
            >
              <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sources</span>
              {activePanelCitations.length > 0 && (
                <span className="rounded-full bg-blue-600 px-1.5 text-[10px] font-semibold text-white">
                  {activePanelCitations.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Gemini Setup Banner */}
        {!geminiConfigured && (
          <div
            role="status"
            className="border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-900"
          >
            <strong>Google Gemini API key not configured:</strong> Set{' '}
            <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">GEMINI_API_KEY</code> in
            your backend <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">.env</code>{' '}
            file to enable document embeddings and grounded AI answers.
          </div>
        )}

        {/* Message Feed */}
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto max-w-3xl space-y-6">
            {loadingMessages ? (
              <div
                className="flex items-center justify-center py-16 text-sm text-slate-500"
                role="status"
                aria-live="polite"
              >
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
                Loading conversation history...
              </div>
            ) : messages.length === 0 ? (
              <div className="py-10 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                  <Sparkles className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
                  Ask anything about your documents
                </h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
                  Answers are grounded strictly in your active PDFs using pgvector semantic search
                  and Gemini. Click any citation to jump directly to the cited page.
                </p>

                <div className="mt-8 grid gap-2.5 text-left sm:grid-cols-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSend(q)}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs leading-relaxed font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-slate-900"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isAssistant = msg.role === 'ASSISTANT';
                const hasCitations = isAssistant && msg.citations && msg.citations.length > 0;
                const isSelectedForPanel = selectedMessageId === msg.id;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isAssistant ? 'items-start' : 'items-end'}`}
                  >
                    <div
                      onClick={() => {
                        if (hasCitations) setSelectedMessageId(msg.id);
                      }}
                      className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[85%] ${
                        isAssistant
                          ? `border bg-white text-slate-800 shadow-2xs ${
                              isSelectedForPanel
                                ? 'border-blue-300 ring-1 ring-blue-100'
                                : 'border-slate-200/90'
                            }`
                          : 'bg-slate-900 text-white'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-4 text-[11px]">
                        {isAssistant ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-blue-600">
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            DocuMind
                          </span>
                        ) : (
                          <span className="font-medium text-slate-300">You</span>
                        )}
                        <time
                          dateTime={msg.createdAt}
                          className={isAssistant ? 'text-slate-400' : 'text-slate-400'}
                        >
                          {formatTime(msg.createdAt)}
                        </time>
                      </div>
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    </div>

                    {hasCitations && (
                      <div className="mt-2.5 w-full max-w-[92%] space-y-2 sm:max-w-[85%]">
                        <div className="flex items-center justify-between">
                          <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                            Sources ({msg.citations.length})
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMessageId(msg.id);
                              setShowSourcesPanel(true);
                            }}
                            className="text-[11px] font-medium text-blue-600 hover:text-blue-700"
                          >
                            View in panel
                          </button>
                        </div>
                        {msg.citations.map((citation) => (
                          <CitationCard
                            key={`${msg.id}-${citation.sourceIndex}-${citation.documentId}-${citation.pageNumber}`}
                            citation={citation}
                            onOpenPreview={handleOpenCitationPreview}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Animated Typing Indicator while Gemini generates */}
            {sending && (
              <div className="flex items-start" role="status" aria-live="polite">
                <div className="inline-flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/90 px-4 py-3 text-sm text-slate-600 shadow-2xs">
                  <Sparkles className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  <span className="text-xs font-medium text-slate-700">
                    DocuMind is searching vectors and drafting a cited answer
                  </span>
                  <span className="inline-flex items-center gap-1" aria-hidden="true">
                    <span className="animate-documind-dot h-1.5 w-1.5 rounded-full bg-blue-600" />
                    <span
                      className="animate-documind-dot h-1.5 w-1.5 rounded-full bg-blue-600"
                      style={{ animationDelay: '0.2s' }}
                    />
                    <span
                      className="animate-documind-dot h-1.5 w-1.5 rounded-full bg-blue-600"
                      style={{ animationDelay: '0.4s' }}
                    />
                  </span>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Input Composer */}
        <div className="border-t border-slate-200/80 bg-white px-4 py-3.5 sm:px-8">
          <div className="mx-auto max-w-3xl">
            <div className="flex items-end gap-2.5 rounded-2xl border border-slate-300 bg-white p-2 shadow-2xs focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15">
              <label htmlFor="chat-question-input" className="sr-only">
                Ask a question about your uploaded PDFs
              </label>
              <textarea
                id="chat-question-input"
                rows={1}
                value={question}
                disabled={sending}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask a question about your uploaded PDFs... (Enter to send)"
                className="max-h-36 flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
              />
              <button
                type="button"
                disabled={sending || !question.trim()}
                onClick={() => void handleSend()}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                aria-label="Send question"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="mt-1.5 text-center text-[11px] text-slate-400">
              Answers are generated exclusively from retrieved document chunks. Click any citation
              to inspect the exact PDF page.
            </p>
          </div>
        </div>
      </div>

      {/* Desktop Right Source Panel */}
      {showSourcesPanel && (
        <aside
          className="hidden w-80 shrink-0 border-l border-slate-200/80 xl:block"
          aria-label="Cited sources panel"
        >
          {sourcePanelContent}
        </aside>
      )}

      {/* Mobile / Tablet Right Sources Drawer */}
      {mobilePanel === 'sources' && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-slate-900/40 backdrop-blur-[2px] xl:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Cited sources"
          onClick={() => setMobilePanel('none')}
        >
          <div className="w-80 max-w-[88vw] shadow-xl" onClick={(e) => e.stopPropagation()}>
            {sourcePanelContent}
          </div>
        </div>
      )}

      {/* Authorized PDF Preview Modal for Citations */}
      <PdfPreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />
    </div>
  );
}
