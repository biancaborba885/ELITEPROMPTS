'use client';

import { useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MessageCircle,
} from 'lucide-react';
import {
  HERO_STUDIO_IMAGE,
  PROMPT_CATEGORIES,
  SITE_NAME,
  SUPPORT_WHATSAPP_DISPLAY,
  SUPPORT_WHATSAPP_RAW,
  SUPPORT_WHATSAPP_URL,
} from '@/lib/prompts-seed';
import { MediaPreview } from './MediaPreview';

interface SalesLandingProps {
  onLogin: (email: string, password: string) => Promise<boolean>;
  onClaimAdmin: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<boolean>;
  onResetAdminSetup: () => void;
  needsAdminSetup: boolean;
  signingIn: boolean;
  authError: string | null;
}

export function SalesLanding({
  onLogin,
  onClaimAdmin,
  onResetAdminSetup,
  needsAdminSetup,
  signingIn,
  authError,
}: SalesLandingProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (needsAdminSetup) {
      if (password.trim().length < 4) {
        setLocalError('Escolha uma senha com pelo menos 4 caracteres.');
        return;
      }
      if (password.trim() !== confirmPassword.trim()) {
        setLocalError('As duas senhas digitadas precisam ser iguais.');
        return;
      }
      await onClaimAdmin(email, password);
      return;
    }

    if (!email.trim() || !password.trim()) {
      setLocalError('Preencha seu e-mail e senha para continuar.');
      return;
    }
    await onLogin(email, password);
  };

  const displayedError = localError || authError;

  return (
    <div className="min-h-screen bg-[#080808] text-[#f5f2f3]">
      {/* Hero Section: Library Presentation + Email & Password Login */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-12 lg:pt-16 lg:pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between gap-8">
            <div className="space-y-5">
              <p className="text-xs font-semibold tracking-wider text-[#f12b3d]">
                Mais de 700 prompts testados e prontos para copiar
              </p>
              <h1 className="text-[clamp(2.25rem,4vw,3.75rem)] font-bold leading-[1.06] tracking-tight text-white [text-wrap:balance]">
                Sua{' '}
                <span className="text-[#f12b3d]">Biblioteca de Prompts</span>{' '}
                com mais de 700 referências criativas
              </h1>
              <p className="text-base text-[#b8b0b4] leading-relaxed max-w-[62ch]">
                Um acervo completo e atualizado constantemente para criadores,
                marcas e designers gerarem fotos e vídeos ultrarrealistas em
                segundos — com referências visuais fiéis em formato vertical
                9:16 e horizontal, além de geradores inteligentes com IA.
              </p>
            </div>

            {/* Quantified Value Summary */}
            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/10">
              <div>
                <p className="text-2xl sm:text-3xl font-bold tabular-nums text-white">
                  +700
                </p>
                <p className="text-xs text-[#a39ca0] mt-1">
                  Prompts selecionados
                </p>
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-bold tabular-nums text-white">
                  {PROMPT_CATEGORIES.length}
                </p>
                <p className="text-xs text-[#a39ca0] mt-1">
                  Categorias práticas
                </p>
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-bold tabular-nums text-white">
                  9:16 &amp; 16:9
                </p>
                <p className="text-xs text-[#a39ca0] mt-1">
                  Fotos e vídeos reais
                </p>
              </div>
            </div>
          </div>

          {/* Right Column: Email & Password Login Card */}
          <div
            id="entrar"
            className="lg:col-span-5 rounded-2xl bg-[#131112] border border-white/15 p-6 sm:p-7 flex flex-col justify-between gap-5"
          >
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#f12b3d]">
                <Lock className="w-3.5 h-3.5" />
                <span>Área exclusiva para membros</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-white mt-2">
                {needsAdminSetup
                  ? 'Definir senha administrativa'
                  : 'Entrar na biblioteca'}
              </h2>
              <p className="text-xs text-[#a39ca0] mt-1 leading-relaxed">
                {needsAdminSetup
                  ? 'Primeiro acesso identificado. Cadastre uma senha para esta conta administradora entrar sempre que precisar.'
                  : 'Informe o e-mail e a senha cadastrados pelo administrador para acessar os mais de 700 prompts.'}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
                >
                  E-mail cadastrado
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (needsAdminSetup) onResetAdminSetup();
                  }}
                  placeholder="seuemail@exemplo.com"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white placeholder:text-[#736c70] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
                >
                  {needsAdminSetup ? 'Nova senha administrativa' : 'Senha'}
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={
                      needsAdminSetup ? 'new-password' : 'current-password'
                    }
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    className="w-full pl-3.5 pr-11 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white placeholder:text-[#736c70] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#a39ca0] hover:text-white"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {needsAdminSetup && (
                <div>
                  <label
                    htmlFor="login-password-confirm"
                    className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
                  >
                    Confirmar senha administrativa
                  </label>
                  <input
                    id="login-password-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repita a senha escolhida"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white placeholder:text-[#736c70] focus:outline-none"
                  />
                </div>
              )}

              {displayedError && (
                <p className="text-xs text-[#ff6b78] leading-relaxed" role="alert">
                  {displayedError}
                </p>
              )}

              <button
                type="submit"
                disabled={signingIn}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#f12b3d] hover:bg-[#d92031] disabled:opacity-60 text-sm font-semibold text-white transition-colors whitespace-nowrap"
              >
                {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {signingIn
                    ? 'Validando acesso...'
                    : needsAdminSetup
                      ? 'Confirmar senha e entrar'
                      : 'Entrar com e-mail e senha'}
                </span>
                {!signingIn && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3 text-xs">
              <span className="text-[#a39ca0]">Precisa de ajuda ou acesso?</span>
              <a
                href={SUPPORT_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-emerald-400 hover:text-emerald-300 whitespace-nowrap"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp {SUPPORT_WHATSAPP_DISPLAY}</span>
              </a>
            </div>
          </div>
        </div>

        {/* 4-column deliverables strip */}
        <div
          id="sobre"
          className="mt-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-8 border-t border-white/10"
        >
          <div className="p-4 rounded-xl bg-[#121011] border border-white/10">
            <p className="text-xs font-semibold text-[#f12b3d] tabular-nums">
              01
            </p>
            <h2 className="text-sm font-semibold text-white mt-1">
              Acervo com +700 prompts
            </h2>
            <p className="text-xs text-[#a39ca0] mt-1 leading-relaxed">
              Mais de 700 comandos prontos e organizados em{' '}
              {PROMPT_CATEGORIES.length} categorias para copiar em um clique.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#121011] border border-white/10">
            <p className="text-xs font-semibold text-[#f12b3d] tabular-nums">
              02
            </p>
            <h2 className="text-sm font-semibold text-white mt-1">
              Referências reais sem cortes
            </h2>
            <p className="text-xs text-[#a39ca0] mt-1 leading-relaxed">
              Fotos e vídeos exibidos na proporção certa: verticais em 9:16 e
              horizontais em tela ampla.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#121011] border border-white/10">
            <p className="text-xs font-semibold text-[#f12b3d] tabular-nums">
              03
            </p>
            <h2 className="text-sm font-semibold text-white mt-1">
              Geradores com IA inclusos
            </h2>
            <p className="text-xs text-[#a39ca0] mt-1 leading-relaxed">
              Crie roteiros de vídeo a partir da foto do produto, headlines e
              prompts personalizados.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#121011] border border-white/10">
            <p className="text-xs font-semibold text-[#f12b3d] tabular-nums">
              04
            </p>
            <h2 className="text-sm font-semibold text-white mt-1">
              Atualizações imediatas
            </h2>
            <p className="text-xs text-[#a39ca0] mt-1 leading-relaxed">
              Todo novo prompt adicionado pela equipe aparece automaticamente na
              página inicial da biblioteca.
            </p>
          </div>
        </div>
      </section>

      {/* Presentation & Visual Quality Showcase */}
      <section
        id="acervo"
        className="max-w-6xl mx-auto px-4 sm:px-6 py-12 border-t border-white/10"
      >
        <div
          id="ferramentas"
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch"
        >
          <div className="lg:col-span-6 relative min-h-[280px] lg:min-h-[380px] rounded-2xl overflow-hidden border border-white/10 bg-[#121011]">
            <MediaPreview
              src={HERO_STUDIO_IMAGE}
              alt="Estúdio criativo Biblioteca de Prompts"
              sizes="(max-width: 1024px) 100vw, 50vw"
              priority
              className="lg:h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
            <div className="absolute bottom-0 inset-x-0 p-6">
              <p className="text-xs font-medium text-[#d5cdd0]">
                Direção visual profissional
              </p>
              <p className="text-base font-semibold text-white mt-1">
                Resultados consistentes para campanhas, conteúdo UGC e moda
              </p>
            </div>
          </div>

          <div className="lg:col-span-6 flex flex-col justify-between gap-6">
            <div>
              <p className="text-xs font-semibold tracking-wider text-[#f12b3d]">
                Por que a {SITE_NAME} entrega mais resultado
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1.5">
                Mais de 700 prompts criados para economizar horas de tentativa e
                erro
              </h2>
              <p className="text-sm text-[#a39ca0] mt-2.5 leading-relaxed">
                Em vez de testar comandos genéricos, você escolhe a referência
                visual pronta, copia a estrutura completa com iluminação, lente
                e fidelidade de rosto/produto, e adapta com um clique nos
                geradores de IA.
              </p>
            </div>

            <div className="divide-y divide-white/10 border-y border-white/10">
              <div className="py-3.5">
                <h3 className="text-sm font-semibold text-white">
                  01. Categorias completas ({PROMPT_CATEGORIES.join(' · ')})
                </h3>
                <p className="text-xs text-[#a39ca0] mt-1 leading-relaxed">
                  Pesquisa rápida por tema, favoritos salvos na sua conta e
                  cópia imediata de cada prompt.
                </p>
              </div>
              <div className="py-3.5">
                <h3 className="text-sm font-semibold text-white">
                  02. Gerador de prompt para vídeo com foto do produto
                </h3>
                <p className="text-xs text-[#a39ca0] mt-1 leading-relaxed">
                  Envie a foto do item para a IA analisar embalagem, textura e
                  cores, criando roteiros fiéis para UGC e anúncios.
                </p>
              </div>
              <div className="py-3.5">
                <h3 className="text-sm font-semibold text-white">
                  03. Headlines de conversão e construtor sob medida
                </h3>
                <p className="text-xs text-[#a39ca0] mt-1 leading-relaxed">
                  Monte ganchos para Reels e TikTok além de prompts fotográficos
                  com cenário e iluminação personalizados.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* WhatsApp Support Section */}
      <section
        id="suporte"
        className="max-w-6xl mx-auto px-4 sm:px-6 pb-14 pt-4"
      >
        <div className="rounded-2xl bg-[#131112] border border-white/15 p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-xl">
            <p className="text-xs font-semibold text-[#f12b3d]">
              Suporte direto pelo WhatsApp
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-white">
              Ficou com alguma dúvida sobre seu acesso ou sobre a biblioteca?
            </h2>
            <p className="text-sm text-[#a39ca0] leading-relaxed">
              Fale diretamente com nosso suporte pelo WhatsApp{' '}
              <span className="font-semibold text-white tabular-nums">
                {SUPPORT_WHATSAPP_RAW}
              </span>{' '}
              para liberar seu acesso, tirar dúvidas ou solicitar ajuda com os
              prompts.
            </p>
          </div>

          <a
            href={SUPPORT_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Chamar no WhatsApp — {SUPPORT_WHATSAPP_DISPLAY}</span>
          </a>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="max-w-6xl mx-auto px-4 sm:px-6 py-8 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#8f888c]">
        <span>{SITE_NAME} — Acervo com mais de 700 prompts</span>
        <a
          href={SUPPORT_WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-white transition-colors tabular-nums"
        >
          Suporte WhatsApp: {SUPPORT_WHATSAPP_DISPLAY}
        </a>
      </footer>
    </div>
  );
}
