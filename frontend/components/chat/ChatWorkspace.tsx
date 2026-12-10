'use client';

import {
  AlertCircle,
  Check,
  FileText,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CitationCard } from '@/components/chat/CitationCard';
import { api, ApiError } from '@/lib/api';
import type { ChatMessage, Conversation, DocumentItem } from '@/types';

const SUGGESTED_QUESTIONS = [
  'Summarize the key obligations and deadlines in my uploaded documents.',
  'What are the termination terms or cancellation notice periods?',
  'List any key financial figures, pricing tiers, or fees mentioned.',
  'Are there any compliance, privacy, or security requirements specified?',
];

export function ChatWorkspace() {
  const searchParams = useSearchParams();
  const initialDocParam = searchParams.get('doc');

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(
    initialDocParam ? [initialDocParam] : []
  );

  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(true);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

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
      setSelectedDocIds((prev) => (prev.includes(initialDocParam) ? prev : [...prev, initialDocParam]));
    }
  }, [initialDocParam]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const selectConversation = async (convId: string) => {
    setActiveConversationId(convId);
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
  };

  const handleNewChat = () => {
    setActiveConversationId(null);
    setMessages([]);
    setError(null);
  };

  const handleDeleteConversation = async (e: React.MouseEvent, convId: string) => {
    e.stopPropagation();
    try {
      await api.chat.deleteConversation(convId);
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConversationId === convId) {
        setActiveConversationId(null);
        setMessages([]);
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

    // Optimistic user bubble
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

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col bg-white lg:h-screen lg:flex-row">
      {/* Chat Secondary Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-slate-50/70 lg:w-72 lg:border-r lg:border-b-0">
        <div className="border-b border-slate-200 p-3.5">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            New Chat
          </button>
        </div>

        <div className="flex flex-1 flex-col overflow-y-auto">
          {/* Recent Conversations */}
          <div className="border-b border-slate-200 p-3.5">
            <p className="px-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Recent Conversations
            </p>
            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto lg:max-h-60">
              {loadingInitial ? (
                <p className="px-2 py-2 text-xs text-slate-400">Loading chats...</p>
              ) : conversations.length === 0 ? (
                <p className="px-2 py-2 text-xs text-slate-500">No conversations yet.</p>
              ) : (
                conversations.map((conv) => (
                  <div
                    key={conv.id}
                    onClick={() => void selectConversation(conv.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') void selectConversation(conv.id);
                    }}
                    className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                      activeConversationId === conv.id
                        ? 'bg-blue-50 font-semibold text-blue-700'
                        : 'text-slate-700 hover:bg-slate-200/60'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      <span className="truncate">{conv.title}</span>
                    </span>
                    <button
                      type="button"
                      onClick={(e) => void handleDeleteConversation(e, conv.id)}
                      className="shrink-0 rounded p-1 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-rose-100 hover:text-rose-600"
                      aria-label="Delete conversation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Document Scope Selector */}
          <div className="flex-1 p-3.5">
            <div className="flex items-center justify-between px-1">
              <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Selected Documents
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
                : `Restricted to ${selectedDocIds.length} selected PDF${selectedDocIds.length === 1 ? '' : 's'}`}
            </p>

            <div className="mt-2.5 space-y-1.5">
              {documents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center">
                  <p className="text-xs text-slate-500">No indexed documents yet.</p>
                  <Link
                    href="/documents/upload"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                  >
                    <Upload className="h-3.5 w-3.5" />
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
                        {selected && <Check className="h-3 w-3" />}
                      </span>
                      <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="min-w-0 flex-1 truncate font-medium">{doc.filename}</span>
                      <span className="shrink-0 text-[10px] text-slate-400">v{doc.version}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Chat Canvas */}
      <div className="flex min-w-0 flex-1 flex-col bg-white">
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-blue-600" />
            <h1 className="text-sm font-semibold text-slate-900">
              {activeConversationId
                ? conversations.find((c) => c.id === activeConversationId)?.title || 'Conversation'
                : 'DocuMind AI Assistant'}
            </h1>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
            {selectedDocIds.length > 0
              ? `${selectedDocIds.length} doc${selectedDocIds.length === 1 ? '' : 's'} targeted`
              : `${documents.length} active doc${documents.length === 1 ? '' : 's'} available`}
          </span>
        </div>

        {/* Gemini Configuration Banner (honest alert if API key is missing) */}
        {!geminiConfigured && (
          <div className="border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-900">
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
              <div className="flex items-center justify-center py-16 text-sm text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
                Loading conversation history...
              </div>
            ) : messages.length === 0 ? (
              <div className="py-10 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
                  Ask anything about your documents
                </h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
                  Answers are grounded strictly in your active PDFs using pgvector semantic search
                  and Gemini, with expandable page-level citations.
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
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'USER' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'USER'
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-800 shadow-xs'
                    }`}
                  >
                    {msg.role === 'ASSISTANT' && (
                      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-blue-600">
                        <Sparkles className="h-3.5 w-3.5" />
                        DocuMind
                      </div>
                    )}
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  </div>

                  {msg.role === 'ASSISTANT' && msg.citations && msg.citations.length > 0 && (
                    <div className="mt-2.5 w-full max-w-[88%] space-y-2">
                      <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                        Sources ({msg.citations.length})
                      </p>
                      {msg.citations.map((citation) => (
                        <CitationCard
                          key={`${msg.id}-${citation.sourceIndex}-${citation.documentId}-${citation.pageNumber}`}
                          citation={citation}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  Searching document vectors and generating cited answer...
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Input Composer */}
        <div className="border-t border-slate-200 bg-white px-4 py-3.5 sm:px-8">
          <div className="mx-auto max-w-3xl">
            <div className="flex items-end gap-2.5 rounded-2xl border border-slate-300 bg-white p-2 shadow-xs focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15">
              <textarea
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
              Answers are generated exclusively from retrieved document chunks. Verify important
              decisions using the cited page excerpts.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
