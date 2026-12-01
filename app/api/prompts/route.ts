import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  FIELD_LIMITS,
  MediaType,
  PROMPT_CATEGORIES,
  PromptCategory,
  SEED_PROMPTS,
} from '@/lib/prompts-seed';
import {
  StoredPromptRecord,
  extractBearerToken,
  getPromptStore,
  readUserDataStore,
  savePromptStore,
  verifyActiveSession,
  writeUserDataStore,
} from '@/lib/auth-server';
import {
  deleteSupabasePrompt,
  upsertSupabasePrompt,
} from '@/lib/supabase-server';

function isSafeMediaUrl(url: string): boolean {
  if (!url) return false;
  return /^(\/api\/media\/[a-zA-Z0-9_.\-]+|\/images\/[a-zA-Z0-9_.\-]+|https:\/\/.+)$/i.test(
    url
  );
}

export async function GET(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);

  if (!session) {
    return NextResponse.json(
      { error: 'Faça login para acessar a biblioteca.' },
      { status: 401 }
    );
  }
  if (session.blocked || !session.authorized) {
    return NextResponse.json(
      { error: 'Acesso expirado ou bloqueado.' },
      { status: 403 }
    );
  }

  const prompts = await getPromptStore();
  const sorted = [...prompts].sort(
    (a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso)
  );
  const userData = await readUserDataStore();
  const favoriteIds = userData.favoritesByUid[session.uid] || [];

  return NextResponse.json({
    prompts: sorted.map((p) => ({
      id: p.id,
      title: p.title,
      category: p.category,
      typeLabel: p.typeLabel,
      mediaUrl: p.mediaUrl,
      mediaType: p.mediaType,
      promptText: p.promptText,
      authorId: p.authorId,
      createdAt: p.createdAtIso,
      updatedAt: p.updatedAtIso,
    })),
    favoriteIds,
  });
}

export async function POST(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);
  if (!session || !session.isAdmin) {
    return NextResponse.json(
      { error: 'Apenas administradores podem publicar prompts.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (body?.action === 'seed_defaults') {
      const current = await getPromptStore();
      const map = new Map(current.map((p) => [p.id, p]));
      const nowIso = new Date().toISOString();

      for (const item of SEED_PROMPTS) {
        const existing = map.get(item.id);
        const record: StoredPromptRecord = {
          id: item.id,
          title: item.title,
          category: item.category,
          typeLabel: item.typeLabel,
          mediaUrl: item.mediaUrl,
          mediaType: item.mediaType,
          promptText: item.promptText,
          authorId: existing?.authorId || session.uid,
          createdAtIso: existing?.createdAtIso || nowIso,
          updatedAtIso: nowIso,
        };
        map.set(item.id, record);
        void upsertSupabasePrompt(record).catch(() => {});
      }

      const nextList = Array.from(map.values());
      await savePromptStore(nextList);
      return NextResponse.json({ ok: true, count: SEED_PROMPTS.length });
    }

    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const category = body?.category as PromptCategory;
    const typeLabel =
      typeof body?.typeLabel === 'string' && body.typeLabel.trim()
        ? body.typeLabel.trim()
        : 'Criativo';
    const mediaUrl =
      typeof body?.mediaUrl === 'string' ? body.mediaUrl.trim() : '';
    const mediaType = body?.mediaType as MediaType;
    const promptText =
      typeof body?.promptText === 'string' ? body.promptText.trim() : '';

    if (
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
        { error: 'Dados do prompt inválidos.' },
        { status: 400 }
      );
    }

    const id = `prm_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
    const nowIso = new Date().toISOString();
    const record: StoredPromptRecord = {
      id,
      title,
      category,
      typeLabel: typeLabel.slice(0, FIELD_LIMITS.TYPE_LABEL_MAX),
      mediaUrl,
      mediaType,
      promptText,
      authorId: session.uid,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    const current = await getPromptStore();
    current.unshift(record);
    await savePromptStore(current);

    void upsertSupabasePrompt(record).catch(() => {});

    return NextResponse.json({
      ok: true,
      prompt: {
        ...record,
        createdAt: record.createdAtIso,
        updatedAt: record.updatedAtIso,
      },
    });
  } catch (error) {
    console.error('Erro ao publicar prompt:', error);
    return NextResponse.json(
      { error: 'Não foi possível salvar o prompt.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);
  if (!session || !session.isAdmin) {
    return NextResponse.json(
      { error: 'Apenas administradores podem editar prompts.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const category = body?.category as PromptCategory;
    const typeLabel =
      typeof body?.typeLabel === 'string' && body.typeLabel.trim()
        ? body.typeLabel.trim()
        : 'Criativo';
    const mediaUrl =
      typeof body?.mediaUrl === 'string' ? body.mediaUrl.trim() : '';
    const mediaType = body?.mediaType as MediaType;
    const promptText =
      typeof body?.promptText === 'string' ? body.promptText.trim() : '';

    if (
      !FIELD_LIMITS.ID_PATTERN.test(id) ||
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
        { error: 'Dados inválidos para atualização do prompt.' },
        { status: 400 }
      );
    }

    const current = await getPromptStore();
    const idx = current.findIndex((p) => p.id === id);
    if (idx < 0) {
      return NextResponse.json(
        { error: 'Prompt não encontrado.' },
        { status: 404 }
      );
    }

    const updated: StoredPromptRecord = {
      ...current[idx],
      title,
      category,
      typeLabel: typeLabel.slice(0, FIELD_LIMITS.TYPE_LABEL_MAX),
      mediaUrl,
      mediaType,
      promptText,
      updatedAtIso: new Date().toISOString(),
    };
    current[idx] = updated;
    await savePromptStore(current);

    void upsertSupabasePrompt(updated).catch(() => {});

    return NextResponse.json({
      ok: true,
      prompt: {
        ...updated,
        createdAt: updated.createdAtIso,
        updatedAt: updated.updatedAtIso,
      },
    });
  } catch (error) {
    console.error('Erro ao atualizar prompt:', error);
    return NextResponse.json(
      { error: 'Falha ao atualizar o prompt.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);
  if (!session || !session.isAdmin) {
    return NextResponse.json(
      { error: 'Apenas administradores podem excluir prompts.' },
      { status: 403 }
    );
  }

  try {
    const queryId = req.nextUrl.searchParams.get('id');
    const body = (await req.json().catch(() => ({}))) as { id?: unknown };
    const id = (
      queryId ||
      (typeof body.id === 'string' ? body.id : '')
    ).trim();

    if (!id || !FIELD_LIMITS.ID_PATTERN.test(id)) {
      return NextResponse.json(
        { error: 'ID de prompt inválido.' },
        { status: 400 }
      );
    }

    const current = await getPromptStore();
    const nextList = current.filter((p) => p.id !== id);
    await savePromptStore(nextList);

    const userData = await readUserDataStore();
    let touchedFavs = false;
    for (const uid of Object.keys(userData.favoritesByUid)) {
      const before = userData.favoritesByUid[uid] || [];
      const after = before.filter((favId) => favId !== id);
      if (after.length !== before.length) {
        userData.favoritesByUid[uid] = after;
        touchedFavs = true;
      }
    }
    if (touchedFavs) {
      await writeUserDataStore(userData);
    }

    void deleteSupabasePrompt(id).catch(() => {});

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Erro ao excluir prompt:', error);
    return NextResponse.json(
      { error: 'Falha ao excluir prompt.' },
      { status: 500 }
    );
  }
}
