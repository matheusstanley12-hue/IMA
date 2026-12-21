'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BarChart2,
  Eye,
  EyeOff,
  FileText,
  Lock,
  Network,
  Settings,
  Shield,
  User,
} from 'lucide-react';
import { apiFetch, setSession, type StoredSession } from '@/lib/api';

function ProfluxLogo() {
  return (
    <div className="flex items-center gap-3.5 select-none">
      {/* Stylized Proflux "P" with blue flow waves */}
      <svg
        width="54"
        height="48"
        viewBox="0 0 64 56"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="pfSilver" x1="8" y1="4" x2="52" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="55%" stopColor="#CBD5E1" />
            <stop offset="100%" stopColor="#94A3B8" />
          </linearGradient>
          <linearGradient id="pfBlue" x1="2" y1="22" x2="40" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
        </defs>
        <path
          d="M17 6H38C48.5 6 55 12.2 55 21.2C55 30.2 48.5 36.4 38 36.4H24.2L20.5 50H9.5L17 6ZM26.2 26.8H36.8C41.4 26.8 44.2 24.5 44.2 21.1C44.2 17.7 41.4 15.6 36.8 15.6H28.3L26.2 26.8Z"
          fill="url(#pfSilver)"
        />
        <path
          d="M4 25.5C11 20.8 21.5 20.5 33.5 23.8C24.2 24.4 15.8 26.3 8.5 30.5L4 25.5Z"
          fill="url(#pfBlue)"
        />
        <path
          d="M6.5 32.8C13.5 28.4 23.2 27.9 35.5 30.2C26.4 31.2 18.2 33.4 11.2 37.5L6.5 32.8Z"
          fill="#60A5FA"
        />
      </svg>

      <div>
        <div className="text-[28px] font-black tracking-[0.06em] leading-none">
          <span className="text-white">PRO</span>
          <span className="text-[#2B7FFF]">FLUX</span>
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <span className="h-[1px] w-5 bg-slate-500/80" />
          <span className="text-[10px] font-semibold tracking-[0.28em] text-slate-200 uppercase">
            TECNOLOGIA
          </span>
          <span className="h-[1px] w-5 bg-slate-500/80" />
        </div>
      </div>
    </div>
  );
}

function ImaLogo() {
  return (
    <div className="flex items-center justify-center gap-3.5 select-none">
      {/* Official IMA Orange Circle with Deep Navy Spool/Concave Mark */}
      <svg
        width="54"
        height="54"
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
      >
        <circle cx="50" cy="50" r="46" fill="#F96302" />
        <path
          d="M23 23 C38 30 62 30 77 23 L77 77 C62 70 38 70 23 77 Z"
          fill="#002D6B"
        />
      </svg>

      <div className="flex flex-col items-start">
        <div className="flex items-start leading-none">
          <span
            className="text-[42px] font-black tracking-[0.04em] text-[#002D6B] leading-[0.9]"
            style={{ fontStretch: 'expanded' }}
          >
            IMA
          </span>
          <span className="text-[11px] font-bold text-[#002D6B] ml-0.5 mt-0.5">®</span>
        </div>
        <span className="mt-1 text-[9.5px] font-bold tracking-[0.16em] text-[#002D6B] uppercase">
          EQUIPAMENTOS INDUSTRIAIS
        </span>
      </div>
    </div>
  );
}

const FEATURES = [
  {
    icon: FileText,
    title: 'Gestão de inspeções',
    desc: 'Planejamento e execução com mais eficiência.',
  },
  {
    icon: Settings,
    title: 'Controle de ativos',
    desc: 'Histórico, manutenções e conformidade.',
  },
  {
    icon: BarChart2,
    title: 'Indicadores em tempo real',
    desc: 'Dados para decisões mais assertivas.',
  },
  {
    icon: Network,
    title: 'Acompanhamento de processos',
    desc: 'Mais controle e rastreabilidade em todas as etapas.',
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('matheus.stanley12@gmail.com');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forgotInfo, setForgotInfo] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem('proflux_remember_email');
    if (saved) {
      setEmail(saved);
      setRememberMe(true);
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotInfo(false);
    setLoading(true);
    try {
      const data = await apiFetch<StoredSession>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setSession(data);
      if (typeof window !== 'undefined') {
        if (rememberMe) window.localStorage.setItem('proflux_remember_email', email);
        else window.localStorage.removeItem('proflux_remember_email');
      }
      if (data.user.role === 'CLIENT') {
        router.push('/portal');
      } else if (data.user.role === 'INSPECTOR') {
        router.push('/campo');
      } else {
        router.push('/app');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Usuário ou senha inválidos.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-[#F2F7FC] via-[#EAF2FB] to-[#D8E8FA] flex items-center justify-center p-4 sm:p-6">
      {/* Main Split Container with Dark Navy Outer Frame matching reference */}
      <div className="w-full max-w-[1040px] rounded-[26px] bg-[#04132B] p-[7px] shadow-[0_28px_70px_-18px_rgba(4,19,43,0.45)]">
        <div className="grid grid-cols-1 lg:grid-cols-12 rounded-[20px] overflow-hidden min-h-[600px]">
          {/* LEFT PANEL — PROFLUX DARK NAVY */}
          <div className="lg:col-span-5 relative bg-[#04132B] text-white p-8 sm:p-10 flex flex-col justify-between overflow-hidden">
            {/* Background Industrial Plant Image Overlay */}
            <div
              className="absolute inset-0 bg-cover bg-right-bottom opacity-30 pointer-events-none"
              style={{ backgroundImage: "url('/industrial-bg.jpg')" }}
            />
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  'linear-gradient(125deg, rgba(4,19,43,0.96) 0%, rgba(4,19,43,0.88) 52%, rgba(4,19,43,0.55) 100%)',
              }}
            />

            {/* Top Brand + Headline + Features */}
            <div className="relative z-10">
              <ProfluxLogo />

              <p className="mt-7 text-[17px] leading-snug font-medium text-slate-100">
                Sistema inteligente para{' '}
                <span className="text-[#3B82F6] font-bold">gestão</span> e{' '}
                <span className="text-[#3B82F6] font-bold">inspeções.</span>
              </p>

              <div className="mt-8 space-y-5">
                {FEATURES.map((feat) => {
                  const Icon = feat.icon;
                  return (
                    <div key={feat.title} className="flex items-start gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-[#0D2246]/90 border border-[#1E3A6D]/70 flex items-center justify-center shrink-0 text-slate-200">
                        <Icon className="w-4 h-4" strokeWidth={1.8} />
                      </div>
                      <div>
                        <div className="text-[13.5px] font-bold text-white leading-tight">
                          {feat.title}
                        </div>
                        <div className="text-[12px] text-slate-300/85 mt-0.5 leading-snug">
                          {feat.desc}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom Tagline */}
            <div className="relative z-10 mt-10 pt-4">
              <div className="w-8 h-[2px] bg-[#3B82F6] mb-3 rounded-full" />
              <p className="text-[13.5px] font-medium text-slate-200">
                Tecnologia que{' '}
                <span className="text-[#3B82F6] font-bold">impulsiona resultados.</span>
              </p>
            </div>
          </div>

          {/* RIGHT PANEL — WHITE LOGIN FORM WITH IMA LOGO */}
          <div className="lg:col-span-7 bg-white px-7 py-9 sm:px-14 sm:py-11 flex flex-col justify-between">
            {/* IMA Logo Centered */}
            <div className="flex justify-center pt-1 pb-4">
              <ImaLogo />
            </div>

            {/* Form Block */}
            <div className="w-full max-w-[430px] mx-auto my-auto">
              <h1 className="text-[30px] font-extrabold text-[#0B1C39] tracking-tight leading-tight">
                Bem-vindo de volta!
              </h1>
              <p className="text-[13.5px] text-slate-500 mt-1.5">
                Acesse o sistema fornecido pela{' '}
                <strong className="font-bold text-slate-700">PROFLUX</strong> para a IMA.
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                    {error}
                  </div>
                )}

                {forgotInfo && (
                  <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 text-xs">
                    Para redefinir sua senha, solicite o reset ao Administrador Proflux / IMA ou
                    contate o suporte técnico.
                  </div>
                )}

                {/* Usuário */}
                <div>
                  <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5">
                    Usuário
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Digite seu e-mail corporativo"
                      className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#EEF2F6] border border-[#E2E8F0] text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1D63DC] focus:ring-2 focus:ring-[#1D63DC]/15 transition"
                    />
                  </div>
                </div>

                {/* Senha */}
                <div>
                  <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Digite sua senha"
                      className="w-full pl-10 pr-11 py-3 rounded-xl bg-[#EEF2F6] border border-[#E2E8F0] text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1D63DC] focus:ring-2 focus:ring-[#1D63DC]/15 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label="Mostrar ou ocultar senha"
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Lembrar-me & Esqueci minha senha */}
                <div className="flex items-center justify-between pt-0.5 text-[12.5px]">
                  <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-[#1D63DC] cursor-pointer"
                    />
                    <span>Lembrar-me</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => setForgotInfo((v) => !v)}
                    className="text-[#1D63DC] hover:text-[#1449A8] font-semibold cursor-pointer"
                  >
                    Esqueci minha senha
                  </button>
                </div>

                {/* Primary Deep Navy Submit Button */}
                <button
                  type="submit"
                  disabled={loading}
                  className="mt-2 w-full relative flex items-center justify-center py-3.5 px-5 rounded-xl bg-[#0A2B5E] hover:bg-[#08224A] active:scale-[0.99] disabled:opacity-60 text-white font-bold text-[15px] shadow-[0_10px_22px_-6px_rgba(10,43,94,0.55)] transition cursor-pointer"
                >
                  <span>{loading ? 'Entrando...' : 'Entrar'}</span>
                  <ArrowRight className="w-4 h-4 absolute right-5" />
                </button>
              </form>
            </div>

            {/* Footer */}
            <div className="pt-7 text-center space-y-1">
              <div className="inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold text-[#10B981]">
                <Shield className="w-3.5 h-3.5" />
                <span>Ambiente Seguro Proflux</span>
              </div>
              <p className="text-[11px] text-slate-400">
                © 2026 PROFLUX Tecnologia. Todos os direitos reservados.
              </p>
              <a
                href="https://www.profluxtecnologia.com.br"
                target="_blank"
                rel="noreferrer"
                className="inline-block text-[11.5px] font-bold text-[#0A2B5E] hover:underline"
              >
                www.profluxtecnologia.com.br
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
