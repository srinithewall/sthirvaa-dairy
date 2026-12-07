'use client';

import React, { useEffect, useState } from 'react';
import { Cctv, HeartPulse, Stethoscope } from 'lucide-react';
import AppLayout from '@/components/AppLayout';
import SickBayTab from './SickBayTab';
import VetTab from './VetTab';

type Tab = 'sick' | 'vet';

/** Monitor: sick animals and the vet medicine shelf. (Shed cameras join here when they ship.) */
export default function MonitorPage() {
  const [tab, setTabState] = useState<Tab>('sick');
  const setTab = (t: Tab) => { setTabState(t); history.replaceState(null, '', `#${t}`); };
  useEffect(() => { if (location.hash === '#vet') setTabState('vet'); }, []);

  return (
    <AppLayout>
      <div className="space-y-3 sm:space-y-4">
        <div className="flex items-center gap-2 text-[18px] font-black text-text">
          <Cctv size={20} className="text-brand" /> Monitor
          <div className="flex gap-0.5 p-0.5 ml-1 rounded-lg bg-surface2">
            {([['sick', HeartPulse, 'Sick bay'], ['vet', Stethoscope, 'Vet medicines']] as const).map(([k, Icon, label]) => (
              <button key={k} title={label} onClick={() => setTab(k)}
                className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[12px] font-bold ${tab === k ? 'bg-white text-brand card-shadow' : 'text-text3'}`}>
                <Icon size={16} /> <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>
        {tab === 'vet' ? <VetTab /> : <SickBayTab />}
      </div>
    </AppLayout>
  );
}
