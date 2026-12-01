import { NextRequest, NextResponse } from 'next/server';
import {
  extractBearerToken,
  readAdminsStore,
  readMembersStore,
  sanitizeDisplayName,
  verifyActiveSession,
  writeAdminsStore,
  writeMembersStore,
} from '@/lib/auth-server';
import { upsertSupabaseProfile } from '@/lib/supabase-server';

export async function GET(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);
  if (!session) {
    return NextResponse.json({ error: 'Sessão inválida.' }, { status: 401 });
  }
  if (session.blocked) {
    return NextResponse.json(
      { error: 'Conta bloqueada pelo administrador.' },
      { status: 403 }
    );
  }

  return NextResponse.json({
    user: {
      uid: session.uid,
      email: session.email,
      displayName: session.displayName,
      isAdmin: session.isAdmin,
      hasActiveAccess: session.authorized,
      isLifetime: session.isLifetime,
      blocked: false,
      planStatus: session.planStatus,
      durationDays: session.durationDays,
      accessExpiresAtIso: session.accessExpiresAtIso,
    },
  });
}

export async function PATCH(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);
  if (!session || session.blocked) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    displayName?: unknown;
  } | null;
  const cleanName = sanitizeDisplayName(body?.displayName, session.email);
  const nowIso = new Date().toISOString();

  if (session.isAdmin) {
    const admins = await readAdminsStore();
    const idx = admins.findIndex(
      (a) => a.email.toLowerCase() === session.email.toLowerCase()
    );
    if (idx >= 0) {
      admins[idx] = {
        ...admins[idx],
        displayName: cleanName,
        updatedAtIso: nowIso,
      };
      await writeAdminsStore(admins);
    }
  } else {
    const members = await readMembersStore();
    const idx = members.findIndex((m) => m.uid === session.uid);
    if (idx >= 0) {
      members[idx] = {
        ...members[idx],
        displayName: cleanName,
        updatedAtIso: nowIso,
      };
      await writeMembersStore(members);
    }
  }

  void upsertSupabaseProfile({
    uid: session.uid,
    email: session.email,
    displayName: cleanName,
    planStatus: session.planStatus,
    accessExpiresAtIso: session.accessExpiresAtIso,
  }).catch(() => {});

  return NextResponse.json({ ok: true, displayName: cleanName });
}
