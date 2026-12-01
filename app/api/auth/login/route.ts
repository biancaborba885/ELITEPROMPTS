import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  UNLIMITED_ADMIN_EXPIRY_MS,
  isAdminEmail,
} from '@/lib/prompts-seed';
import {
  buildAdminUid,
  readAdminsStore,
  readMembersStore,
  sanitizeDisplayName,
  signSessionToken,
  verifyPasswordHash,
} from '@/lib/auth-server';
import { upsertSupabaseProfile } from '@/lib/supabase-server';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function timingSafeTextEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      email?: unknown;
      password?: unknown;
    } | null;

    const cleanEmail =
      typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const cleanPassword =
      typeof body?.password === 'string' ? body.password.trim() : '';

    if (
      !cleanEmail ||
      cleanEmail.length > 254 ||
      !EMAIL_PATTERN.test(cleanEmail)
    ) {
      return NextResponse.json(
        { error: 'Informe um e-mail válido.' },
        { status: 400 }
      );
    }

    if (isAdminEmail(cleanEmail)) {
      const admins = await readAdminsStore();
      const adminRecord = admins.find(
        (a) => a.email.toLowerCase() === cleanEmail
      );
      const envAdminPass = process.env.ADMIN_ACCESS_PASSWORD?.trim() || '';

      if (!adminRecord && !envAdminPass) {
        return NextResponse.json({
          ok: false,
          needsAdminSetup: true,
        });
      }

      if (!cleanPassword) {
        return NextResponse.json(
          { error: 'Digite sua senha para entrar.' },
          { status: 400 }
        );
      }

      const matchesEnv =
        Boolean(envAdminPass) && timingSafeTextEqual(cleanPassword, envAdminPass);
      const matchesStored =
        Boolean(adminRecord) &&
        verifyPasswordHash(
          cleanPassword,
          adminRecord!.passwordSalt,
          adminRecord!.passwordHash
        );

      if (!matchesEnv && !matchesStored) {
        return NextResponse.json(
          { error: 'E-mail ou senha incorretos.' },
          { status: 401 }
        );
      }

      const uid = adminRecord?.uid || buildAdminUid(cleanEmail);
      const displayName =
        adminRecord?.displayName || sanitizeDisplayName(undefined, cleanEmail);
      const expiryIso = new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString();

      const token = signSessionToken({
        uid,
        email: cleanEmail,
        role: 'admin',
        exp: Date.now() + 7 * 86400000,
      });

      void upsertSupabaseProfile({
        uid,
        email: cleanEmail,
        displayName,
        planStatus: 'active',
        accessExpiresAtIso: expiryIso,
      }).catch(() => {});

      return NextResponse.json({
        ok: true,
        token,
        user: {
          uid,
          email: cleanEmail,
          displayName,
          isAdmin: true,
          hasActiveAccess: true,
          isLifetime: true,
          blocked: false,
          planStatus: 'active' as const,
          durationDays: 0,
          accessExpiresAtIso: expiryIso,
        },
      });
    }

    if (!cleanPassword) {
      return NextResponse.json(
        { error: 'Digite sua senha para entrar.' },
        { status: 400 }
      );
    }

    const members = await readMembersStore();
    const member = members.find((m) => m.email.toLowerCase() === cleanEmail);

    if (
      !member ||
      !verifyPasswordHash(cleanPassword, member.passwordSalt, member.passwordHash)
    ) {
      return NextResponse.json(
        { error: 'E-mail ou senha incorretos.' },
        { status: 401 }
      );
    }

    if (member.blocked) {
      return NextResponse.json(
        {
          error:
            'Seu acesso foi bloqueado pelo administrador. Caso tenha dúvidas, fale no WhatsApp (71) 98478-0205.',
        },
        { status: 403 }
      );
    }

    const expiresMs = Date.parse(member.accessExpiresAtIso);
    const hasActiveAccess =
      member.isLifetime ||
      (member.planStatus === 'active' &&
        !Number.isNaN(expiresMs) &&
        expiresMs > Date.now());
    const effectiveStatus = hasActiveAccess ? 'active' : 'expired';
    const effectiveExpiryIso = member.isLifetime
      ? new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString()
      : member.accessExpiresAtIso;

    const token = signSessionToken({
      uid: member.uid,
      email: member.email.toLowerCase(),
      role: 'member',
      exp: Date.now() + 7 * 86400000,
    });

    void upsertSupabaseProfile({
      uid: member.uid,
      email: member.email,
      displayName: member.displayName,
      planStatus: effectiveStatus,
      accessExpiresAtIso: effectiveExpiryIso,
    }).catch(() => {});

    return NextResponse.json({
      ok: true,
      token,
      user: {
        uid: member.uid,
        email: member.email,
        displayName: member.displayName,
        isAdmin: false,
        hasActiveAccess,
        isLifetime: member.isLifetime,
        blocked: false,
        planStatus: effectiveStatus,
        durationDays: member.durationDays,
        accessExpiresAtIso: effectiveExpiryIso,
      },
    });
  } catch (error) {
    console.error('Erro no login:', error);
    return NextResponse.json(
      { error: 'Não foi possível concluir o login agora.' },
      { status: 500 }
    );
  }
}
