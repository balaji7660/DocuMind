import { AlertCircle, CheckCircle2, FileText, Loader2 } from 'lucide-react';
import type { DocumentStats } from '@/types';

export function StatsCards({ stats }: { stats: DocumentStats }) {
  const cards = [
    {
      label: 'Total Documents',
      value: stats.total,
      icon: FileText,
      iconClass: 'bg-slate-100 text-slate-700',
    },
    {
      label: 'Processed',
      value: stats.completed,
      icon: CheckCircle2,
      iconClass: 'bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Processing',
      value: stats.processing,
      icon: Loader2,
      iconClass: 'bg-blue-50 text-blue-600',
      spin: stats.processing > 0,
    },
    {
      label: 'Failed',
      value: stats.failed,
      icon: AlertCircle,
      iconClass: 'bg-rose-50 text-rose-600',
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-600">{card.label}</p>
              <span
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${card.iconClass}`}
              >
                <Icon className={`h-4 w-4 ${card.spin ? 'animate-spin' : ''}`} />
              </span>
            </div>
            <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">{card.value}</p>
          </div>
        );
      })}
    </div>
  );
}
