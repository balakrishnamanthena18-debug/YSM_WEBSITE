import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getRazorpayModeStatus } from '@/lib/payments/razorpay';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { CheckoutView } from '@/components/cart/CheckoutView';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Checkout & Enrollment | YSM Infotech',
  description: 'Complete your course enrollment and access your learning portal.',
};

export default async function CheckoutPage() {
  const session = await getSession();
  if (!session) {
    redirect('/register?redirectTo=/checkout');
  }

  const paymentStatus = getRazorpayModeStatus();

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <Navbar />
      <main className="flex-1">
        <CheckoutView
          authenticatedUser={{
            id: session.user.id,
            name: session.user.name,
            email: session.user.email,
            phone: session.user.phone || '',
          }}
          paymentStatus={{
            mode: paymentStatus.mode,
            allowLivePayments: paymentStatus.allowLivePayments,
            paymentsEnabled: paymentStatus.paymentsEnabled,
            reason: paymentStatus.reason,
          }}
        />
      </main>
      <Footer />
    </div>
  );
}
