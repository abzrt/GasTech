'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

export type AdminRole = 'OWNER' | 'ADMIN' | 'FINANCE';

export interface AdminUser {
  uid: string;
  name: string;
  email: string;
  role: AdminRole;
}

interface AuthState {
  user: AdminUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const PUBLIC_PATHS = new Set(['/', '/gabung', '/track']);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublic = pathname != null && PUBLIC_PATHS.has(pathname);
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(!isPublic);

  useEffect(() => {
    if (isPublic) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    let unsub: (() => void) | undefined;

    void (async () => {
      const [{ isFirebaseConfigured, getFirebaseAuth, getFirebaseDb }, authMod, fsMod] =
        await Promise.all([
          import('./firebase'),
          import('firebase/auth'),
          import('firebase/firestore'),
        ]);
      if (cancelled) return;
      if (!isFirebaseConfigured) {
        setLoading(false);
        return;
      }
      const auth = getFirebaseAuth();
      const db = getFirebaseDb();
      unsub = authMod.onAuthStateChanged(auth, async (fbUser) => {
        if (cancelled) return;
        if (!fbUser) {
          setUser(null);
          setLoading(false);
          return;
        }
        try {
          const snap = await fsMod.getDoc(fsMod.doc(db, 'admins', fbUser.uid));
          if (snap.exists() && snap.data().active === true) {
            const d = snap.data();
            setUser({
              uid: fbUser.uid,
              name: d.name ?? fbUser.email ?? 'Admin',
              email: d.email ?? fbUser.email ?? '',
              role: (d.role as AdminRole) ?? 'ADMIN',
            });
          } else {
            await authMod.signOut(auth);
            setUser(null);
          }
        } catch {
          setUser(null);
        } finally {
          if (!cancelled) setLoading(false);
        }
      });
    })();

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [isPublic]);

  const login = useCallback(async (email: string, password: string) => {
    const [{ getFirebaseAuth, getFirebaseDb }, authMod, fsMod] = await Promise.all([
      import('./firebase'),
      import('firebase/auth'),
      import('firebase/firestore'),
    ]);
    const auth = getFirebaseAuth();
    const db = getFirebaseDb();
    const cred = await authMod.signInWithEmailAndPassword(auth, email, password);
    const snap = await fsMod.getDoc(fsMod.doc(db, 'admins', cred.user.uid));
    if (!snap.exists() || snap.data().active !== true) {
      await authMod.signOut(auth);
      throw new Error('Akun ini tidak terdaftar sebagai admin aktif GasTech.');
    }
  }, []);

  const logout = useCallback(async () => {
    const [{ isFirebaseConfigured, getFirebaseAuth }, authMod] = await Promise.all([
      import('./firebase'),
      import('firebase/auth'),
    ]);
    if (isFirebaseConfigured) await authMod.signOut(getFirebaseAuth());
    setUser(null);
    window.location.href = '/login';
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>{children}</AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus di dalam AuthProvider');
  return ctx;
}
