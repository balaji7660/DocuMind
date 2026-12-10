import { AlertCircle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { DocumentStatus } from '@/types';

const STATUS_META: Record<
  DocumentStatus,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  UPLOADED: {
    label: 'Uploaded',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: Clock,
  },
  PROCESSING: {
    label: 'Processing',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
    icon: Loader2,
  },
  COMPLETED: {
    label: 'Completed',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle2,
  },
  FAILED: {
    label: 'Failed',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: AlertCircle,
  },
};

export function StatusBadge({ status }: { status: DocumentStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.UPLOADED;
  const Icon = meta.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.className}`}
    >
      <Icon className={`h-3.5 w-3.5 ${status === 'PROCESSING' ? 'animate-spin' : ''}`} />
      {meta.label}
    </span>
  );
}
