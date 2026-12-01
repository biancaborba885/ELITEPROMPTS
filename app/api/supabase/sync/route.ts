import { NextRequest, NextResponse } from 'next/server';
import {
  FIELD_LIMITS,
  MediaType,
  PROMPT_CATEGORIES,
  PromptCategory,
  UNLIMITED_ADMIN_EXPIRY_MS,
  isAdminEmail,
} from '@/lib/prompts-seed';
import {
  extractBearerToken,
  verifyActiveSession,
} from '@/lib/auth-server';
import {
  deleteSupabaseApprovedPurchase,
  deleteSupabaseGeneration,
  deleteSupabasePrompt,
  getSupabaseProfileByUid,
  hasSupabaseServiceRole,
  isSupabaseConfigured,
  saveSupabaseGeneration,
  setSupabaseFavorite,
  upsertSupabaseApprovedPurchase,
  upsertSupabaseProfile,
  upsertSupabasePrompt,
} from '@/lib/supabase-server';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isSafeMediaUrl(url: string): boolean {
  if (!url) return true;
  return /^(\/api\/media\/[a-zA-Z0-9_.\-]+|\/images\/[a-zA-Z0-9_.\-]+|https:\/\/.+)$/i.test(
    url
  );
}

export async function GET(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);

  if (!session || !session.isAdmin) {
    return NextResponse.json(
      { error: 'Apenas administradores podem consultar o status da integração.' },
      { status: 403 }
    );
  }

  return NextResponse.json({
    configured: isSupabaseConfigured(),
    hasServiceRole: hasSupabaseServiceRole(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const token = extractBearerToken(req.headers.get('authorization'));
    const session = await verifyActiveSession(token);

    if (!session || session.blocked) {
      return NextResponse.json(
        { error: 'Autenticação necessária.' },
        { status: 401 }
      );
    }

    if (!isSupabaseConfigured()) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: 'supabase_not_configured',
      });
    }

    const body = (await req.json()) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';
    const caller = { uid: session.uid, email: session.email };
    const auth = { authorized: session.authorized, isAdmin: session.isAdmin };
    const callerIsAdmin = session.isAdmin;

    if (action === 'sync_profile') {
      const rawName =
        typeof body.displayName === 'string' ? body.displayName.trim() : '';
      const displayName = (
        rawName ||
        session.displayName ||
        caller.email.split('@')[0] ||
        'Membro'
      ).slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX);

      const synced = await upsertSupabaseProfile({
        uid: caller.uid,
        email: caller.email,
        displayName,
        planStatus: callerIsAdmin ? 'active' : session.planStatus,
        accessExpiresAtIso: callerIsAdmin
          ? new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString()
          : session.accessExpiresAtIso,
      });
      return NextResponse.json({
        ok: synced,
        role: callerIsAdmin ? 'admin' : 'member',
        planStatus: session.planStatus,
      });
    }

    if (action === 'sync_favorite') {
      if (!auth.authorized) {
        return NextResponse.json(
          { error: 'Assinatura ativa necessária para salvar favoritos.' },
          { status: 403 }
        );
      }

      const promptId = typeof body.promptId === 'string' ? body.promptId : '';
      const active = Boolean(body.active);
      if (!FIELD_LIMITS.ID_PATTERN.test(promptId) || promptId.length > 128) {
        return NextResponse.json(
          { error: 'ID de prompt inválido.' },
          { status: 400 }
        );
      }

      const existingProfile = await getSupabaseProfileByUid(caller.uid);
      if (!existingProfile) {
        await upsertSupabaseProfile({
          uid: caller.uid,
          email: caller.email,
          displayName: (caller.email.split('@')[0] || 'Membro').slice(
            0,
            FIELD_LIMITS.DISPLAY_NAME_MAX
          ),
          planStatus: 'active',
          accessExpiresAtIso: callerIsAdmin
            ? new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString()
            : new Date(Date.now() + 90 * 86400000).toISOString(),
        });
      }

      const ok = await setSupabaseFavorite(caller.uid, promptId, active);
      return NextResponse.json({ ok });
    }

    if (action === 'sync_generation') {
      if (!auth.authorized) {
        return NextResponse.json(
          { error: 'Assinatura ativa necessária para gerenciar gerações.' },
          { status: 403 }
        );
      }

      const id = typeof body.id === 'string' ? body.id : '';
      const mode = typeof body.mode === 'string' ? body.mode : 'save';
      if (!FIELD_LIMITS.ID_PATTERN.test(id) || id.length > 128) {
        return NextResponse.json(
          { error: 'ID de geração inválido.' },
          { status: 400 }
        );
      }

      if (mode === 'delete') {
        const ok = await deleteSupabaseGeneration(caller.uid, id);
        return NextResponse.json({ ok });
      }

      const generatorType = body.generatorType;
      if (
        generatorType !== 'video' &&
        generatorType !== 'headlines' &&
        generatorType !== 'custom'
      ) {
        return NextResponse.json(
          { error: 'Tipo de gerador inválido.' },
          { status: 400 }
        );
      }

      const title = (typeof body.title === 'string' ? body.title.trim() : '').slice(
        0,
        FIELD_LIMITS.TITLE_MAX
      );
      const outputText = (
        typeof body.outputText === 'string' ? body.outputText.trim() : ''
      ).slice(0, FIELD_LIMITS.GENERATION_OUTPUT_MAX);

      if (!title || outputText.length < 5) {
        return NextResponse.json(
          { error: 'Dados da geração inválidos.' },
          { status: 400 }
        );
      }

      const existingProfile = await getSupabaseProfileByUid(caller.uid);
      if (!existingProfile) {
        await upsertSupabaseProfile({
          uid: caller.uid,
          email: caller.email,
          displayName: (caller.email.split('@')[0] || 'Membro').slice(
            0,
            FIELD_LIMITS.DISPLAY_NAME_MAX
          ),
          planStatus: 'active',
          accessExpiresAtIso: callerIsAdmin
            ? new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString()
            : new Date(Date.now() + 90 * 86400000).toISOString(),
        });
      }

      const ok = await saveSupabaseGeneration({
        id,
        userId: caller.uid,
        generatorType,
        title,
        outputText,
      });
      return NextResponse.json({ ok });
    }

    // All actions below require verified admin
    if (!callerIsAdmin && !isAdminEmail(caller.email)) {
      return NextResponse.json(
        { error: 'Apenas administradores podem executar esta ação.' },
        { status: 403 }
      );
    }

    if (action === 'upsert_prompt') {
      const id = typeof body.id === 'string' ? body.id : '';
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const category = body.category as PromptCategory;
      const typeLabel =
        typeof body.typeLabel === 'string' ? body.typeLabel.trim() : 'Criativo';
      const mediaUrl =
        typeof body.mediaUrl === 'string' ? body.mediaUrl.trim() : '';
      const mediaType = body.mediaType as MediaType;
      const promptText =
        typeof body.promptText === 'string' ? body.promptText.trim() : '';

      if (
        !FIELD_LIMITS.ID_PATTERN.test(id) ||
        id.length > 128 ||
        title.length < FIELD_LIMITS.TITLE_MIN ||
        title.length > FIELD_LIMITS.TITLE_MAX ||
        !(PROMPT_CATEGORIES as readonly string[]).includes(category) ||
        (mediaType !== 'image' && mediaType !== 'video') ||
        mediaUrl.length > FIELD_LIMITS.MEDIA_URL_MAX ||
        !isSafeMediaUrl(mediaUrl) ||
        promptText.length < FIELD_LIMITS.PROMPT_MIN ||
        promptText.length > FIELD_LIMITS.PROMPT_MAX
      ) {
        return NextResponse.json(
          { error: 'Dados do prompt inválidos para Supabase.' },
          { status: 400 }
        );
      }

      const ok = await upsertSupabasePrompt({
        id,
        title,
        category,
        typeLabel: typeLabel.slice(0, FIELD_LIMITS.TYPE_LABEL_MAX),
        mediaUrl,
        mediaType,
        promptText,
        authorId: caller.uid,
      });
      return NextResponse.json({ ok });
    }

    if (action === 'delete_prompt') {
      const id = typeof body.id === 'string' ? body.id : '';
      if (!FIELD_LIMITS.ID_PATTERN.test(id) || id.length > 128) {
        return NextResponse.json(
          { error: 'ID de prompt inválido.' },
          { status: 400 }
        );
      }
      const ok = await deleteSupabasePrompt(id);
      return NextResponse.json({ ok });
    }

    if (action === 'upsert_approved') {
      const email =
        typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
        return NextResponse.json({ error: 'E-mail inválido.' }, { status: 400 });
      }
      const ok = await upsertSupabaseApprovedPurchase({
        email,
        durationDays: 90,
        event: 'admin_preapproved',
        grantedBy: caller.uid,
      });
      return NextResponse.json({ ok });
    }

    if (action === 'delete_approved') {
      const emailKey = typeof body.emailKey === 'string' ? body.emailKey : '';
      if (!FIELD_LIMITS.ID_PATTERN.test(emailKey) || emailKey.length > 128) {
        return NextResponse.json({ error: 'Chave inválida.' }, { status: 400 });
      }
      const ok = await deleteSupabaseApprovedPurchase(emailKey);
      return NextResponse.json({ ok });
    }

    if (action === 'update_member_subscription') {
      const uid = typeof body.uid === 'string' ? body.uid : '';
      const email =
        typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const displayName =
        typeof body.displayName === 'string'
          ? body.displayName.trim().slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX) ||
            'Membro'
          : 'Membro';
      const planStatus =
        body.planStatus === 'active' || body.planStatus === 'expired'
          ? body.planStatus
          : 'pending';
      const rawExpiresIso =
        typeof body.accessExpiresAtIso === 'string'
          ? body.accessExpiresAtIso
          : '';
      const parsedExp = Date.parse(rawExpiresIso);
      const accessExpiresAtIso = !Number.isNaN(parsedExp)
        ? new Date(parsedExp).toISOString()
        : new Date(Date.now() - 60000).toISOString();

      if (
        !FIELD_LIMITS.ID_PATTERN.test(uid) ||
        uid.length > 128 ||
        email.length > 254 ||
        !EMAIL_PATTERN.test(email)
      ) {
        return NextResponse.json(
          { error: 'Dados do membro inválidos.' },
          { status: 400 }
        );
      }

      const ok = await upsertSupabaseProfile({
        uid,
        email,
        displayName,
        planStatus,
        accessExpiresAtIso,
      });
      return NextResponse.json({ ok });
    }

    if (action === 'sync_all') {
      const prompts = Array.isArray(body.prompts) ? body.prompts : [];
      const members = Array.isArray(body.members) ? body.members : [];
      const approved = Array.isArray(body.approved) ? body.approved : [];

      let syncedPrompts = 0;
      for (const raw of prompts) {
        if (!raw || typeof raw !== 'object') continue;
        const p = raw as Record<string, unknown>;
        const cleanTitle = typeof p.title === 'string' ? p.title.trim() : '';
        const cleanPromptText =
          typeof p.promptText === 'string' ? p.promptText.trim() : '';
        const cleanTypeLabel =
          typeof p.typeLabel === 'string' && p.typeLabel.trim()
            ? p.typeLabel.trim()
            : 'Criativo';
        if (
          typeof p.id === 'string' &&
          FIELD_LIMITS.ID_PATTERN.test(p.id) &&
          p.id.length <= 128 &&
          cleanTitle.length >= FIELD_LIMITS.TITLE_MIN &&
          typeof p.category === 'string' &&
          (PROMPT_CATEGORIES as readonly string[]).includes(p.category) &&
          typeof p.mediaUrl === 'string' &&
          isSafeMediaUrl(p.mediaUrl) &&
          (p.mediaType === 'image' || p.mediaType === 'video') &&
          cleanPromptText.length >= FIELD_LIMITS.PROMPT_MIN
        ) {
          const ok = await upsertSupabasePrompt({
            id: p.id,
            title: cleanTitle.slice(0, FIELD_LIMITS.TITLE_MAX),
            category: p.category as PromptCategory,
            typeLabel: cleanTypeLabel.slice(0, FIELD_LIMITS.TYPE_LABEL_MAX),
            mediaUrl: p.mediaUrl.slice(0, FIELD_LIMITS.MEDIA_URL_MAX),
            mediaType: p.mediaType,
            promptText: cleanPromptText.slice(0, FIELD_LIMITS.PROMPT_MAX),
            authorId:
              typeof p.authorId === 'string' &&
              FIELD_LIMITS.ID_PATTERN.test(p.authorId)
                ? p.authorId
                : caller.uid,
          });
          if (ok) syncedPrompts += 1;
        }
      }

      let syncedMembers = 0;
      for (const raw of members) {
        if (!raw || typeof raw !== 'object') continue;
        const m = raw as Record<string, unknown>;
        if (
          typeof m.uid === 'string' &&
          FIELD_LIMITS.ID_PATTERN.test(m.uid) &&
          m.uid.length <= 128 &&
          typeof m.email === 'string' &&
          m.email.length <= 254 &&
          EMAIL_PATTERN.test(m.email.trim())
        ) {
          const parsedExp =
            typeof m.accessExpiresAtIso === 'string'
              ? Date.parse(m.accessExpiresAtIso)
              : Number.NaN;
          const cleanDisplayName =
            typeof m.displayName === 'string' && m.displayName.trim()
              ? m.displayName.trim()
              : m.email.trim().split('@')[0] || 'Membro';
          const ok = await upsertSupabaseProfile({
            uid: m.uid,
            email: m.email,
            displayName: cleanDisplayName.slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
            planStatus:
              m.planStatus === 'active' || m.planStatus === 'expired'
                ? m.planStatus
                : 'pending',
            accessExpiresAtIso: !Number.isNaN(parsedExp)
              ? new Date(parsedExp).toISOString()
              : new Date(Date.now() - 60000).toISOString(),
          });
          if (ok) syncedMembers += 1;
        }
      }

      let syncedApproved = 0;
      for (const raw of approved) {
        if (!raw || typeof raw !== 'object') continue;
        const a = raw as Record<string, unknown>;
        if (
          typeof a.email === 'string' &&
          a.email.length <= 254 &&
          EMAIL_PATTERN.test(a.email.trim())
        ) {
          const days =
            typeof a.durationDays === 'number' && Number.isFinite(a.durationDays)
              ? Math.min(3650, Math.max(1, Math.round(a.durationDays)))
              : 90;
          const ok = await upsertSupabaseApprovedPurchase({
            email: a.email,
            durationDays: days,
            event: 'admin_sync',
            grantedBy:
              typeof a.grantedBy === 'string' &&
              FIELD_LIMITS.ID_PATTERN.test(a.grantedBy)
                ? a.grantedBy
                : caller.uid,
          });
          if (ok) syncedApproved += 1;
        }
      }

      const totalAttempted = prompts.length + members.length + approved.length;
      const totalSynced = syncedPrompts + syncedMembers + syncedApproved;
      const missingServiceRole =
        !hasSupabaseServiceRole() && totalAttempted > 0 && totalSynced === 0;

      if (missingServiceRole) {
        return NextResponse.json(
          {
            ok: false,
            missingServiceRole: true,
            error:
              'Configure SUPABASE_SERVICE_ROLE_KEY nas variáveis de ambiente do servidor para permitir gravações com RLS ativo.',
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        ok: true,
        syncedPrompts,
        syncedMembers,
        syncedApproved,
      });
    }

    return NextResponse.json({ error: 'Ação desconhecida.' }, { status: 400 });
  } catch (error) {
    console.error('Erro na rota /api/supabase/sync:', error);
    return NextResponse.json(
      { error: 'Falha ao sincronizar com o Supabase.' },
      { status: 500 }
    );
  }
}
