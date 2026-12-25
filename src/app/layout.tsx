import type { Metadata } from 'next';
import Script from 'next/script';
import { siteConfig } from '@/data/site';
import { CartProvider } from '@/context/CartContext';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import './globals.css';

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
    <html lang="en" className="h-full" suppressHydrationWarning data-scroll-behavior="smooth">
      <body
        className="min-h-full flex flex-col bg-[#FFFFFF] text-[#111817] antialiased selection:bg-[#16B6B8]/20 selection:text-[#176B68]"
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
