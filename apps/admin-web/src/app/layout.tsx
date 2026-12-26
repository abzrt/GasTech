import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, Space_Grotesk } from 'next/font/google';
import { AuthProvider } from '@/lib/auth';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
  display: 'swap',
});

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-space',
  display: 'swap',
});

const SITE_URL = 'https://gastech.my.id';
const DEFAULT_TITLE = 'GasTech • Kurir Online & Jastip Kabupaten Nunukan';
const DEFAULT_DESC =
  'Layanan kurir online, ojek motor, antar jemput (mobil), carteran anak sekolah, kirim barang, dan jastip di Kabupaten Nunukan. Pesan via WhatsApp, lacak realtime di gastech.my.id.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: '%s • GasTech Nunukan',
  },
  description: DEFAULT_DESC,
  alternates: {
    canonical: '/',
  },
  icons: { icon: '/logo.jpg', apple: '/logo.jpg' },
  openGraph: {
    type: 'website',
    locale: 'id_ID',
    url: SITE_URL,
    siteName: 'GasTech',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESC,
    images: [
      {
        url: '/logo.jpg',
        width: 512,
        height: 512,
        alt: 'GasTech Kurir Online Kabupaten Nunukan',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESC,
    images: ['/logo.jpg'],
  },
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'LocalBusiness',
  name: 'GasTech',
  url: SITE_URL,
  image: `${SITE_URL}/logo.jpg`,
  description: DEFAULT_DESC,
  areaServed: {
    '@type': 'AdministrativeArea',
    name: 'Kabupaten Nunukan, Kalimantan Utara',
  },
  priceRange: 'Rp10.000+',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${jakarta.variable} ${spaceGrotesk.variable}`}>
      <body className="font-sans antialiased">
        <a
          href="#main-content"
          className="fixed left-4 top-4 z-50 inline-flex min-h-[40px] -translate-y-24 items-center rounded-lg bg-[#d32f2f] px-4 py-2 text-sm font-bold text-white shadow-lg transition-transform duration-150 focus:translate-y-0 focus:outline-none focus:ring-2 focus:ring-white"
        >
          Lewati ke konten utama
        </a>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
