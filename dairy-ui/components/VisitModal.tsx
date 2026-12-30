'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import VisitDetails from '@/components/VisitDetails';
import { CREAM, GREEN } from '@/lib/farmFacts';

export default function VisitModal({ onClose }: { onClose: () => void }) {
  // Keep the latest onClose without re-running the effect on every parent render.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Esc closes; the page behind doesn't scroll while it's open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, []);

  return (
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="visit-modal-title"
        className="relative w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-6 md:p-8 shadow-2xl"
        style={{ background: CREAM }} onClick={e => e.stopPropagation()}>
        <button onClick={onClose} aria-label="Close"
          className="absolute top-4 right-4 p-2 rounded-full bg-black/5 hover:bg-black/10" style={{ color: GREEN }}>
          <X size={18} />
        </button>
        <VisitDetails headingId="visit-modal-title" />
        <Link href="/visit" className="mt-5 inline-block text-xs font-semibold text-gray-500 underline hover:text-gray-800">
          Open as a page to share
        </Link>
      </div>
    </div>
  );
}
