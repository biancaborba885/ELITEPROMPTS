import { NextRequest, NextResponse } from 'next/server';
import {
  UNLIMITED_ADMIN_EXPIRY_MS,
  isAdminEmail,
} from '@/lib/prompts-seed';
import {
  buildAdminUid,
  hashPassword,
  readAdminsStore,
  sanitizeDisplayName,
  signSessionToken,
  writeAdminsStore,
} from '@/lib/auth-server';
import { upsertSupabaseProfile } from '@/lib/supabase-server';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      email?: unknown;
      password?: unknown;
      displayName?: unknown;
    } | null;

    const cleanEmail =
      typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const cleanPassword =
      typeof body?.password === 'string' ? body.password.trim() : '';

    if (
      !cleanEmail ||
      !EMAIL_PATTERN.test(cleanEmail) ||
      !isAdminEmail(cleanEmail)
    ) {
      return NextResponse.json(
        { error: 'Este e-mail não possui permissão administrativa.' },
        { status: 403 }
      );
    }

    if (process.env.ADMIN_ACCESS_PASSWORD?.trim()) {
      return NextResponse.json(
        {
          error:
            'A senha administrativa já é gerenciada pelas variáveis do servidor.',
        },
        { status: 409 }
      );
    }

    if (cleanPassword.length < 4 || cleanPassword.length > 128) {
      return NextResponse.json(
        { error: 'A senha deve ter entre 4 e 128 caracteres.' },
        { status: 400 }
      );
    }

    const admins = await readAdminsStore();
    if (admins.some((a) => a.email.toLowerCase() === cleanEmail)) {
      return NextResponse.json(
        {
          error:
            'Esta conta administrativa já possui uma senha cadastrada. Use a tela de login normal.',
        },
        { status: 409 }
      );
    }

    const { salt, hash } = hashPassword(cleanPassword);
    const uid = buildAdminUid(cleanEmail);
    const displayName = sanitizeDisplayName(body?.displayName, cleanEmail);
    const nowIso = new Date().toISOString();
    const expiryIso = new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString();

    admins.push({
      uid,
      email: cleanEmail,
      displayName,
      passwordSalt: salt,
      passwordHash: hash,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });
    await writeAdminsStore(admins);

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
  } catch (error) {
    console.error('Erro no cadastro inicial do admin:', error);
    return NextResponse.json(
      { error: 'Não foi possível configurar a senha administrativa.' },
      { status: 500 }
    );
  }
}
