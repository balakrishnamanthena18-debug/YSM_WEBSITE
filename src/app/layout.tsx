import type { Metadata, Viewport } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { siteConfig } from '@/data/site';
import { CartProvider } from '@/context/CartContext';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { LegacyHashRedirect } from '@/components/navigation/LegacyHashRedirect';
import './globals.css';

const SITE_URL = 'https://www.ysminfotech.com';

const inter = Inter({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-plus-jakarta-sans',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#094860',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `YSM INFOTECH | ${siteConfig.certification} IT Training & Professional Education`,
    template: '%s | YSM INFOTECH',
  },
  description: siteConfig.description,
  keywords: [
    'YSM Infotech',
    'ISO 9001:2015 Certified',
    'Data Analytics with Gen AI',
    'AI & ML',
    'Data Science',
    'Python for AI',
    'AI Engineer',
    'Azure DevOps',
    'Microsoft Fabric Data Engineer',
    'Databricks',
  ],
  alternates: {
    canonical: '/',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: SITE_URL,
    siteName: 'YSM INFOTECH',
    title: `YSM INFOTECH | ${siteConfig.certification} IT Training & Professional Education`,
    description: siteConfig.description,
    images: [
      {
        url: '/images/logo/ysm-brand-logo.png',
        width: 1002,
        height: 262,
        alt: siteConfig.brand.logo.alt,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `YSM INFOTECH | ${siteConfig.certification} IT Training & Professional Education`,
    description: siteConfig.description,
    images: ['/images/logo/ysm-brand-logo.png'],
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  manifest: '/site.webmanifest',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`h-full ${inter.variable} ${plusJakartaSans.variable}`} suppressHydrationWarning data-scroll-behavior="smooth">
      <body
        className="min-h-full flex flex-col bg-[#FFFFFF] text-[#082734] antialiased selection:bg-[#0EA5B7]/20 selection:text-[#094860]"
        suppressHydrationWarning
      >
        <LegacyHashRedirect />
        <AppDialogProvider>
          <CartProvider>
            {children}
          </CartProvider>
        </AppDialogProvider>
      </body>
    </html>
  );
}
