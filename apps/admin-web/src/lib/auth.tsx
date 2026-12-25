'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseDb, isFirebaseConfigured } from './firebase';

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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setLoading(false);
      return;
    }
    const auth = getFirebaseAuth();
    const db = getFirebaseDb();
    return onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setLoading(false);
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'admins', fbUser.uid));
        if (snap.exists() && snap.data().active === true) {
          const d = snap.data();
          setUser({
            uid: fbUser.uid,
            name: d.name ?? fbUser.email ?? 'Admin',
            email: d.email ?? fbUser.email ?? '',
            role: (d.role as AdminRole) ?? 'ADMIN',
          });
        } else {
          await signOut(auth);
          setUser(null);
        }
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
    });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    const db = getFirebaseDb();
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const snap = await getDoc(doc(db, 'admins', cred.user.uid));
    if (!snap.exists() || snap.data().active !== true) {
      await signOut(auth);
      throw new Error('Akun ini tidak terdaftar sebagai admin aktif GasTech.');
    }
  }, []);

  const logout = useCallback(async () => {
    if (isFirebaseConfigured) await signOut(getFirebaseAuth());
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
