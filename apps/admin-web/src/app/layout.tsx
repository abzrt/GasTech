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
  'Layanan kurir online, ojek motor, antar mobil, carteran anak sekolah, kirim barang, dan jastip di Kabupaten Nunukan. Pesan via WhatsApp, lacak realtime di gastech.my.id.';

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
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#d32f2f] focus:px-4 focus:py-2.5 focus:text-sm focus:font-bold focus:text-white focus:shadow-lg"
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
