'use client';

import {
  AlertCircle,
  Check,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/hooks/useAuth';
import { api, ApiError } from '@/lib/api';
import { formatDate } from '@/lib/format';

export default function SettingsPage() {
  const { user, updateProfile, logout } = useAuth();
  const router = useRouter();

  // Profile form
  const [name, setName] = useState(user?.name ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.name) setName(user.name);
  }, [user?.name]);

  const passwordChecks = useMemo(
    () => [
      { label: 'At least 8 characters', valid: newPassword.length >= 8 },
      { label: 'One uppercase letter', valid: /[A-Z]/.test(newPassword) },
      { label: 'One lowercase letter', valid: /[a-z]/.test(newPassword) },
      { label: 'One number', valid: /[0-9]/.test(newPassword) },
    ],
    [newPassword]
  );
  const allPasswordChecksPass = passwordChecks.every((c) => c.valid);

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setProfileError('Full name must be at least 2 characters.');
      return;
    }

    setSavingProfile(true);
    try {
      await updateProfile(trimmed);
      setProfileSuccess('Profile updated successfully.');
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (!allPasswordChecksPass) {
      setPasswordError('New password must satisfy all security requirements.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await api.auth.changePassword({ currentPassword, newPassword });
      setPasswordSuccess(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      setPasswordError(err instanceof ApiError ? err.message : 'Unable to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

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
            Manage your profile information, password security, and active workspace session.
          </p>
        </div>

        {/* Profile Information */}
        <section
          aria-labelledby="profile-heading"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs"
        >
          <div className="flex items-center gap-2.5 text-base font-semibold text-slate-900">
            <UserIcon className="h-5 w-5 text-blue-600" aria-hidden="true" />
            <h2 id="profile-heading">Profile Information</h2>
          </div>

          <form onSubmit={handleProfileSubmit} className="mt-5 max-w-xl space-y-4">
            <div>
              <label htmlFor="profile-name" className="block text-sm font-medium text-slate-700">
                Full name
              </label>
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="profile-email" className="block text-sm font-medium text-slate-700">
                Email address
              </label>
              <input
                id="profile-email"
                type="email"
                value={user?.email ?? ''}
                disabled
                className="mt-1.5 w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-500"
              />
              <p className="mt-1 text-xs text-slate-500">
                Your email address uniquely identifies your private document workspace.
              </p>
            </div>

            {profileError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{profileError}</span>
              </div>
            )}

            {profileSuccess && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{profileSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={savingProfile || name.trim() === user?.name}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {savingProfile && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </button>
          </form>
        </section>

        {/* Change Password */}
        <section
          aria-labelledby="password-heading"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs"
        >
          <div className="flex items-center gap-2.5 text-base font-semibold text-slate-900">
            <KeyRound className="h-5 w-5 text-indigo-600" aria-hidden="true" />
            <h2 id="password-heading">Change Password</h2>
          </div>

          <form onSubmit={handlePasswordSubmit} className="mt-5 max-w-xl space-y-4">
            <div>
              <label htmlFor="current-password" className="block text-sm font-medium text-slate-700">
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="new-password" className="block text-sm font-medium text-slate-700">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                {passwordChecks.map((rule) => (
                  <div
                    key={rule.label}
                    className={`flex items-center gap-1.5 text-xs ${
                      rule.valid ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    <Check
                      className={`h-3.5 w-3.5 ${rule.valid ? 'text-emerald-600' : 'text-slate-300'}`}
                      aria-hidden="true"
                    />
                    {rule.label}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="confirm-new-password"
                className="block text-sm font-medium text-slate-700"
              >
                Confirm new password
              </label>
              <input
                id="confirm-new-password"
                type="password"
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                required
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            {passwordError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{passwordError}</span>
              </div>
            )}

            {passwordSuccess && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{passwordSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={savingPassword}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {savingPassword && <Loader2 className="h-4 w-4 animate-spin" />}
              Update Password
            </button>
          </form>
        </section>

        {/* Account Information & Session */}
        <section
          aria-labelledby="account-heading"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs"
        >
          <div className="flex items-center gap-2.5 text-base font-semibold text-slate-900">
            <ShieldCheck className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            <h2 id="account-heading">Account Information &amp; Security</h2>
          </div>

          <dl className="mt-5 grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-4">
              <dt className="text-xs font-medium text-slate-500">Account Created</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">
                {user?.createdAt ? formatDate(user.createdAt) : '—'}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <dt className="text-xs font-medium text-slate-500">Data Isolation</dt>
              <dd className="mt-1 text-sm font-semibold text-emerald-700">
                Private Tenant Partition
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <dt className="text-xs font-medium text-slate-500">Session Protection</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">
                HTTP-Only Cookie + CSRF
              </dd>
            </div>
          </dl>

          <ul className="mt-5 space-y-2.5 text-xs text-slate-600">
            <li className="flex items-start gap-2">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>
                PDF previews, vector queries, and conversations are authorized strictly to your
                authenticated account.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>
                Deleting a document permanently removes the stored PDF file, chunks, embeddings,
                and all version history.
              </span>
            </li>
          </ul>

          <div className="mt-6 border-t border-slate-100 pt-5">
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-100"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
