'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Heart,
  Home,
  Loader2,
  Settings,
  Wand2,
} from 'lucide-react';
import { PromptItem, SITE_NAME } from '@/lib/prompts-seed';
import { AuthProvider, useAuth } from '@/components/AuthProvider';
import { MemberTab, TopNav } from '@/components/TopNav';
import { SalesLanding } from '@/components/SalesLanding';
import { PaywallGate } from '@/components/PaywallGate';
import { PromptGallery } from '@/components/PromptGallery';
import { AiGenerators, GeneratorTemplateSeed } from '@/components/AiGenerators';
import { AdminPanel } from '@/components/AdminPanel';
import { AccountModal } from '@/components/AccountModal';
import { Toast, ToastState } from '@/components/Toast';

function BibliotecaWorkspace() {
  const {
    user,
    profile,
    isAdmin,
    hasActiveAccess,
    loading,
    signingIn,
    authError,
    needsAdminSetup,
    loginWithEmailPassword,
    claimAdminPassword,
    resetAdminSetup,
    logout,
    updateDisplayName,
    refreshProfile,
    getIdToken,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<MemberTab>('library');
  const [accountOpen, setAccountOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [templateSeed, setTemplateSeed] =
    useState<GeneratorTemplateSeed | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [prompts, setPrompts] = useState<PromptItem[]>([]);
  const [loadedPromptsForUid, setLoadedPromptsForUid] = useState<string | null>(
    null
  );
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());

  const notify = useCallback(
    (message: string, variant: 'success' | 'error' = 'success') => {
      setToast({ message, variant });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setToast(null), 2600);
    },
    []
  );

  const fetchPrompts = useCallback(async () => {
    const token = await getIdToken();
    if (!token || !user || !hasActiveAccess) return;

    try {
      const res = await fetch('/api/prompts', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        await refreshProfile();
        return;
      }
      if (!res.ok) return;

      const data = (await res.json()) as {
        prompts?: PromptItem[];
        favoriteIds?: string[];
      };
      setPrompts(data.prompts || []);
      setFavoriteIds(new Set(data.favoriteIds || []));
      setLoadedPromptsForUid(user.uid);
    } catch {
      setLoadedPromptsForUid(user.uid);
    }
  }, [getIdToken, user, hasActiveAccess, refreshProfile]);

  // Automatically sync prompts whenever user signs in, switches tab, returns to window, or while active
  useEffect(() => {
    if (!user || !hasActiveAccess) return;

    const timer = setTimeout(() => {
      void fetchPrompts();
    }, 0);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchPrompts();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    const interval = setInterval(() => {
      void fetchPrompts();
    }, 12000);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [user, hasActiveAccess, activeTab, fetchPrompts]);

  const visiblePrompts = user && hasActiveAccess ? prompts : [];
  const visibleFavorites =
    user && hasActiveAccess ? favoriteIds : new Set<string>();
  const loadingPrompts =
    Boolean(user && hasActiveAccess) && loadedPromptsForUid !== user?.uid;

  const handleToggleFavorite = useCallback(
    async (prompt: PromptItem) => {
      const token = await getIdToken();
      if (!token || !user || !hasActiveAccess) return;

      const wasFavorite = favoriteIds.has(prompt.id);
      const nextActive = !wasFavorite;

      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (nextActive) {
          next.add(prompt.id);
        } else {
          next.delete(prompt.id);
        }
        return next;
      });

      try {
        const res = await fetch('/api/favorites', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            promptId: prompt.id,
            active: nextActive,
          }),
        });
        if (!res.ok) {
          throw new Error('favorite_failed');
        }
        notify(
          nextActive
            ? 'Prompt salvo nos favoritos.'
            : 'Removido dos favoritos.'
        );
      } catch {
        setFavoriteIds((prev) => {
          const revert = new Set(prev);
          if (wasFavorite) {
            revert.add(prompt.id);
          } else {
            revert.delete(prompt.id);
          }
          return revert;
        });
        notify('Não foi possível atualizar os favoritos.', 'error');
      }
    },
    [getIdToken, user, hasActiveAccess, favoriteIds, notify]
  );

  const handleUseAsTemplate = useCallback((prompt: PromptItem) => {
    setTemplateSeed({
      subject: prompt.title,
      details: `Baseado no estilo ${prompt.category} (${prompt.typeLabel}): ${prompt.promptText}`,
      nonce: Date.now(),
    });
    setActiveTab('generators');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleFocusLogin = useCallback(() => {
    const loginSection = document.getElementById('entrar');
    if (loginSection) {
      loginSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const input = document.getElementById('login-email');
    if (input instanceof HTMLInputElement) {
      setTimeout(() => input.focus(), 200);
    }
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#080808] flex flex-col items-center justify-center gap-3 text-[#d5cdd0]">
        <Loader2 className="w-6 h-6 animate-spin text-[#f12b3d]" />
        <p className="text-xs font-medium">Carregando {SITE_NAME}...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#080808] text-[#f5f2f3]">
      <TopNav
        isAuthenticated={Boolean(user)}
        hasActiveAccess={hasActiveAccess}
        isAdmin={isAdmin}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenAccount={() => setAccountOpen(true)}
        onFocusLogin={handleFocusLogin}
      />

      {!user ? (
        <SalesLanding
          onLogin={loginWithEmailPassword}
          onClaimAdmin={claimAdminPassword}
          onResetAdminSetup={resetAdminSetup}
          needsAdminSetup={needsAdminSetup}
          signingIn={signingIn}
          authError={authError}
        />
      ) : !hasActiveAccess && profile ? (
        <>
          <PaywallGate
            profile={profile}
            onRefresh={refreshProfile}
            onLogout={logout}
            onNotify={notify}
          />
          {accountOpen && (
            <AccountModal
              open={accountOpen}
              onClose={() => setAccountOpen(false)}
              profile={profile}
              isAdmin={isAdmin}
              onUpdateName={updateDisplayName}
              onLogout={logout}
              onNotify={notify}
            />
          )}
        </>
      ) : (
        <>
          <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-24 md:pb-14">
            {(activeTab === 'library' || activeTab === 'favorites') && (
              <PromptGallery
                prompts={visiblePrompts}
                loadingPrompts={loadingPrompts}
                favoriteIds={visibleFavorites}
                onToggleFavorite={handleToggleFavorite}
                onUseAsTemplate={handleUseAsTemplate}
                onlyFavorites={activeTab === 'favorites'}
                profile={profile}
                isAdmin={isAdmin}
                onNotify={notify}
              />
            )}

            {activeTab === 'generators' && (
              <AiGenerators
                key={templateSeed?.nonce ?? 0}
                userId={user.uid}
                initialTemplate={templateSeed}
                onNotify={notify}
              />
            )}

            {activeTab === 'admin' && isAdmin && (
              <AdminPanel
                prompts={visiblePrompts}
                onRefreshPrompts={fetchPrompts}
                onClose={() => setActiveTab('library')}
                onNotify={notify}
              />
            )}
          </main>

          {/* Compact mobile bottom navigation (< 15% viewport height cap) */}
          <nav
            aria-label="Navegação móvel"
            className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-[#0d0b0c]/95 backdrop-blur-md border-t border-white/10 flex items-center justify-around px-2"
          >
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1 text-[11px] font-medium whitespace-nowrap ${
                activeTab === 'library' ? 'text-[#f12b3d]' : 'text-[#a39ca0]'
              }`}
            >
              <Home className="w-4 h-4" />
              <span>Início</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('generators')}
              className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1 text-[11px] font-medium whitespace-nowrap ${
                activeTab === 'generators' ? 'text-[#f12b3d]' : 'text-[#a39ca0]'
              }`}
            >
              <Wand2 className="w-4 h-4" />
              <span>Geradores</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('favorites')}
              className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1 text-[11px] font-medium whitespace-nowrap ${
                activeTab === 'favorites' ? 'text-[#f12b3d]' : 'text-[#a39ca0]'
              }`}
            >
              <Heart className="w-4 h-4" />
              <span>Salvos</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1 text-[11px] font-medium whitespace-nowrap ${
                  activeTab === 'admin' ? 'text-[#f12b3d]' : 'text-[#a39ca0]'
                }`}
              >
                <Settings className="w-4 h-4" />
                <span>Admin</span>
              </button>
            )}
          </nav>

          {accountOpen && profile && (
            <AccountModal
              open={accountOpen}
              onClose={() => setAccountOpen(false)}
              profile={profile}
              isAdmin={isAdmin}
              onUpdateName={updateDisplayName}
              onLogout={logout}
              onNotify={notify}
            />
          )}
        </>
      )}

      <Toast toast={toast} />
    </div>
  );
}

export default function Page() {
  return (
    <AuthProvider>
      <BibliotecaWorkspace />
    </AuthProvider>
  );
}
