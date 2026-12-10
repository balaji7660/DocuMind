'use client';

import { AlertTriangle, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { api, ApiError } from '@/lib/api';
import type { DocumentItem } from '@/types';

interface DeleteConfirmModalProps {
  document: DocumentItem | null;
  onClose: () => void;
  onDeleted: (deletedDoc: DocumentItem) => void;
}

export function DeleteConfirmModal({ document, onClose, onDeleted }: DeleteConfirmModalProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (!document) return;
    setError(null);
    setDeleting(true);
    try {
      await api.documents.delete(document.id);
      onDeleted(document);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete document.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={Boolean(document)}
      onClose={() => !deleting && onClose()}
      title="Permanently Delete Document"
      description="This action cannot be undone."
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <p className="font-medium">
              Delete &ldquo;{document?.filename}&rdquo; and all of its versions?
            </p>
            <p className="mt-1 text-xs leading-relaxed text-rose-700">
              This will permanently remove the original stored PDF file(s), all extracted text
              chunks, all pgvector embeddings, and document metadata. It will no longer appear in AI
              retrieval.
            </p>
          </div>
        </div>

        {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleConfirm}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
          >
            {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
            Delete Permanently
          </button>
        </div>
      </div>
    </Modal>
  );
}
