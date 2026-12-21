'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getSession } from '@/lib/api';

export default function HomePage() {
  const router = useRouter();
  useEffect(() => {
    const s = getSession();
    if (!s) router.replace('/login');
    else if (s.user.role === 'CLIENT') router.replace('/portal');
    else if (s.user.role === 'INSPECTOR') router.replace('/campo');
    else router.replace('/app');
  }, [router]);

  return (
    <div className="min-h-screen bg-[#0B1220] flex items-center justify-center text-slate-300 text-sm">
      Carregando Proflux Tecnologia...
    </div>
  );
}
