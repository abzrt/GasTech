import type { Metadata } from 'next';
import { AuthProvider } from '@/lib/auth';
import './globals.css';

export const metadata: Metadata = {
  title: 'GasTech Admin',
  description: 'Panel admin GasTech (gastech.my.id) - layanan antar Kabupaten Nunukan',
  icons: { icon: '/logo.jpg', apple: '/logo.jpg' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className="antialiased">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
