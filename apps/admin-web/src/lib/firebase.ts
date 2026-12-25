import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { createUserWithEmailAndPassword, getAuth, signOut, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let _app: FirebaseApp | null = null;
let _auth: Auth | null = null;
let _db: Firestore | null = null;
let _storage: FirebaseStorage | null = null;

function ensureApp(): FirebaseApp {
  if (!_app) {
    if (!isFirebaseConfigured) {
      throw new Error('Firebase belum dikonfigurasi. Isi apps/admin-web/.env.local terlebih dahulu.');
    }
    _app = getApps().find((a) => a.name === '[DEFAULT]') ?? initializeApp(firebaseConfig);
  }
  return _app;
}

export const getFirebaseAuth = () => (_auth ??= getAuth(ensureApp()));
export const getFirebaseDb = () => (_db ??= getFirestore(ensureApp()));
export const getFirebaseStorage = () => (_storage ??= getStorage(ensureApp()));

/**
 * Buat akun Firebase Auth untuk kurir tanpa mengeluarkan sesi login admin
 * (memakai secondary app instance).
 */
export async function createCourierAuthAccount(email: string, password: string): Promise<string> {
  const secondary =
    getApps().find((a) => a.name === 'courier-creator') ??
    initializeApp(firebaseConfig, 'courier-creator');
  const secondaryAuth = getAuth(secondary);
  const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
  const uid = cred.user.uid;
  await signOut(secondaryAuth);
  return uid;
}
