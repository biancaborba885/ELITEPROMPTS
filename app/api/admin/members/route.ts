import { NextRequest, NextResponse } from 'next/server';
import {
  FIELD_LIMITS,
  UNLIMITED_ADMIN_EXPIRY_MS,
  isAdminEmail,
} from '@/lib/prompts-seed';
import {
  buildMemberUid,
  encryptPasswordForAdmin,
  extractBearerToken,
  hashPassword,
  memberRecordToAdminView,
  readMembersStore,
  readUserDataStore,
  sanitizeDisplayName,
  verifyActiveSession,
  writeMembersStore,
  writeUserDataStore,
} from '@/lib/auth-server';
import {
  activateSupabaseProfileByEmail,
  expireSupabaseProfileByEmail,
  upsertSupabaseProfile,
} from '@/lib/supabase-server';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function requireAdmin(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  const session = await verifyActiveSession(token);
  if (!session || !session.isAdmin) {
    return null;
  }
  return session;
}

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) {
    return NextResponse.json(
      { error: 'Acesso restrito a administradores.' },
      { status: 403 }
    );
  }

  const members = await readMembersStore();
  return NextResponse.json({
    members: members.map(memberRecordToAdminView),
  });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) {
    return NextResponse.json(
      { error: 'Acesso restrito a administradores.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json().catch(() => null)) as {
      email?: unknown;
      password?: unknown;
      displayName?: unknown;
      durationMode?: unknown;
      durationDays?: unknown;
      confirmed?: unknown;
    } | null;

    if (body?.confirmed !== true) {
      return NextResponse.json(
        { error: 'Confirme o tempo de acesso antes de salvar o membro.' },
        { status: 400 }
      );
    }

    const cleanEmail =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const cleanPassword =
      typeof body.password === 'string' ? body.password.trim() : '';

    if (
      !cleanEmail ||
      cleanEmail.length > 254 ||
      !EMAIL_PATTERN.test(cleanEmail)
    ) {
      return NextResponse.json(
        { error: 'Informe um e-mail válido para o membro.' },
        { status: 400 }
      );
    }

    if (isAdminEmail(cleanEmail)) {
      return NextResponse.json(
        { error: 'E-mails administrativos já possuem acesso ilimitado.' },
        { status: 400 }
      );
    }

    const isLifetime = body.durationMode === 'lifetime';
    const rawDays =
      typeof body.durationDays === 'number'
        ? body.durationDays
        : Number(body.durationDays);
    const clampedDays = isLifetime
      ? 0
      : Number.isFinite(rawDays) && rawDays >= 1
        ? Math.min(3650, Math.round(rawDays))
        : 30;

    const members = await readMembersStore();
    const existingIdx = members.findIndex(
      (m) => m.email.toLowerCase() === cleanEmail
    );

    if (existingIdx < 0 && cleanPassword.length < 4) {
      return NextResponse.json(
        { error: 'Cadastre uma senha com pelo menos 4 caracteres.' },
        { status: 400 }
      );
    }
    if (cleanPassword && (cleanPassword.length < 4 || cleanPassword.length > 128)) {
      return NextResponse.json(
        { error: 'A senha deve ter entre 4 e 128 caracteres.' },
        { status: 400 }
      );
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiryIso = isLifetime
      ? new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString()
      : new Date(nowMs + clampedDays * 86400000).toISOString();

    const uid =
      existingIdx >= 0 ? members[existingIdx].uid : buildMemberUid(cleanEmail);
    const displayName = sanitizeDisplayName(
      body.displayName ??
        (existingIdx >= 0 ? members[existingIdx].displayName : undefined),
      cleanEmail
    );

    let passwordSalt = existingIdx >= 0 ? members[existingIdx].passwordSalt : '';
    let passwordHash = existingIdx >= 0 ? members[existingIdx].passwordHash : '';
    let encryptedPassword =
      existingIdx >= 0 ? members[existingIdx].encryptedPassword : undefined;

    if (cleanPassword) {
      const hashed = hashPassword(cleanPassword);
      passwordSalt = hashed.salt;
      passwordHash = hashed.hash;
      encryptedPassword = encryptPasswordForAdmin(cleanPassword);
    }

    const saved = {
      uid,
      email: cleanEmail,
      displayName,
      passwordSalt,
      passwordHash,
      encryptedPassword,
      planStatus: 'active' as const,
      durationDays: clampedDays,
      isLifetime,
      blocked: false,
      accessExpiresAtIso: expiryIso,
      createdAtIso:
        existingIdx >= 0 ? members[existingIdx].createdAtIso : nowIso,
      updatedAtIso: nowIso,
    };

    if (existingIdx >= 0) {
      members[existingIdx] = saved;
    } else {
      members.unshift(saved);
    }
    await writeMembersStore(members);

    void upsertSupabaseProfile({
      uid: saved.uid,
      email: saved.email,
      displayName: saved.displayName,
      planStatus: 'active',
      accessExpiresAtIso: saved.accessExpiresAtIso,
    }).catch(() => {});

    return NextResponse.json({
      ok: true,
      member: memberRecordToAdminView(saved),
    });
  } catch (error) {
    console.error('Erro ao salvar membro:', error);
    return NextResponse.json(
      { error: 'Não foi possível salvar o membro.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) {
    return NextResponse.json(
      { error: 'Acesso restrito a administradores.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json().catch(() => null)) as {
      uid?: unknown;
      action?: unknown;
      durationMode?: unknown;
      durationDays?: unknown;
      confirmed?: unknown;
      blocked?: unknown;
      password?: unknown;
      displayName?: unknown;
    } | null;

    const uid = typeof body?.uid === 'string' ? body.uid.trim() : '';
    if (!uid || !FIELD_LIMITS.ID_PATTERN.test(uid)) {
      return NextResponse.json(
        { error: 'Identificador de membro inválido.' },
        { status: 400 }
      );
    }

    const members = await readMembersStore();
    const idx = members.findIndex((m) => m.uid === uid);
    if (idx < 0) {
      return NextResponse.json(
        { error: 'Membro não encontrado.' },
        { status: 404 }
      );
    }

    const current = members[idx];
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (body?.action === 'set_duration') {
      if (body.confirmed !== true) {
        return NextResponse.json(
          { error: 'Confirme a alteração de tempo antes de aplicar.' },
          { status: 400 }
        );
      }

      const isLifetime = body.durationMode === 'lifetime';
      const rawDays =
        typeof body.durationDays === 'number'
          ? body.durationDays
          : Number(body.durationDays);

      if (!isLifetime && rawDays === 0) {
        const expiredIso = new Date(nowMs - 60000).toISOString();
        members[idx] = {
          ...current,
          planStatus: 'expired',
          isLifetime: false,
          durationDays: 0,
          accessExpiresAtIso: expiredIso,
          updatedAtIso: nowIso,
        };
        await writeMembersStore(members);
        void expireSupabaseProfileByEmail(current.email).catch(() => {});
        return NextResponse.json({
          ok: true,
          member: memberRecordToAdminView(members[idx]),
        });
      }

      const clampedDays = isLifetime
        ? 0
        : Number.isFinite(rawDays) && rawDays >= 1
          ? Math.min(3650, Math.round(rawDays))
          : 30;
      const expiryIso = isLifetime
        ? new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString()
        : new Date(nowMs + clampedDays * 86400000).toISOString();

      members[idx] = {
        ...current,
        planStatus: 'active',
        isLifetime,
        durationDays: clampedDays,
        accessExpiresAtIso: expiryIso,
        updatedAtIso: nowIso,
      };
      await writeMembersStore(members);
      void activateSupabaseProfileByEmail(
        current.email,
        isLifetime ? 3650 : clampedDays,
        expiryIso
      ).catch(() => {});

      return NextResponse.json({
        ok: true,
        member: memberRecordToAdminView(members[idx]),
      });
    }

    if (body?.action === 'set_blocked') {
      const blocked = Boolean(body.blocked);
      members[idx] = {
        ...current,
        blocked,
        planStatus: blocked
          ? 'expired'
          : current.isLifetime ||
              Date.parse(current.accessExpiresAtIso) > nowMs
            ? 'active'
            : 'expired',
        updatedAtIso: nowIso,
      };
      await writeMembersStore(members);
      if (blocked) {
        void expireSupabaseProfileByEmail(current.email).catch(() => {});
      }
      return NextResponse.json({
        ok: true,
        member: memberRecordToAdminView(members[idx]),
      });
    }

    if (body?.action === 'update_credentials') {
      const cleanPassword =
        typeof body.password === 'string' ? body.password.trim() : '';
      const cleanName = sanitizeDisplayName(
        body.displayName ?? current.displayName,
        current.email
      );

      let passwordSalt = current.passwordSalt;
      let passwordHash = current.passwordHash;
      let encryptedPassword = current.encryptedPassword;

      if (cleanPassword) {
        if (cleanPassword.length < 4 || cleanPassword.length > 128) {
          return NextResponse.json(
            { error: 'A senha deve ter entre 4 e 128 caracteres.' },
            { status: 400 }
          );
        }
        const hashed = hashPassword(cleanPassword);
        passwordSalt = hashed.salt;
        passwordHash = hashed.hash;
        encryptedPassword = encryptPasswordForAdmin(cleanPassword);
      }

      members[idx] = {
        ...current,
        displayName: cleanName,
        passwordSalt,
        passwordHash,
        encryptedPassword,
        updatedAtIso: nowIso,
      };
      await writeMembersStore(members);
      return NextResponse.json({
        ok: true,
        member: memberRecordToAdminView(members[idx]),
      });
    }

    return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
  } catch (error) {
    console.error('Erro ao atualizar membro:', error);
    return NextResponse.json(
      { error: 'Falha ao atualizar membro.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) {
    return NextResponse.json(
      { error: 'Acesso restrito a administradores.' },
      { status: 403 }
    );
  }

  try {
    const queryUid = req.nextUrl.searchParams.get('uid');
    const body = (await req.json().catch(() => ({}))) as { uid?: unknown };
    const uid = (
      queryUid ||
      (typeof body.uid === 'string' ? body.uid : '')
    ).trim();

    if (!uid || !FIELD_LIMITS.ID_PATTERN.test(uid)) {
      return NextResponse.json(
        { error: 'Identificador de membro inválido.' },
        { status: 400 }
      );
    }

    const members = await readMembersStore();
    const target = members.find((m) => m.uid === uid);
    if (!target) {
      return NextResponse.json(
        { error: 'Membro não encontrado.' },
        { status: 404 }
      );
    }

    const remaining = members.filter((m) => m.uid !== uid);
    await writeMembersStore(remaining);

    const userData = await readUserDataStore();
    delete userData.favoritesByUid[uid];
    delete userData.generationsByUid[uid];
    await writeUserDataStore(userData);

    void expireSupabaseProfileByEmail(target.email).catch(() => {});

    return NextResponse.json({ ok: true, deletedEmail: target.email });
  } catch (error) {
    console.error('Erro ao excluir membro:', error);
    return NextResponse.json(
      { error: 'Falha ao excluir membro.' },
      { status: 500 }
    );
  }
}
