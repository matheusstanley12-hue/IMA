'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  ClipboardList,
  Factory,
  FileText,
  LogOut,
  Menu,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import { clearSession, getSession, type StoredSession } from '@/lib/api';

const NAV_ITEMS = [
  { href: '/app', label: 'Dashboard Operacional', icon: BarChart3 },
  { href: '/app/cadastros', label: 'Cadastros & Ativos', icon: Building2 },
  { href: '/app/ordens', label: 'Ordens de Serviço', icon: Wrench },
  { href: '/app/confiabilidade', label: 'Confiabilidade', icon: Activity },
  { href: '/app/alertas', label: 'Alertas Inteligentes', icon: AlertTriangle },
  { href: '/app/parque', label: 'Parque Instalado', icon: Factory },
  { href: '/app/comercial', label: 'Inteligência Comercial', icon: TrendingUp },
  { href: '/app/relatorios', label: 'Relatórios Técnicos', icon: FileText },
  { href: '/app/formularios', label: 'Formulários & Acessos', icon: ClipboardList },
];

export function AppShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSessionState] = useState<StoredSession | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace('/login');
      return;
    }
    if (s.user.role === 'CLIENT') {
      router.replace('/portal');
      return;
    }
    setSessionState(s);
  }, [router]);

  const handleLogout = () => {
    clearSession();
    router.replace('/login');
  };

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#04132B] text-slate-300 text-sm">
        Carregando ambiente IMA...
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-100 text-slate-900">
      {/* Mobile Overlay */}
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 bg-slate-950/60 z-30 lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#04132B] text-slate-200 flex flex-col transition-transform lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80">
          <Link href="/app" className="flex items-center gap-2.5">
            <svg width="32" height="32" viewBox="0 0 100 100" fill="none" className="shrink-0">
              <circle cx="50" cy="50" r="46" fill="#F96302" />
              <path d="M23 23 C38 30 62 30 77 23 L77 77 C62 70 38 70 23 77 Z" fill="#002D6B" />
            </svg>
            <div className="flex flex-col leading-none">
              <div className="flex items-start">
                <span className="text-[22px] font-black tracking-[0.06em] text-white leading-[0.9]">
                  IMA
                </span>
                <span className="text-[8px] font-bold text-slate-300 ml-0.5">®</span>
              </div>
              <span className="text-[7.5px] font-semibold uppercase tracking-[0.14em] text-slate-300 mt-1">
                EQUIPAMENTOS INDUSTRIAIS
              </span>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#2B7FFF] text-white font-semibold shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          <div className="pt-4 mt-4 border-t border-slate-800 space-y-1">
            <Link
              href="/campo"
              onClick={() => setMobileOpen(false)}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-sky-400 hover:bg-slate-800/80"
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>App Campo (Offline)</span>
            </Link>
            {session.user.role === 'ADMIN' && (
              <Link
                href="/portal"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-emerald-400 hover:bg-slate-800/80"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Visualizar Portal Cliente</span>
              </Link>
            )}
          </div>
        </nav>

        <div className="p-4 border-t border-slate-800 bg-slate-950/60">
          <div className="text-xs font-semibold text-white truncate">{session.user.name}</div>
          <div className="text-[11px] text-slate-400 truncate">{session.user.email}</div>
          <div className="mt-2 flex items-center justify-between">
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-[#F96302]">
              {session.user.role}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-400 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-16 bg-white border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-lg font-bold text-slate-900 leading-tight">{title}</h1>
              {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-3">
            {actions}
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-full">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              API & PostgreSQL Online
            </div>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
