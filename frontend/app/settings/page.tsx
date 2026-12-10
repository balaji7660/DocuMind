'use client';

import { Lock, LogOut, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/hooks/useAuth';
import { formatDate } from '@/lib/format';

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const router = useRouter();

  const handleSignOut = async () => {
    await logout();
    router.push('/login');
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Settings</h1>
          <p className="mt-1 text-sm text-slate-600">
            Review your account details, security protections, and data privacy controls.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2.5 text-base font-semibold text-slate-900">
            <UserIcon className="h-5 w-5 text-blue-600" />
            Account Profile
          </div>

          <dl className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-4">
              <dt className="text-xs font-medium text-slate-500">Full Name</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">{user?.name}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <dt className="text-xs font-medium text-slate-500">Email Address</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">{user?.email}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <dt className="text-xs font-medium text-slate-500">Account Created</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">
                {user?.createdAt ? formatDate(user.createdAt) : '—'}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <dt className="text-xs font-medium text-slate-500">Data Isolation</dt>
              <dd className="mt-1 text-sm font-semibold text-emerald-700">
                Private Tenant Partition Active
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2.5 text-base font-semibold text-slate-900">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            Security &amp; Privacy Guarantees
          </div>

          <ul className="mt-4 space-y-3 text-sm text-slate-600">
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>
                Your session is secured with signed HTTP-only cookies and CSRF token validation.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>
                All vector searches and document operations are filtered by your server-verified
                account ID.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>
                Deleting any document permanently erases the original PDF file, extracted text
                chunks, and pgvector embeddings.
              </span>
            </li>
          </ul>

          <div className="mt-6 border-t border-slate-100 pt-5">
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-100"
            >
              <LogOut className="h-4 w-4" />
              Sign Out of Workspace
            </button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
