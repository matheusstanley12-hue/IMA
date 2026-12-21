import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'IMA Equipamentos Industriais — Plataforma de Gestão Industrial',
  description:
    'Gestão de inspeções, confiabilidade, manutenção, parque instalado e inteligência comercial.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="antialiased min-h-screen">{children}</body>
    </html>
  );
}
