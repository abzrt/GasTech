'use client';

import { useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { isFirebaseConfigured } from '@/lib/firebase';

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('owner@gastech.my.id');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email.trim(), password);
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal login');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#111111] px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#d32f2f] text-2xl font-bold text-white">
            G
          </div>
          <h1 className="text-2xl font-bold text-[#111111]">
            Gas<span className="text-[#d32f2f]">Tech</span> Admin
          </h1>
          <p className="mt-1 text-xs text-zinc-500">gastech.my.id • Kabupaten Nunukan</p>
        </div>

        {!isFirebaseConfigured && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <strong>Firebase belum terhubung.</strong> Salin <code>.env.example</code> ke{' '}
            <code>.env.local</code> lalu isi konfigurasi project Firebase Anda.
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Email Admin</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-[#d32f2f]"
              placeholder="owner@gastech.my.id"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-[#d32f2f]"
              placeholder="••••••••"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-[#d32f2f]">{error}</div>
          )}

          <button
            type="submit"
            disabled={busy || !isFirebaseConfigured}
            className="w-full rounded-lg bg-[#d32f2f] py-2.5 text-sm font-semibold text-white hover:bg-[#b71c1c] disabled:opacity-60"
          >
            {busy ? 'Memproses...' : 'Masuk'}
          </button>
        </form>
      </div>
    </div>
  );
}
