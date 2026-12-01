import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { FIELD_LIMITS } from '@/lib/prompts-seed';
import {
  StoredGenerationRecord,
  extractBearerToken,
  readUserDataStore,
  verifyActiveSession,
  writeUserDataStore,
} from '@/lib/auth-server';
import {
  deleteSupabaseGeneration,
  saveSupabaseGeneration,
} from '@/lib/supabase-server';

export async function GET(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);
  if (!session) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  }
  if (session.blocked || !session.authorized) {
    return NextResponse.json({ error: 'Acesso não autorizado.' }, { status: 403 });
  }

  const store = await readUserDataStore();
  const items = store.generationsByUid[session.uid] || [];
  return NextResponse.json({ generations: items.slice(0, 10) });
}

export async function POST(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);
  if (!session) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  }
  if (session.blocked || !session.authorized) {
    return NextResponse.json({ error: 'Acesso não autorizado.' }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    generatorType?: unknown;
    title?: unknown;
    outputText?: unknown;
  } | null;

  const generatorType = body?.generatorType;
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

  const title = (typeof body?.title === 'string' ? body.title.trim() : '').slice(
    0,
    FIELD_LIMITS.TITLE_MAX
  );
  const outputText = (
    typeof body?.outputText === 'string' ? body.outputText.trim() : ''
  ).slice(0, FIELD_LIMITS.GENERATION_OUTPUT_MAX);

  if (!title || outputText.length < 5) {
    return NextResponse.json(
      { error: 'Dados da geração inválidos.' },
      { status: 400 }
    );
  }

  const id = `gen_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
  const record: StoredGenerationRecord = {
    id,
    userId: session.uid,
    generatorType,
    title,
    outputText,
    createdAtIso: new Date().toISOString(),
  };

  const store = await readUserDataStore();
  const existing = store.generationsByUid[session.uid] || [];
  store.generationsByUid[session.uid] = [record, ...existing].slice(0, 20);
  await writeUserDataStore(store);

  void saveSupabaseGeneration({
    id,
    userId: session.uid,
    generatorType,
    title,
    outputText,
  }).catch(() => {});

  return NextResponse.json({ ok: true, generation: record });
}

export async function DELETE(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);
  if (!session) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  }
  if (session.blocked || !session.authorized) {
    return NextResponse.json({ error: 'Acesso não autorizado.' }, { status: 403 });
  }

  const queryId = req.nextUrl.searchParams.get('id');
  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  const id = (
    queryId ||
    (typeof body.id === 'string' ? body.id : '')
  ).trim();

  if (!id || !FIELD_LIMITS.ID_PATTERN.test(id)) {
    return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
  }

  const store = await readUserDataStore();
  const existing = store.generationsByUid[session.uid] || [];
  store.generationsByUid[session.uid] = existing.filter((g) => g.id !== id);
  await writeUserDataStore(store);

  void deleteSupabaseGeneration(session.uid, id).catch(() => {});

  return NextResponse.json({ ok: true });
}
