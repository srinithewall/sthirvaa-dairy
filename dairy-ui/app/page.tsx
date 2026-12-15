'use client';

import { redirect } from 'next/navigation';
import { useEffect, useState } from 'react';
import PublicFarm from '@/components/PublicFarm';

// farm.sthirvaa.com/ : staff with a session go to the dashboard;
// everyone else sees the public farm page (it has a Login button).
export default function RootPage() {
  const [show, setShow] = useState<'wait' | 'public'>('wait');

  useEffect(() => {
    // If we're processing an SSO code, wait for SsoHandler to do its job
    const params = new URLSearchParams(window.location.search);
    if (params.has('code')) {
      return;
    }

    const token = localStorage.getItem('token');
    if (token) {
      redirect('/dashboard');
    } else {
      setShow('public');
    }
  }, []);

  return show === 'public' ? <PublicFarm /> : null;
}
