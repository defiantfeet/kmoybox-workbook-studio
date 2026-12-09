'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export function PurchaseConfirmation({ confirmed }: { confirmed: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (confirmed) return;
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 4000);
    const stop = window.setTimeout(() => window.clearInterval(poll), 60000);
    return () => { window.clearInterval(poll); window.clearTimeout(stop); };
  }, [confirmed, router]);
  return <p role="status">{confirmed ? 'Purchase confirmed. Your full workbook is unlocked.'
    : 'Waiting for payment confirmation. You can also check your purchase history.'}</p>;
}
