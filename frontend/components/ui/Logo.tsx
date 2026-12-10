import { FileText } from 'lucide-react';

export function Logo({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const iconBox = size === 'sm' ? 'h-8 w-8 rounded-lg' : 'h-9 w-9 rounded-xl';
  const iconSize = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  const textSize = size === 'sm' ? 'text-lg' : 'text-xl';

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span
        className={`inline-flex items-center justify-center bg-slate-900 text-white shadow-sm ring-1 ring-slate-900/10 ${iconBox}`}
      >
        <FileText className={`${iconSize} text-blue-400`} />
      </span>
      <span className={`font-semibold tracking-tight text-slate-900 ${textSize}`}>
        Docu<span className="text-blue-600">Mind</span>
      </span>
    </span>
  );
}
