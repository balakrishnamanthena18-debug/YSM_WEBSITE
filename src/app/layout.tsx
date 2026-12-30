import type { Metadata } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import Script from 'next/script';
import { siteConfig } from '@/data/site';
import { CartProvider } from '@/context/CartContext';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import './globals.css';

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

export const metadata: Metadata = {
  title: `${siteConfig.name} | ${siteConfig.certification} IT Training & Professional Education`,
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
        {/* Instant client-side redirect for legacy #about links */}
        <Script
          id="legacy-about-redirect"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(window.location.hash==='#about'){window.location.replace('/about');}window.addEventListener('hashchange',function(){if(window.location.hash==='#about'){window.location.replace('/about');}});}catch(e){}})();`,
          }}
        />
        <AppDialogProvider>
          <CartProvider>
            {children}
          </CartProvider>
        </AppDialogProvider>
      </body>
    </html>
  );
}
