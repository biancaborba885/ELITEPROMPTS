import type { Metadata } from 'next';
import {
  Bricolage_Grotesque,
  Plus_Jakarta_Sans,
  JetBrains_Mono,
} from 'next/font/google';
import './globals.css';

const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Biblioteca de Prompts — +700 Prompts e Geradores de IA',
  description:
    'Biblioteca de Prompts com mais de 700 prompts testados, referências visuais em 9:16 e horizontal e geradores com IA.',
  openGraph: {
    title: 'Biblioteca de Prompts — +700 Prompts e Geradores de IA',
    description:
      'Biblioteca de Prompts com mais de 700 prompts testados, referências visuais em 9:16 e horizontal e geradores com IA.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Biblioteca de Prompts — +700 Prompts e Geradores de IA',
    description:
      'Biblioteca de Prompts com mais de 700 prompts testados, referências visuais em 9:16 e horizontal e geradores com IA.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="pt-BR"
      className={`${bricolage.variable} ${jakarta.variable} ${jetbrains.variable}`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#080808] text-[#f5f2f3] antialiased selection:bg-[#f12b3d] selection:text-white"
      >
        {children}
      </body>
    </html>
  );
}
