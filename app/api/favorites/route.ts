import { NextRequest, NextResponse } from 'next/server';
import { FIELD_LIMITS } from '@/lib/prompts-seed';
import {
  extractBearerToken,
  readUserDataStore,
  verifyActiveSession,
  writeUserDataStore,
} from '@/lib/auth-server';
import { setSupabaseFavorite } from '@/lib/supabase-server';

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
    promptId?: unknown;
    active?: unknown;
  } | null;

  const promptId =
    typeof body?.promptId === 'string' ? body.promptId.trim() : '';
  if (!promptId || !FIELD_LIMITS.ID_PATTERN.test(promptId) || promptId.length > 128) {
    return NextResponse.json(
      { error: 'ID de prompt inválido.' },
      { status: 400 }
    );
  }

  const active = Boolean(body?.active);
  const store = await readUserDataStore();
  const currentSet = new Set(store.favoritesByUid[session.uid] || []);

  if (active) {
    currentSet.add(promptId);
  } else {
    currentSet.delete(promptId);
  }

  store.favoritesByUid[session.uid] = Array.from(currentSet);
  await writeUserDataStore(store);

  void setSupabaseFavorite(session.uid, promptId, active).catch(() => {});

  return NextResponse.json({
    ok: true,
    favoriteIds: store.favoritesByUid[session.uid],
  });
}
