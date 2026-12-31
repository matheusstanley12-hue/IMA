'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  ChevronDown,
  ClipboardList,
  Factory,
  FileText,
  Home,
  LogOut,
  MapPin,
  Menu,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { clearSession, getSession, type StoredSession } from '@/lib/api';

const NAV_ITEMS = [
  { href: '/app', label: 'Dashboard Gerencial', icon: BarChart3 },
  { href: '/app/mapa', label: 'Mapa de Operação', icon: MapPin },
  { href: '/app/operacional', label: 'Dashboard Operacional', icon: Activity },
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
  compact = false,
  layout = 'topnav',
  navPreset = 'dashboard',
  alertCount = 0,
  onHomeClick,
  topNavServiceActions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  compact?: boolean;
  layout?: 'sidebar' | 'topnav';
  navPreset?: 'assets' | 'dashboard';
  alertCount?: number;
  onHomeClick?: () => void;
  topNavServiceActions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSessionState] = useState<StoredSession | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<'indicadores' | 'planejamento' | 'servicos' | 'user' | null>(null);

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

  if (layout === 'topnav') {
    return (
      <div
        className="min-h-screen flex flex-col bg-[#EDF2F7] text-slate-900"
        onClick={() => openDropdown && setOpenDropdown(null)}
      >
        {/* Full-Width Dark Navy Top Header Bar — Exact 1:1 Match to Reference */}
        <header className="h-[60px] bg-gradient-to-r from-[#041F3E] via-[#082E58] to-[#052345] text-white px-4 sm:px-5 flex items-center justify-between border-b border-[#03162D] shadow-sm sticky top-0 z-30">
          {/* Left Branding: Official Proflux | Official IMA | Title & Subtitle */}
          <div className="flex items-center min-w-0">
            {/* Proflux Logo */}
            <Link href="/app" className="flex items-center shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo-proflux.png"
                alt="Proflux Tecnologia"
                className="h-[34px] w-auto object-contain select-none"
              />
            </Link>

            <span className="hidden md:block h-8 w-px bg-white/20 mx-3.5 shrink-0" />

            {/* IMA Equipamentos Industriais Logo */}
            <Link href="/app" className="hidden md:flex items-center shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo-ima.png"
                alt="IMA Equipamentos Industriais"
                className="h-[34px] w-auto object-contain select-none"
              />
            </Link>

            <span className="hidden lg:block h-8 w-px bg-white/20 mx-3.5 shrink-0" />

            {/* Title & Subtitle */}
            <div className="hidden lg:flex flex-col min-w-0">
              <h1 className="text-[16.5px] font-bold text-white leading-tight truncate">
                {title}
              </h1>
              {subtitle && (
                <p className="text-[12px] text-[#C2D6EC] leading-tight truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          {/* Right Navigation Links */}
          {navPreset === 'dashboard' ? (
            <div className="flex items-center gap-1 sm:gap-2 text-[11px] font-semibold shrink-0">
              <Link
                href="/app"
                className={`flex flex-col items-center justify-center px-2.5 sm:px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                  pathname === '/app'
                    ? 'bg-[#1D4E89] text-white shadow-inner border border-white/15'
                    : 'text-white/85 hover:text-white hover:bg-white/10'
                }`}
              >
                <Home className="w-[17px] h-[17px] mb-0.5 fill-current" />
                <span>Dashboard</span>
              </Link>

              <Link
                href="/app/mapa"
                title="Mapa de Operação"
                className={`flex flex-col items-center justify-center px-2.5 py-1.5 rounded-lg transition whitespace-nowrap ${
                  pathname === '/app/mapa'
                    ? 'bg-[#1D4E89] text-white shadow-inner border border-white/15'
                    : 'text-white/85 hover:text-white hover:bg-white/10'
                }`}
              >
                <MapPin className="w-[17px] h-[17px] mb-0.5 text-[#F96302]" />
                <span>Mapa</span>
              </Link>

              <Link
                href="/app/cadastros"
                className={`flex flex-col items-center justify-center px-2.5 py-1.5 rounded-lg transition whitespace-nowrap ${
                  pathname === '/app/cadastros'
                    ? 'bg-[#1D4E89] text-white shadow-inner border border-white/15'
                    : 'text-white/85 hover:text-white hover:bg-white/10'
                }`}
              >
                <BarChart3 className="w-[18px] h-[18px] mb-0.5" />
                <span>Ativos</span>
              </Link>

              {/* Serviços Dropdown */}
              <div
                className="relative"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenDropdown((v) => (v === 'servicos' ? null : 'servicos'));
                }}
              >
                <button
                  type="button"
                  className={`flex flex-col items-center justify-center px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    pathname !== '/app' && pathname !== '/app/cadastros' && pathname !== '/app/mapa'
                      ? 'bg-[#1D4E89] text-white shadow-inner border border-white/15'
                      : 'text-white/85 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Wrench className="w-[18px] h-[18px] mb-0.5" />
                  <span>Serviços</span>
                </button>
                {openDropdown === 'servicos' && (
                  <div className="absolute right-0 top-12 w-60 rounded-xl bg-white text-slate-800 border border-slate-200 shadow-xl py-1.5 text-xs z-50">
                    {topNavServiceActions && (
                      <>
                        <div onClick={() => setOpenDropdown(null)}>{topNavServiceActions}</div>
                        <div className="my-1 border-t border-slate-100" />
                      </>
                    )}
                    <Link href="/app/mapa" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold text-[#F96302]">
                      <MapPin className="w-3.5 h-3.5" />
                      Mapa de Operação
                    </Link>
                    <Link href="/app/ordens" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                      <Wrench className="w-3.5 h-3.5 text-[#0D6EFD]" />
                      Ordens de Serviço
                    </Link>
                    <Link href="/app/operacional" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                      <Activity className="w-3.5 h-3.5 text-[#0D6EFD]" />
                      Dashboard Operacional
                    </Link>
                    <Link href="/app/confiabilidade" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                      <Activity className="w-3.5 h-3.5 text-[#0D6EFD]" />
                      Engenharia de Confiabilidade
                    </Link>
                    <Link href="/app/alertas" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                      Alertas Inteligentes
                    </Link>
                    <Link href="/app/parque" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                      <Factory className="w-3.5 h-3.5 text-[#0D6EFD]" />
                      Parque Instalado
                    </Link>
                    <Link href="/app/comercial" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                      <TrendingUp className="w-3.5 h-3.5 text-[#0D6EFD]" />
                      Inteligência Comercial
                    </Link>
                    <Link href="/app/relatorios" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                      <FileText className="w-3.5 h-3.5 text-[#0D6EFD]" />
                      Relatórios Técnicos (PDF)
                    </Link>
                    <Link href="/app/formularios" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                      <ClipboardList className="w-3.5 h-3.5 text-[#0D6EFD]" />
                      Formulários & Acessos
                    </Link>
                    <Link href="/campo" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold text-sky-700">
                      <Smartphone className="w-3.5 h-3.5" />
                      App Campo (Offline)
                    </Link>
                    <a
                      href="/downloads/ima-campo.apk"
                      download="IMA-Campo-v1.0.apk"
                      className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-orange-50 font-semibold text-[#F96302]"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      Baixar APK Android (IMA Campo)
                    </a>
                  </div>
                )}
              </div>

              <Link
                href={session.user.role === 'ADMIN' ? '/portal' : '/app/cadastros'}
                className="flex flex-col items-center justify-center px-3 py-1.5 rounded-lg text-white/85 hover:text-white hover:bg-white/10 transition"
              >
                <Users className="w-[18px] h-[18px] mb-0.5" />
                <span>Clientes</span>
              </Link>

              {/* User Avatar + Chevron */}
              <div
                className="relative pl-1"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenDropdown((v) => (v === 'user' ? null : 'user'));
                }}
              >
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-white hover:text-sky-200 transition cursor-pointer"
                >
                  <span className="w-8 h-8 rounded-full bg-white text-[#082C54] inline-flex items-center justify-center shadow-sm">
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="12" cy="8.5" r="4" />
                      <path d="M5 19.5C5.8 15.8 8.5 14 12 14C15.5 14 18.2 15.8 19 19.5H5Z" />
                    </svg>
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-white/85" />
                </button>

                {openDropdown === 'user' && (
                  <div className="absolute right-0 top-11 w-60 rounded-xl bg-white text-slate-800 border border-slate-200 shadow-xl py-2 text-xs z-50">
                    <div className="px-3.5 py-2 border-b border-slate-100">
                      <div className="font-bold text-slate-900 truncate">{session.user.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">{session.user.email}</div>
                    </div>
                    {session.user.role === 'ADMIN' && (
                      <Link
                        href="/portal"
                        className="flex items-center gap-2 px-3.5 py-2 hover:bg-slate-50 font-semibold text-emerald-700"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Visualizar Portal do Cliente
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-3.5 py-2 hover:bg-red-50 font-semibold text-red-600 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sair da Plataforma
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 sm:gap-4 lg:gap-6 text-[12px] sm:text-[13px] font-medium shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (onHomeClick) onHomeClick();
                  else router.push('/app');
                }}
                className="inline-flex items-center gap-1.5 text-white/95 hover:text-sky-200 transition cursor-pointer"
              >
                <Home className="w-4 h-4 fill-white/90 text-white" />
                <span className="hidden sm:inline">Início</span>
              </button>

            {/* Indicadores Dropdown */}
            <div
              className="relative"
              onClick={(e) => {
                e.stopPropagation();
                setOpenDropdown((v) => (v === 'indicadores' ? null : 'indicadores'));
              }}
            >
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-white/95 hover:text-sky-200 transition cursor-pointer"
              >
                <BarChart3 className="w-4 h-4" />
                <span>Indicadores</span>
              </button>
              {openDropdown === 'indicadores' && (
                <div className="absolute right-0 top-9 w-56 rounded-xl bg-white text-slate-800 border border-slate-200 shadow-xl py-1.5 text-xs z-50">
                  <Link href="/app" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                    <BarChart3 className="w-3.5 h-3.5 text-[#0D6EFD]" />
                    Dashboard Gerencial
                  </Link>
                  <Link href="/app/mapa" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold text-[#F96302]">
                    <MapPin className="w-3.5 h-3.5" />
                    Mapa de Operação (Brasil)
                  </Link>
                  <Link href="/app/operacional" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                    <Activity className="w-3.5 h-3.5 text-[#0D6EFD]" />
                    Dashboard Operacional
                  </Link>
                  <Link href="/app/confiabilidade" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                    <Activity className="w-3.5 h-3.5 text-[#0D6EFD]" />
                    Engenharia de Confiabilidade
                  </Link>
                  <Link href="/app/parque" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                    <Factory className="w-3.5 h-3.5 text-[#0D6EFD]" />
                    Parque Instalado
                  </Link>
                  <Link href="/app/comercial" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                    <TrendingUp className="w-3.5 h-3.5 text-[#0D6EFD]" />
                    Inteligência Comercial
                  </Link>
                </div>
              )}
            </div>

            {/* Planejamento Dropdown */}
            <div
              className="relative"
              onClick={(e) => {
                e.stopPropagation();
                setOpenDropdown((v) => (v === 'planejamento' ? null : 'planejamento'));
              }}
            >
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-white/95 hover:text-sky-200 transition cursor-pointer"
              >
                <Calendar className="w-4 h-4" />
                <span>Planejamento</span>
              </button>
              {openDropdown === 'planejamento' && (
                <div className="absolute right-0 top-9 w-56 rounded-xl bg-white text-slate-800 border border-slate-200 shadow-xl py-1.5 text-xs z-50">
                  <Link href="/app/ordens" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                    <Wrench className="w-3.5 h-3.5 text-[#0D6EFD]" />
                    Ordens de Serviço
                  </Link>
                  <Link href="/app/alertas" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                    Alertas Inteligentes
                  </Link>
                </div>
              )}
            </div>

            {/* Serviços Dropdown */}
            <div
              className="relative"
              onClick={(e) => {
                e.stopPropagation();
                setOpenDropdown((v) => (v === 'servicos' ? null : 'servicos'));
              }}
            >
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-white/95 hover:text-sky-200 transition cursor-pointer"
              >
                <Wrench className="w-4 h-4" />
                <span>Serviços</span>
              </button>
              {openDropdown === 'servicos' && (
                <div className="absolute right-0 top-9 w-60 rounded-xl bg-white text-slate-800 border border-slate-200 shadow-xl py-1.5 text-xs z-50">
                  {topNavServiceActions && (
                    <>
                      <div onClick={() => setOpenDropdown(null)}>{topNavServiceActions}</div>
                      <div className="my-1 border-t border-slate-100" />
                    </>
                  )}
                  <Link href="/app/relatorios" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                    <FileText className="w-3.5 h-3.5 text-[#0D6EFD]" />
                    Relatórios Técnicos (PDF)
                  </Link>
                  <Link href="/app/formularios" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold">
                    <ClipboardList className="w-3.5 h-3.5 text-[#0D6EFD]" />
                    Formulários & Acessos
                  </Link>
                  <Link href="/campo" className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 font-semibold text-sky-700">
                    <Smartphone className="w-3.5 h-3.5" />
                    App Campo (Offline)
                  </Link>
                  <a
                    href="/downloads/ima-campo.apk"
                    download="IMA-Campo-v1.0.apk"
                    className="flex items-center gap-2.5 px-3.5 py-2 hover:bg-orange-50 font-semibold text-[#F96302]"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    Baixar APK Android (IMA Campo)
                  </a>
                </div>
              )}
            </div>

            {/* Notification Bell (shown with badge when alertCount > 0, or subtle link to Alertas) */}
            {alertCount > 0 && (
              <Link
                href="/app/alertas"
                title="Alertas Inteligentes"
                className="relative text-white/95 hover:text-sky-200 transition"
              >
                <Bell className="w-4 h-4 fill-white/90" />
                <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-extrabold inline-flex items-center justify-center leading-none">
                  {alertCount}
                </span>
              </Link>
            )}

            {/* User Avatar + Chevron */}
            <div
              className="relative"
              onClick={(e) => {
                e.stopPropagation();
                setOpenDropdown((v) => (v === 'user' ? null : 'user'));
              }}
            >
              <button
                type="button"
                className="inline-flex items-center gap-1 text-white hover:text-sky-200 transition cursor-pointer"
              >
                <span className="w-7 h-7 rounded-full bg-white text-[#082C54] inline-flex items-center justify-center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="12" cy="8.5" r="4" />
                    <path d="M5 19.5C5.8 15.8 8.5 14 12 14C15.5 14 18.2 15.8 19 19.5H5Z" />
                  </svg>
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-white/85" />
              </button>

              {openDropdown === 'user' && (
                <div className="absolute right-0 top-10 w-60 rounded-xl bg-white text-slate-800 border border-slate-200 shadow-xl py-2 text-xs z-50">
                  <div className="px-3.5 py-2 border-b border-slate-100">
                    <div className="font-bold text-slate-900 truncate">{session.user.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{session.user.email}</div>
                  </div>
                  {session.user.role === 'ADMIN' && (
                    <Link
                      href="/portal"
                      className="flex items-center gap-2 px-3.5 py-2 hover:bg-slate-50 font-semibold text-emerald-700"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Visualizar Portal do Cliente
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2 px-3.5 py-2 hover:bg-red-50 font-semibold text-red-600 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sair da Plataforma
                  </button>
                </div>
              )}
            </div>
          </div>
          )}
        </header>

        <main className="flex-1 p-2.5 sm:p-3 w-full max-w-[1920px] mx-auto">
          {actions && (
            <div className="mb-3 bg-white rounded-xl border border-slate-200/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
              <div className="text-xs font-semibold text-slate-600">
                <strong className="text-slate-900">{title}</strong>
                {subtitle ? <span className="ml-2 text-slate-500 font-normal">— {subtitle}</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">{actions}</div>
            </div>
          )}
          {children}
        </main>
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
          <Link href="/app" className="flex items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo-ima.png"
              alt="IMA Equipamentos Industriais"
              className="h-9 w-auto object-contain select-none"
            />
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
            <a
              href="/downloads/ima-campo.apk"
              download="IMA-Campo-v1.0.apk"
              onClick={() => setMobileOpen(false)}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold text-[#F96302] hover:bg-slate-800/80"
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>Baixar APK Android</span>
            </a>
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

        <main
          className={
            compact
              ? 'flex-1 p-3 sm:p-3.5 max-w-[1800px] w-full mx-auto'
              : 'flex-1 p-5 sm:p-6 max-w-[1600px] w-full mx-auto'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
