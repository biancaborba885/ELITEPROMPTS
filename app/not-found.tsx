import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#080808] px-6 text-center text-[#f5f2f3]">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#131112] p-8 shadow-2xl">
        <span className="inline-block rounded-full border border-[#f12b3d]/30 bg-[#f12b3d]/10 px-3 py-1 font-mono text-xs uppercase tracking-widest text-[#f12b3d]">
          404
        </span>
        <h1 className="mt-4 font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight text-white">
          Página não encontrada
        </h1>
        <p className="mt-2 text-sm text-white/60">
          O conteúdo que você tentou acessar não existe ou foi movido.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-[#f12b3d] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#d82233]"
        >
          Voltar para o início
        </Link>
      </div>
    </main>
  );
}
