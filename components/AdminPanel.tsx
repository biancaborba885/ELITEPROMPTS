'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Eye,
  EyeOff,
  Film,
  ImageIcon,
  Infinity as InfinityIcon,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AdminMemberView,
  FIELD_LIMITS,
  MediaType,
  PROMPT_CATEGORIES,
  PromptCategory,
  PromptItem,
} from '@/lib/prompts-seed';
import { useAuth } from './AuthProvider';
import { MediaPreview } from './MediaPreview';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const ALLOWED_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
]);

type DurationChoice =
  | '7'
  | '15'
  | '30'
  | '90'
  | '180'
  | '365'
  | 'custom'
  | 'lifetime';

type MemberRowDurationChoice = DurationChoice | 'expire';

const DURATION_OPTIONS: { value: DurationChoice; label: string }[] = [
  { value: '7', label: '7 dias' },
  { value: '15', label: '15 dias' },
  { value: '30', label: '30 dias' },
  { value: '90', label: '90 dias' },
  { value: '180', label: '180 dias' },
  { value: '365', label: '365 dias' },
  { value: 'custom', label: 'Personalizado' },
  { value: 'lifetime', label: 'Vitalício' },
];

function detectMediaTypeFromFile(file: File): MediaType {
  if (file.type.toLowerCase().startsWith('video/')) return 'video';
  if (/\.(mp4|webm|mov|ogv)$/i.test(file.name)) return 'video';
  return 'image';
}

function formatFileSizeMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

function resolveDurationSpec(
  choice: MemberRowDurationChoice,
  customDaysRaw: string
): {
  durationMode: 'days' | 'lifetime';
  durationDays: number;
  label: string;
  expirySummary: string;
} {
  if (choice === 'lifetime') {
    return {
      durationMode: 'lifetime',
      durationDays: 0,
      label: 'Acesso vitalício',
      expirySummary: 'Sem data de expiração (acesso permanente)',
    };
  }
  if (choice === 'expire') {
    return {
      durationMode: 'days',
      durationDays: 0,
      label: 'Expirar acesso agora',
      expirySummary: 'O acesso será encerrado imediatamente',
    };
  }
  const parsed =
    choice === 'custom'
      ? Math.min(3650, Math.max(1, Math.round(Number(customDaysRaw) || 30)))
      : Number(choice);
  const expDate = new Date(Date.now() + parsed * 86400000).toLocaleDateString(
    'pt-BR'
  );
  return {
    durationMode: 'days',
    durationDays: parsed,
    label: `${parsed} ${parsed === 1 ? 'dia' : 'dias'}`,
    expirySummary: `Válido por ${parsed} ${parsed === 1 ? 'dia' : 'dias'} (até ${expDate})`,
  };
}

interface AdminPanelProps {
  prompts: PromptItem[];
  onRefreshPrompts: () => Promise<void>;
  onClose: () => void;
  onNotify: (msg: string, variant?: 'success' | 'error') => void;
}

export function AdminPanel({
  prompts,
  onRefreshPrompts,
  onClose,
  onNotify,
}: AdminPanelProps) {
  const { getIdToken } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);

  // Prompt Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PromptCategory>('POV');
  const [typeLabel, setTypeLabel] = useState('Moda');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [existingMediaUrl, setExistingMediaUrl] = useState<string>('');
  const [existingMediaType, setExistingMediaType] =
    useState<MediaType>('image');
  const [promptText, setPromptText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [syncingSupabase, setSyncingSupabase] = useState(false);
  const [confirmDeletePromptId, setConfirmDeletePromptId] = useState<
    string | null
  >(null);

  // Member Creation Form state
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberPassword, setNewMemberPassword] = useState('');
  const [showNewMemberPassword, setShowNewMemberPassword] = useState(true);
  const [newDurationChoice, setNewDurationChoice] =
    useState<DurationChoice>('90');
  const [newCustomDays, setNewCustomDays] = useState('60');
  const [newDurationConfirmed, setNewDurationConfirmed] = useState(false);
  const [savingMember, setSavingMember] = useState(false);

  // Members list & row action states
  const [members, setMembers] = useState<AdminMemberView[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [visiblePasswords, setVisiblePasswords] = useState<Set<string>>(
    new Set()
  );
  const [rowDurationChoice, setRowDurationChoice] = useState<
    Record<string, MemberRowDurationChoice>
  >({});
  const [rowCustomDays, setRowCustomDays] = useState<Record<string, string>>(
    {}
  );
  const [confirmRowDurationUid, setConfirmRowDurationUid] = useState<
    string | null
  >(null);
  const [editingPasswordUid, setEditingPasswordUid] = useState<string | null>(
    null
  );
  const [editingPasswordValue, setEditingPasswordValue] = useState('');
  const [confirmBlockUid, setConfirmBlockUid] = useState<string | null>(null);
  const [confirmDeleteMemberUid, setConfirmDeleteMemberUid] = useState<
    string | null
  >(null);
  const [busyMemberUid, setBusyMemberUid] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const fetchMembers = useCallback(async () => {
    const token = await getIdToken();
    if (!token) {
      setLoadingMembers(false);
      return;
    }
    try {
      const res = await fetch('/api/admin/members', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setLoadingMembers(false);
        return;
      }
      const data = (await res.json()) as { members?: AdminMemberView[] };
      setMembers(data.members || []);
      setNowMs(Date.now());
    } catch {
      // Ignore transient failure
    } finally {
      setLoadingMembers(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchMembers();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchMembers]);

  const clearSelectedFile = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setSelectedFile(null);
    setPreviewObjectUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCategory('POV');
    setTypeLabel('Moda');
    clearSelectedFile();
    setExistingMediaUrl('');
    setExistingMediaType('image');
    setPromptText('');
  };

  const handleStartEdit = (item: PromptItem) => {
    clearSelectedFile();
    setEditingId(item.id);
    setTitle(item.title);
    setCategory(item.category);
    setTypeLabel(item.typeLabel);
    setExistingMediaUrl(item.mediaUrl);
    setExistingMediaType(item.mediaType);
    setPromptText(item.promptText);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGalleryFileChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const mime = file.type.toLowerCase();
    if (mime && !ALLOWED_MEDIA_MIMES.has(mime)) {
      onNotify(
        'Formato não suportado. Escolha JPG, PNG, WebP, GIF, MP4, WebM ou MOV.',
        'error'
      );
      e.target.value = '';
      return;
    }

    if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
      onNotify(
        'O arquivo da galeria deve ter no máximo 25 MB.',
        'error'
      );
      e.target.value = '';
      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(file);
    previewUrlRef.current = nextUrl;
    setSelectedFile(file);
    setPreviewObjectUrl(nextUrl);
  };

  const handleSavePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanType = typeLabel.trim() || 'Criativo';
    const cleanPrompt = promptText.trim();

    if (
      cleanTitle.length < FIELD_LIMITS.TITLE_MIN ||
      cleanTitle.length > FIELD_LIMITS.TITLE_MAX
    ) {
      onNotify('O título deve ter entre 2 e 120 caracteres.', 'error');
      return;
    }

    if (
      cleanPrompt.length < FIELD_LIMITS.PROMPT_MIN ||
      cleanPrompt.length > FIELD_LIMITS.PROMPT_MAX
    ) {
      onNotify('O texto do prompt deve ter entre 10 e 4000 caracteres.', 'error');
      return;
    }

    if (!selectedFile && (!editingId || !existingMediaUrl)) {
      onNotify('Escolha uma foto ou vídeo da galeria.', 'error');
      return;
    }

    const token = await getIdToken();
    if (!token) {
      onNotify('Sessão expirada. Entre novamente.', 'error');
      return;
    }

    setSubmitting(true);

    try {
      let finalMediaUrl = existingMediaUrl;
      let finalMediaType: MediaType = existingMediaType;

      if (selectedFile) {
        setUploadingMedia(true);
        const formData = new FormData();
        formData.append('file', selectedFile);

        const uploadRes = await fetch('/api/media/upload', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });

        const uploadData = (await uploadRes.json().catch(() => ({}))) as {
          url?: string;
          mediaType?: MediaType;
          error?: string;
        };

        if (!uploadRes.ok || !uploadData.url || !uploadData.mediaType) {
          onNotify(
            uploadData.error || 'Falha ao enviar a foto ou vídeo da galeria.',
            'error'
          );
          return;
        }

        finalMediaUrl = uploadData.url;
        finalMediaType = uploadData.mediaType;
        setUploadingMedia(false);
      }

      const res = await fetch('/api/prompts', {
        method: editingId ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: editingId || undefined,
          title: cleanTitle,
          category,
          typeLabel: cleanType.slice(0, FIELD_LIMITS.TYPE_LABEL_MAX),
          mediaUrl: finalMediaUrl,
          mediaType: finalMediaType,
          promptText: cleanPrompt,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(data.error || 'Não foi possível salvar o prompt.', 'error');
        return;
      }

      await onRefreshPrompts();
      resetForm();
      onNotify(
        editingId
          ? 'Prompt atualizado na biblioteca.'
          : 'Prompt publicado para todos os membros!'
      );
    } catch {
      onNotify('Falha ao salvar o prompt.', 'error');
    } finally {
      setUploadingMedia(false);
      setSubmitting(false);
    }
  };

  const handleDeletePrompt = async (id: string) => {
    const token = await getIdToken();
    if (!token) return;

    try {
      const res = await fetch(`/api/prompts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        onNotify('Não foi possível excluir o prompt.', 'error');
        return;
      }
      if (editingId === id) resetForm();
      setConfirmDeletePromptId(null);
      await onRefreshPrompts();
      onNotify('Prompt removido da biblioteca.');
    } catch {
      onNotify('Falha ao excluir o prompt.', 'error');
    }
  };

  const handleSeedDefaults = async () => {
    const token = await getIdToken();
    if (!token) return;
    setSeeding(true);
    try {
      const res = await fetch('/api/prompts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'seed_defaults' }),
      });
      if (!res.ok) {
        onNotify('Falha ao sincronizar catálogo base.', 'error');
        return;
      }
      await onRefreshPrompts();
      onNotify('Prompts iniciais sincronizados na biblioteca.');
    } catch {
      onNotify('Falha ao sincronizar catálogo base.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleSyncSupabaseAll = async () => {
    setSyncingSupabase(true);
    try {
      const token = await getIdToken();
      if (!token) {
        onNotify('Sessão expirada. Entre novamente.', 'error');
        return;
      }

      const res = await fetch('/api/supabase/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'sync_all',
          prompts: prompts.map((p) => ({
            id: p.id,
            title: p.title,
            category: p.category,
            typeLabel: p.typeLabel,
            mediaUrl: p.mediaUrl,
            mediaType: p.mediaType,
            promptText: p.promptText,
            authorId: p.authorId,
          })),
          members: members.map((m) => ({
            uid: m.uid,
            email: m.email,
            displayName: m.displayName,
            planStatus: m.blocked ? 'expired' : m.planStatus,
            accessExpiresAtIso: m.accessExpiresAtIso,
          })),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        skipped?: boolean;
        syncedPrompts?: number;
        syncedMembers?: number;
        error?: string;
      };

      if (!res.ok) {
        onNotify(data.error || 'Falha ao sincronizar com Supabase.', 'error');
        return;
      }

      if (data.skipped) {
        onNotify(
          'Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nos Secrets.',
          'error'
        );
        return;
      }

      onNotify(
        `Supabase sincronizado: ${data.syncedPrompts ?? 0} prompts, ${data.syncedMembers ?? 0} membros.`
      );
    } catch {
      onNotify('Não foi possível sincronizar com o Supabase.', 'error');
    } finally {
      setSyncingSupabase(false);
    }
  };

  const newDurationSpec = resolveDurationSpec(newDurationChoice, newCustomDays);

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = newMemberEmail.trim().toLowerCase();
    const cleanPassword = newMemberPassword.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      onNotify('Informe um e-mail válido para o membro.', 'error');
      return;
    }
    if (cleanPassword.length < 4) {
      onNotify('Cadastre uma senha com pelo menos 4 caracteres.', 'error');
      return;
    }
    if (!newDurationConfirmed) {
      onNotify(
        'Marque a confirmação do tempo de acesso antes de cadastrar.',
        'error'
      );
      return;
    }

    const token = await getIdToken();
    if (!token) return;

    setSavingMember(true);
    try {
      const res = await fetch('/api/admin/members', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          displayName: newMemberName.trim() || undefined,
          email: cleanEmail,
          password: cleanPassword,
          durationMode: newDurationSpec.durationMode,
          durationDays: newDurationSpec.durationDays,
          confirmed: true,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'Não foi possível cadastrar o membro.', 'error');
        return;
      }

      await fetchMembers();
      setNewMemberName('');
      setNewMemberEmail('');
      setNewMemberPassword('');
      setNewDurationConfirmed(false);
      onNotify(
        `Membro ${cleanEmail} cadastrado com ${newDurationSpec.label}. Já pode entrar com e-mail e senha.`
      );
    } catch {
      onNotify('Falha ao cadastrar membro.', 'error');
    } finally {
      setSavingMember(false);
    }
  };

  const handleApplyMemberDuration = async (member: AdminMemberView) => {
    const token = await getIdToken();
    if (!token) return;

    const choice =
      rowDurationChoice[member.uid] ??
      (member.isLifetime ? 'lifetime' : '90');
    const spec = resolveDurationSpec(
      choice,
      rowCustomDays[member.uid] ?? '60'
    );

    setBusyMemberUid(member.uid);
    try {
      const res = await fetch('/api/admin/members', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          uid: member.uid,
          action: 'set_duration',
          durationMode: spec.durationMode,
          durationDays: spec.durationDays,
          confirmed: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(data.error || 'Falha ao atualizar o tempo de acesso.', 'error');
        return;
      }
      setConfirmRowDurationUid(null);
      await fetchMembers();
      onNotify(`Tempo de ${member.email} confirmado: ${spec.label}.`);
    } catch {
      onNotify('Falha ao atualizar tempo do membro.', 'error');
    } finally {
      setBusyMemberUid(null);
    }
  };

  const handleSaveNewPassword = async (member: AdminMemberView) => {
    const cleanPass = editingPasswordValue.trim();
    if (cleanPass.length < 4) {
      onNotify('A nova senha precisa ter pelo menos 4 caracteres.', 'error');
      return;
    }
    const token = await getIdToken();
    if (!token) return;

    setBusyMemberUid(member.uid);
    try {
      const res = await fetch('/api/admin/members', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          uid: member.uid,
          action: 'update_credentials',
          password: cleanPass,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(data.error || 'Não foi possível atualizar a senha.', 'error');
        return;
      }
      setEditingPasswordUid(null);
      setEditingPasswordValue('');
      await fetchMembers();
      onNotify(`Senha de ${member.email} atualizada.`);
    } catch {
      onNotify('Falha ao atualizar senha.', 'error');
    } finally {
      setBusyMemberUid(null);
    }
  };

  const handleToggleBlocked = async (member: AdminMemberView) => {
    const token = await getIdToken();
    if (!token) return;

    const nextBlocked = !member.blocked;
    setBusyMemberUid(member.uid);
    try {
      const res = await fetch('/api/admin/members', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          uid: member.uid,
          action: 'set_blocked',
          blocked: nextBlocked,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(data.error || 'Falha ao atualizar bloqueio.', 'error');
        return;
      }
      setConfirmBlockUid(null);
      await fetchMembers();
      onNotify(
        nextBlocked
          ? `${member.email} foi bloqueado para sempre de entrar no app.`
          : `${member.email} foi desbloqueado.`
      );
    } catch {
      onNotify('Falha ao alterar bloqueio do membro.', 'error');
    } finally {
      setBusyMemberUid(null);
    }
  };

  const handleDeleteMember = async (member: AdminMemberView) => {
    const token = await getIdToken();
    if (!token) return;

    setBusyMemberUid(member.uid);
    try {
      const res = await fetch(
        `/api/admin/members?uid=${encodeURIComponent(member.uid)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(data.error || 'Não foi possível excluir o membro.', 'error');
        return;
      }
      setConfirmDeleteMemberUid(null);
      await fetchMembers();
      onNotify(`E-mail ${member.email} excluído do aplicativo.`);
    } catch {
      onNotify('Falha ao excluir membro.', 'error');
    } finally {
      setBusyMemberUid(null);
    }
  };

  const togglePasswordVisibility = (uid: string) => {
    setVisiblePasswords((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) {
        next.delete(uid);
      } else {
        next.add(uid);
      }
      return next;
    });
  };

  const activeMembersCount = members.filter(
    (m) =>
      !m.blocked &&
      (m.isLifetime || Date.parse(m.accessExpiresAtIso) > nowMs)
  ).length;
  const blockedOrExpiredCount = members.length - activeMembersCount;

  return (
    <div className="space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-wider text-[#f12b3d]">
            Administração
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold text-white mt-1">
            Painel administrador
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleSyncSupabaseAll}
            disabled={syncingSupabase}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#161315] border border-white/15 hover:border-white/30 text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            <Database
              className={`w-3.5 h-3.5 text-[#f12b3d] ${syncingSupabase ? 'animate-pulse' : ''}`}
            />
            <span>
              {syncingSupabase ? 'Sincronizando...' : 'Sincronizar Supabase'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleSeedDefaults}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#161315] border border-white/15 hover:border-white/30 text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
            <span>Sincronizar catálogo base</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-[#1c1719] border border-white/10 hover:border-white/25 text-xs font-semibold text-[#d5cdd0] transition-colors whitespace-nowrap"
          >
            Voltar à galeria
          </button>
        </div>
      </div>

      {/* Admin KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl bg-[#131112] border border-white/10 p-4">
          <p className="text-xs text-[#a39ca0]">Prompts publicados</p>
          <p className="text-2xl font-bold tabular-nums text-white mt-1">
            {prompts.length}
          </p>
        </div>
        <div className="rounded-xl bg-[#131112] border border-white/10 p-4">
          <p className="text-xs text-[#a39ca0]">Membros com acesso ativo</p>
          <p className="text-2xl font-bold tabular-nums text-emerald-400 mt-1">
            {activeMembersCount}
          </p>
        </div>
        <div className="rounded-xl bg-[#131112] border border-white/10 p-4">
          <p className="text-xs text-[#a39ca0]">Bloqueados ou expirados</p>
          <p className="text-2xl font-bold tabular-nums text-[#ff7682] mt-1">
            {blockedOrExpiredCount}
          </p>
        </div>
      </div>

      {/* Prompts Publishing & List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSavePrompt}
          className="lg:col-span-6 rounded-2xl bg-[#131112] border border-white/10 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              {editingId ? (
                <Pencil className="w-4 h-4 text-[#f12b3d]" />
              ) : (
                <Plus className="w-4 h-4 text-[#f12b3d]" />
              )}
              <h2 className="text-base font-bold text-white">
                {editingId ? 'Editar prompt' : 'Publicar novo prompt'}
              </h2>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-[#a39ca0] hover:text-white underline"
              >
                Cancelar edição
              </button>
            )}
          </div>

          <p className="text-xs text-[#a39ca0]">
            Assim que publicado, o prompt aparece automaticamente na biblioteca
            para todos os membros e administradores.
          </p>

          <div>
            <label
              htmlFor="admin-title"
              className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
            >
              Nome do prompt
            </label>
            <input
              id="admin-title"
              type="text"
              maxLength={FIELD_LIMITS.TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Editorial café da manhã ao sol"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="admin-cat"
                className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
              >
                Categoria
              </label>
              <select
                id="admin-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as PromptCategory)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 text-sm text-white focus:outline-none focus:border-[#f12b3d]"
              >
                {PROMPT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="admin-type"
                className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
              >
                Estilo / etiqueta
              </label>
              <input
                id="admin-type"
                type="text"
                maxLength={FIELD_LIMITS.TYPE_LABEL_MAX}
                value={typeLabel}
                onChange={(e) => setTypeLabel(e.target.value)}
                placeholder="Ex.: Moda"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-gallery-file"
              className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
            >
              Foto ou vídeo da galeria (vertical 9:16 ou horizontal automático)
            </label>

            <input
              ref={fileInputRef}
              id="admin-gallery-file"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,video/ogg,image/*,video/*"
              onChange={handleGalleryFileChange}
              className="sr-only"
            />

            {(() => {
              const activePreviewSrc =
                previewObjectUrl || (editingId ? existingMediaUrl : '');
              const activePreviewType: MediaType = selectedFile
                ? detectMediaTypeFromFile(selectedFile)
                : existingMediaType;

              if (activePreviewSrc) {
                return (
                  <div className="flex flex-col sm:flex-row items-start gap-4 p-3.5 rounded-xl bg-[#0a090a] border border-white/15">
                    <div className="w-28 rounded-lg overflow-hidden bg-[#1a1618] shrink-0 border border-white/10">
                      <MediaPreview
                        src={activePreviewSrc}
                        alt={title || 'Pré-visualização da mídia'}
                        mediaType={activePreviewType}
                        adaptiveOrientation
                        sizes="128px"
                      />
                    </div>

                    <div className="flex-1 min-w-0 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                        {activePreviewType === 'video' ? (
                          <Film className="w-3.5 h-3.5 text-[#f12b3d] shrink-0" />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5 text-[#f12b3d] shrink-0" />
                        )}
                        <span>
                          {activePreviewType === 'video'
                            ? 'Vídeo selecionado'
                            : 'Foto selecionada'}
                        </span>
                      </div>

                      {selectedFile ? (
                        <div className="text-[11px] text-[#a39ca0] space-y-0.5">
                          <p className="truncate text-[#d5cdd0]">
                            {selectedFile.name}
                          </p>
                          <p className="tabular-nums">
                            {formatFileSizeMb(selectedFile.size)}
                          </p>
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#a39ca0]">
                          Mídia atual publicada neste prompt.
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1c1719] border border-white/15 hover:border-white/30 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Trocar na galeria</span>
                        </button>

                        {selectedFile && (
                          <button
                            type="button"
                            onClick={clearSelectedFile}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs text-[#a39ca0] hover:text-white hover:bg-white/5 transition-colors whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Remover</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex flex-col items-center justify-center gap-2 py-7 px-4 rounded-xl bg-[#0a090a] border border-dashed border-white/20 hover:border-[#f12b3d]/70 hover:bg-[#100d0f] transition-colors text-center"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#1a1517] border border-white/10 flex items-center justify-center text-[#f12b3d]">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-white">
                      Escolher foto ou vídeo da galeria
                    </p>
                    <p className="text-[11px] text-[#a39ca0]">
                      JPG, PNG, WebP, GIF, MP4, WebM ou MOV (até 25 MB)
                    </p>
                  </div>
                </button>
              );
            })()}
          </div>

          <div>
            <label
              htmlFor="admin-prompt"
              className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
            >
              Texto completo do prompt
            </label>
            <textarea
              id="admin-prompt"
              rows={5}
              maxLength={FIELD_LIMITS.PROMPT_MAX}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="Escreva o prompt completo com instruções de iluminação, lente, pose e fidelidade..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#f12b3d] hover:bg-[#d92031] disabled:opacity-60 text-xs font-semibold text-white transition-colors"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {uploadingMedia
                ? 'Enviando mídia da galeria...'
                : submitting
                  ? 'Salvando...'
                  : editingId
                    ? 'Salvar alterações'
                    : 'Publicar prompt na biblioteca'}
            </span>
          </button>
        </form>

        {/* Published Prompts List */}
        <div className="lg:col-span-6 rounded-2xl bg-[#131112] border border-white/10 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <h2 className="text-base font-bold text-white">
              Prompts publicados
            </h2>
            <span className="text-xs tabular-nums text-[#a39ca0]">
              {prompts.length} itens
            </span>
          </div>

          <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
            {prompts.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0a090a] border border-white/10"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative w-11 aspect-[9/16] rounded-lg overflow-hidden bg-[#1a1618] shrink-0">
                    <MediaPreview
                      src={item.mediaUrl}
                      alt={item.title}
                      mediaType={item.mediaType}
                      sizes="64px"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#a39ca0]">
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.typeLabel}</span>
                    </div>
                    <p className="text-xs font-semibold text-white truncate mt-0.5">
                      {item.title}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleStartEdit(item)}
                    aria-label={`Editar ${item.title}`}
                    className="p-2 rounded-lg text-[#8f888c] hover:text-white hover:bg-white/5 transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  {confirmDeletePromptId === item.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDeletePrompt(item.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#f12b3d] text-[11px] font-semibold text-white"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePromptId(null)}
                        className="px-2 py-1.5 rounded-lg bg-[#1c1719] text-[11px] text-[#a39ca0]"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePromptId(item.id)}
                      aria-label={`Excluir ${item.title}`}
                      className="p-2 rounded-lg text-[#8f888c] hover:text-[#f12b3d] hover:bg-white/5 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Add Member with Email, Password, Multiple Durations & Lifetime + Confirmation */}
      <section className="rounded-2xl bg-[#131112] border border-white/10 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#f12b3d]" />
            <h2 className="text-base font-bold text-white">
              Cadastrar membro (e-mail, senha e tempo de acesso)
            </h2>
          </div>
          <span className="text-xs text-[#a39ca0]">
            O membro entra imediatamente usando o e-mail e a senha cadastrados
          </span>
        </div>

        <form onSubmit={handleCreateMember} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="member-name"
                className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
              >
                Nome do membro (opcional)
              </label>
              <input
                id="member-name"
                type="text"
                maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
                value={newMemberName}
                onChange={(e) => setNewMemberName(e.target.value)}
                placeholder="Ex.: Bia Designer"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white placeholder:text-[#736c70] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="member-email"
                className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
              >
                E-mail de acesso
              </label>
              <input
                id="member-email"
                type="email"
                required
                value={newMemberEmail}
                onChange={(e) => setNewMemberEmail(e.target.value)}
                placeholder="biadesigner10@gmail.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white placeholder:text-[#736c70] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="member-password"
                className="block text-xs font-semibold text-[#d5cdd0] mb-1.5"
              >
                Senha de acesso
              </label>
              <div className="relative">
                <input
                  id="member-password"
                  type={showNewMemberPassword ? 'text' : 'password'}
                  required
                  value={newMemberPassword}
                  onChange={(e) => setNewMemberPassword(e.target.value)}
                  placeholder="Ex.: biaemaribreno1A"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white placeholder:text-[#736c70] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewMemberPassword((v) => !v)}
                  aria-label={
                    showNewMemberPassword ? 'Ocultar senha' : 'Mostrar senha'
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#a39ca0] hover:text-white"
                >
                  {showNewMemberPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-xs font-semibold text-[#d5cdd0]">
              Selecione o tempo de acesso
            </span>
            <div className="flex flex-wrap gap-2">
              {DURATION_OPTIONS.map((opt) => {
                const selected = newDurationChoice === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setNewDurationChoice(opt.value);
                      setNewDurationConfirmed(false);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                      selected
                        ? opt.value === 'lifetime'
                          ? 'bg-emerald-600 border-emerald-500 text-white'
                          : 'bg-[#f12b3d] border-[#f12b3d] text-white'
                        : 'bg-[#0a090a] border-white/15 text-[#d5cdd0] hover:border-white/30'
                    }`}
                  >
                    {opt.value === 'lifetime' && (
                      <InfinityIcon className="w-3.5 h-3.5" />
                    )}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {newDurationChoice === 'custom' && (
              <div className="flex items-center gap-3 pt-1">
                <label
                  htmlFor="custom-days-input"
                  className="text-xs text-[#d5cdd0]"
                >
                  Quantidade de dias:
                </label>
                <input
                  id="custom-days-input"
                  type="number"
                  min={1}
                  max={3650}
                  value={newCustomDays}
                  onChange={(e) => {
                    setNewCustomDays(e.target.value);
                    setNewDurationConfirmed(false);
                  }}
                  className="w-28 px-3 py-1.5 rounded-lg bg-[#0a090a] border border-white/15 focus:border-[#f12b3d] text-sm text-white tabular-nums focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Explicit Duration Confirmation Step */}
          <div className="rounded-xl bg-[#0a090a] border border-white/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={newDurationConfirmed}
                onChange={(e) => setNewDurationConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-white/30 bg-[#131112] accent-[#f12b3d]"
              />
              <span className="text-xs text-[#d5cdd0] leading-relaxed">
                <span className="font-semibold text-white">
                  Confirmar tempo selecionado:{' '}
                </span>
                <span className="text-emerald-400 font-semibold">
                  {newDurationSpec.label}
                </span>{' '}
                — {newDurationSpec.expirySummary}
              </span>
            </label>

            <button
              type="submit"
              disabled={savingMember || !newDurationConfirmed}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#f12b3d] hover:bg-[#d92031] disabled:opacity-45 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              {savingMember ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              <span>Confirmar tempo e cadastrar</span>
            </button>
          </div>
        </form>
      </section>

      {/* Members Management Section */}
      <section className="rounded-2xl bg-[#131112] border border-white/10 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#f12b3d]" />
            <h2 className="text-base font-bold text-white">
              Membros cadastrados, senhas, tempo e bloqueios
            </h2>
          </div>
          <span className="text-xs tabular-nums text-[#a39ca0]">
            {members.length} {members.length === 1 ? 'membro' : 'membros'}
          </span>
        </div>

        {loadingMembers ? (
          <p className="text-xs text-[#a39ca0]">Carregando membros...</p>
        ) : members.length === 0 ? (
          <p className="text-xs text-[#a39ca0]">
            Nenhum membro cadastrado ainda. Use o formulário acima para liberar o
            primeiro acesso com e-mail e senha.
          </p>
        ) : (
          <div className="space-y-3">
            {members.map((m) => {
              const expMs = Date.parse(m.accessExpiresAtIso);
              const daysRemaining = Number.isNaN(expMs)
                ? 0
                : Math.max(0, Math.ceil((expMs - nowMs) / 86400000));
              const isActive =
                !m.blocked && (m.isLifetime || (!Number.isNaN(expMs) && expMs > nowMs));
              const passwordVisible = visiblePasswords.has(m.uid);
              const selectedChoice: MemberRowDurationChoice =
                rowDurationChoice[m.uid] ??
                (m.isLifetime ? 'lifetime' : '90');
              const rowSpec = resolveDurationSpec(
                selectedChoice,
                rowCustomDays[m.uid] ?? '60'
              );
              const isBusy = busyMemberUid === m.uid;

              return (
                <div
                  key={m.uid}
                  className="rounded-xl bg-[#0a090a] border border-white/10 p-4 space-y-3.5"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    {/* Email, Name & Saved Password */}
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-white">
                          {m.displayName}
                        </p>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                            m.blocked
                              ? 'bg-[#f12b3d]/20 text-[#ff7682]'
                              : m.isLifetime
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : isActive
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-white/10 text-[#a39ca0]'
                          }`}
                        >
                          {m.blocked
                            ? 'Bloqueado para sempre'
                            : m.isLifetime
                              ? 'Vitalício'
                              : isActive
                                ? `Ativo (${daysRemaining}d até ${new Date(expMs).toLocaleDateString('pt-BR')})`
                                : 'Expirado'}
                        </span>
                      </div>

                      <p className="text-xs text-[#d5cdd0] break-all">
                        E-mail:{' '}
                        <span className="font-mono text-white">{m.email}</span>
                      </p>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#a39ca0]">
                        <span>Senha cadastrada:</span>
                        <span className="font-mono text-white bg-[#131112] border border-white/10 px-2 py-0.5 rounded">
                          {passwordVisible ? m.passwordPlain : '••••••••'}
                        </span>
                        <button
                          type="button"
                          onClick={() => togglePasswordVisibility(m.uid)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161315] hover:bg-white/10 text-[11px] text-[#d5cdd0]"
                        >
                          {passwordVisible ? (
                            <EyeOff className="w-3 h-3" />
                          ) : (
                            <Eye className="w-3 h-3" />
                          )}
                          <span>{passwordVisible ? 'Ocultar' : 'Mostrar'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                m.passwordPlain
                              );
                              onNotify(`Senha de ${m.email} copiada.`);
                            } catch {
                              onNotify('Não foi possível copiar a senha.', 'error');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161315] hover:bg-white/10 text-[11px] text-[#d5cdd0]"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Copiar senha</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPasswordUid(
                              editingPasswordUid === m.uid ? null : m.uid
                            );
                            setEditingPasswordValue('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161315] hover:bg-white/10 text-[11px] text-[#d5cdd0]"
                        >
                          <KeyRound className="w-3 h-3" />
                          <span>Alterar senha</span>
                        </button>
                      </div>
                    </div>

                    {/* Block Forever & Delete Email Controls */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {confirmBlockUid === m.uid ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleBlocked(m)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#f12b3d] text-xs font-semibold text-white"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {m.blocked
                                ? 'Confirmar desbloqueio'
                                : 'Confirmar bloqueio permanente'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBlockUid(null)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#1c1719] text-xs text-[#a39ca0]"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmDeleteMemberUid(null);
                            setConfirmBlockUid(m.uid);
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                            m.blocked
                              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/20'
                              : 'bg-[#1c1719] border-white/15 hover:border-[#f12b3d]/50 text-[#ff8792]'
                          }`}
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>
                            {m.blocked
                              ? 'Desbloquear membro'
                              : 'Bloquear para sempre'}
                          </span>
                        </button>
                      )}

                      {confirmDeleteMemberUid === m.uid ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteMember(m)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#f12b3d] text-xs font-semibold text-white"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Confirmar exclusão</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMemberUid(null)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#1c1719] text-xs text-[#a39ca0]"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmBlockUid(null);
                            setConfirmDeleteMemberUid(m.uid);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1c1719] border border-white/15 hover:border-[#f12b3d]/60 text-xs font-semibold text-[#d5cdd0] hover:text-[#ff7682] transition-colors whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Excluir e-mail</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Optional Inline Password Reset */}
                  {editingPasswordUid === m.uid && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/10">
                      <input
                        type="text"
                        value={editingPasswordValue}
                        onChange={(e) => setEditingPasswordValue(e.target.value)}
                        placeholder="Digite a nova senha do membro"
                        className="flex-1 px-3 py-2 rounded-lg bg-[#131112] border border-white/15 focus:border-[#f12b3d] text-xs text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSaveNewPassword(m)}
                        className="px-4 py-2 rounded-lg bg-[#f12b3d] hover:bg-[#d92031] text-xs font-semibold text-white whitespace-nowrap"
                      >
                        Salvar nova senha
                      </button>
                    </div>
                  )}

                  {/* Multi-duration & Lifetime Control with Confirmation */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-white/10">
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor={`dur-${m.uid}`}
                        className="text-xs font-medium text-[#a39ca0]"
                      >
                        Alterar tempo:
                      </label>
                      <select
                        id={`dur-${m.uid}`}
                        value={selectedChoice}
                        onChange={(e) => {
                          setRowDurationChoice((prev) => ({
                            ...prev,
                            [m.uid]: e.target.value as MemberRowDurationChoice,
                          }));
                          setConfirmRowDurationUid(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#131112] border border-white/15 text-xs font-semibold text-white focus:outline-none focus:border-[#f12b3d]"
                      >
                        {DURATION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                        <option value="expire">Expirar acesso agora</option>
                      </select>

                      {selectedChoice === 'custom' && (
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          aria-label={`Dias personalizados para ${m.email}`}
                          value={rowCustomDays[m.uid] ?? '60'}
                          onChange={(e) => {
                            setRowCustomDays((prev) => ({
                              ...prev,
                              [m.uid]: e.target.value,
                            }));
                            setConfirmRowDurationUid(null);
                          }}
                          className="w-20 px-2.5 py-1.5 rounded-lg bg-[#131112] border border-white/15 text-xs text-white tabular-nums focus:outline-none"
                        />
                      )}
                    </div>

                    {confirmRowDurationUid === m.uid ? (
                      <div className="inline-flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-emerald-400 font-medium">
                          {rowSpec.expirySummary}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApplyMemberDuration(m)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirmar {rowSpec.label}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRowDurationUid(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#1c1719] text-xs text-[#a39ca0]"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmRowDurationUid(m.uid)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1c1719] border border-white/15 hover:border-emerald-500/50 text-xs font-semibold text-emerald-400 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Aplicar tempo ({rowSpec.label})</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
