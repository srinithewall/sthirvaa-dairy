'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Sick Bay lives on Monitor now; old links land on its tab. */
export default function TreatmentsRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/shed#sick'); }, [router]);
  return null;
}
