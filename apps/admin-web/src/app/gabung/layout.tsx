import type { Metadata } from 'next';

const TITLE = 'Daftar Mitra Kurir';
const DESC =
  'Daftar menjadi mitra kurir motor atau mobil GasTech di Kabupaten Nunukan. Komisi ringan 10%, pencairan saldo fleksibel, dan unduh APK Kurir resmi.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESC,
  alternates: {
    canonical: '/gabung',
  },
  openGraph: {
    type: 'website',
    locale: 'id_ID',
    url: 'https://gastech.my.id/gabung',
    siteName: 'GasTech',
    title: `${TITLE} • GasTech Nunukan`,
    description: DESC,
    images: [
      {
        url: '/logo.jpg',
        width: 512,
        height: 512,
        alt: 'Daftar Mitra Kurir GasTech Kabupaten Nunukan',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${TITLE} • GasTech Nunukan`,
    description: DESC,
    images: ['/logo.jpg'],
  },
};

export default function GabungLayout({ children }: { children: React.ReactNode }) {
  return children;
}
