'use client';

import { AlertCircle, Loader2, UploadCloud } from 'lucide-react';
import { useRef, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { api, ApiError } from '@/lib/api';
import type { DocumentItem } from '@/types';

interface VersionUploadModalProps {
  document: DocumentItem | null;
  onClose: () => void;
  onSuccess: (newDoc: DocumentItem) => void;
}

export function VersionUploadModal({ document, onClose, onSuccess }: VersionUploadModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    if (uploading) return;
    setSelectedFile(null);
    setProgress(0);
    setError(null);
    onClose();
  };

  const handleUpload = async () => {
    if (!document || !selectedFile) return;
    setError(null);
    setUploading(true);
    setProgress(0);

    try {
      const { document: newDoc } = await api.documents.replace(
        document.id,
        selectedFile,
        (pct) => setProgress(pct)
      );
      setSelectedFile(null);
      onSuccess(newDoc);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to upload new version.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal
      open={Boolean(document)}
      onClose={handleClose}
      title="Replace Document (Upload New Version)"
      description={
        document
          ? `Replacing "${document.filename}" with v${document.version + 1}. New chunks and Gemini embeddings activate atomically only after processing succeeds, and v${document.version} chunks are purged so old answers can never appear. If processing fails, v${document.version} stays active.`
          : undefined
      }
    >
      <div className="space-y-4">
        <div
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
          }}
          className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-8 text-center hover:border-blue-400"
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={(e) => {
              setError(null);
              setSelectedFile(e.target.files?.[0] ?? null);
            }}
          />
          <UploadCloud className="h-7 w-7 text-blue-600" />
          <p className="mt-2 text-sm font-medium text-slate-800">
            {selectedFile ? selectedFile.name : 'Click to select updated PDF'}
          </p>
          <p className="mt-1 text-xs text-slate-500">PDF only · max 20 MB</p>
        </div>

        {uploading && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-slate-600">
              <span>Uploading new version...</span>
              <span>{progress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-blue-600 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={uploading}
            onClick={handleClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selectedFile || uploading}
            onClick={handleUpload}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploading && <Loader2 className="h-4 w-4 animate-spin" />}
            Replace with v{(document?.version ?? 1) + 1}
          </button>
        </div>
      </div>
    </Modal>
  );
}
