import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getFirebaseDb } from './firebase';
import type { LatLng } from './geo';

export interface AppSettings {
  tariffMotorCity: number;
  tariffMotorOutside: number;
  commissionPercent: number;
  courierMinBalance: number;
  withdrawalMin: number;
  qrisImageUrl: string;
  adminWhatsapp: string;
  waGatewayUrl?: string;
  offerTimeoutSec: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  tariffMotorCity: 10000,
  tariffMotorOutside: 15000,
  commissionPercent: 10,
  courierMinBalance: -20000,
  withdrawalMin: 10000,
  qrisImageUrl: 'https://gastech.my.id/qris-admin.jpg',
  adminWhatsapp: '',
  waGatewayUrl: '',
  offerTimeoutSec: 20,
};

export interface ZoneItem {
  id: string;
  name: string;
  polygon: LatLng[];
}

export interface ServiceAreaDoc {
  id: string;
  name: string;
  active: boolean;
  polygon: LatLng[];
  zones: ZoneItem[];
}

const DEFAULT_AREAS: Omit<ServiceAreaDoc, 'id'>[] = [
  {
    name: 'Pulau Nunukan',
    active: true,
    polygon: [
      { lat: 4.0, lng: 117.55 },
      { lat: 4.0, lng: 117.74 },
      { lat: 4.17, lng: 117.74 },
      { lat: 4.17, lng: 117.55 },
    ],
    zones: [
      {
        id: 'kota-nunukan',
        name: 'Dalam Kota Nunukan',
        polygon: [
          { lat: 4.11, lng: 117.64 },
          { lat: 4.11, lng: 117.7 },
          { lat: 4.16, lng: 117.7 },
          { lat: 4.16, lng: 117.64 },
        ],
      },
    ],
  },
  {
    name: 'Pulau Sebatik',
    active: true,
    polygon: [
      { lat: 4.03, lng: 117.76 },
      { lat: 4.03, lng: 117.95 },
      { lat: 4.17, lng: 117.95 },
      { lat: 4.17, lng: 117.76 },
    ],
    zones: [],
  },
];

/** Inisialisasi pengaturan default & wilayah awal (Pulau Nunukan + Sebatik) di Firestore. */
export async function seedInitialData() {
  const db = getFirebaseDb();
  await setDoc(
    doc(db, 'serviceAreas', 'pulau-nunukan'),
    { ...DEFAULT_AREAS[0], createdAt: serverTimestamp() },
    { merge: true },
  );
  await setDoc(
    doc(db, 'serviceAreas', 'pulau-sebatik'),
    { ...DEFAULT_AREAS[1], createdAt: serverTimestamp() },
    { merge: true },
  );
  try {
    await setDoc(
      doc(db, 'settings', 'app'),
      { ...DEFAULT_SETTINGS, updatedAt: serverTimestamp() },
      { merge: true },
    );
  } catch {
    // Pengaturan hanya bisa ditulis oleh role OWNER; wilayah tetap tersimpan.
  }
}
