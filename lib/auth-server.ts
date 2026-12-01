import crypto from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  AdminMemberView,
  FIELD_LIMITS,
  MediaType,
  PlanStatus,
  PromptCategory,
  SEED_PROMPTS,
  UNLIMITED_ADMIN_EXPIRY_MS,
  emailToKey,
  isAdminEmail,
} from '@/lib/prompts-seed';

const DATA_DIR = path.join(process.cwd(), 'data');
const ADMINS_FILE = path.join(DATA_DIR, 'admins-auth.json');
const MEMBERS_FILE = path.join(DATA_DIR, 'members-store.json');
const PROMPTS_FILE = path.join(DATA_DIR, 'prompts-store.json');
const USER_DATA_FILE = path.join(DATA_DIR, 'user-data-store.json');

// Per-process cryptographic fallback shared across all Next.js route chunks (never written to disk)
const RUNTIME_SECRET_SYMBOL = Symbol.for('biblioteca.prompts.runtimeSecret');

function getRuntimeFallbackSecret(): Buffer {
  const globalStore = globalThis as Record<symbol, Buffer | undefined>;
  if (!globalStore[RUNTIME_SECRET_SYMBOL]) {
    globalStore[RUNTIME_SECRET_SYMBOL] = crypto.randomBytes(32);
  }
  return globalStore[RUNTIME_SECRET_SYMBOL];
}

function getSigningSecret(): Buffer {
  const configured =
    process.env.SESSION_SECRET?.trim() ||
    process.env.ADMIN_ACCESS_PASSWORD?.trim();
  if (configured) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  return getRuntimeFallbackSecret();
}

function getCipherKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(Buffer.concat([getSigningSecret(), Buffer.from('member-recovery-v1')]))
    .digest();
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPasswordHash(
  password: string,
  salt: string,
  expectedHashHex: string
): boolean {
  if (!password || !salt || !expectedHashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function encryptPasswordForAdmin(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getCipherKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptPasswordForAdmin(payload?: string): string {
  if (!payload) return '';
  const parts = payload.split('.');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getCipherKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return '';
  }
}

export interface SessionTokenPayload {
  uid: string;
  email: string;
  role: 'admin' | 'member';
  exp: number;
}

export function signSessionToken(payload: SessionTokenPayload): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifySessionTokenSignature(
  token: string
): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  if (!encodedPayload || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encodedPayload)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<SessionTokenPayload>;

    if (
      !parsed.uid ||
      !parsed.email ||
      (parsed.role !== 'admin' && parsed.role !== 'member') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }

    return {
      uid: parsed.uid,
      email: parsed.email.toLowerCase(),
      role: parsed.role,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonFile<T>(filePath: string, data: T): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
}

export interface StoredAdminRecord {
  uid: string;
  email: string;
  displayName: string;
  passwordSalt: string;
  passwordHash: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface StoredMemberRecord {
  uid: string;
  email: string;
  displayName: string;
  passwordSalt: string;
  passwordHash: string;
  encryptedPassword?: string;
  planStatus: PlanStatus;
  durationDays: number;
  isLifetime: boolean;
  blocked: boolean;
  accessExpiresAtIso: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface StoredPromptRecord {
  id: string;
  title: string;
  category: PromptCategory;
  typeLabel: string;
  mediaUrl: string;
  mediaType: MediaType;
  promptText: string;
  authorId: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface StoredGenerationRecord {
  id: string;
  userId: string;
  generatorType: 'video' | 'headlines' | 'custom';
  title: string;
  outputText: string;
  createdAtIso: string;
}

interface UserDataStore {
  favoritesByUid: Record<string, string[]>;
  generationsByUid: Record<string, StoredGenerationRecord[]>;
}

export async function readAdminsStore(): Promise<StoredAdminRecord[]> {
  const list = await readJsonFile<StoredAdminRecord[]>(ADMINS_FILE, []);
  return Array.isArray(list) ? list : [];
}

export async function writeAdminsStore(list: StoredAdminRecord[]): Promise<void> {
  await writeJsonFile(ADMINS_FILE, list);
}

export async function readMembersStore(): Promise<StoredMemberRecord[]> {
  const list = await readJsonFile<StoredMemberRecord[]>(MEMBERS_FILE, []);
  return Array.isArray(list) ? list : [];
}

export async function writeMembersStore(
  list: StoredMemberRecord[]
): Promise<void> {
  await writeJsonFile(MEMBERS_FILE, list);
}

export async function getPromptStore(): Promise<StoredPromptRecord[]> {
  const existing = await readJsonFile<StoredPromptRecord[] | null>(
    PROMPTS_FILE,
    null
  );
  if (Array.isArray(existing) && existing.length > 0) {
    return existing;
  }

  if (existing === null) {
    const baseMs = Date.now();
    const seeded: StoredPromptRecord[] = SEED_PROMPTS.map((item, idx) => {
      const iso = new Date(baseMs - idx * 1000).toISOString();
      return {
        ...item,
        authorId: 'admin_seed',
        createdAtIso: iso,
        updatedAtIso: iso,
      };
    });
    await writeJsonFile(PROMPTS_FILE, seeded);
    return seeded;
  }

  return existing;
}

export async function savePromptStore(list: StoredPromptRecord[]): Promise<void> {
  await writeJsonFile(PROMPTS_FILE, list);
}

export async function readUserDataStore(): Promise<UserDataStore> {
  const data = await readJsonFile<UserDataStore>(USER_DATA_FILE, {
    favoritesByUid: {},
    generationsByUid: {},
  });
  return {
    favoritesByUid: data?.favoritesByUid || {},
    generationsByUid: data?.generationsByUid || {},
  };
}

export async function writeUserDataStore(data: UserDataStore): Promise<void> {
  await writeJsonFile(USER_DATA_FILE, data);
}

export function memberRecordToAdminView(m: StoredMemberRecord): AdminMemberView {
  const recovered = decryptPasswordForAdmin(m.encryptedPassword);
  return {
    uid: m.uid,
    email: m.email,
    displayName: m.displayName,
    passwordPlain: recovered || '••••••••',
    planStatus: m.planStatus,
    durationDays: m.durationDays,
    isLifetime: m.isLifetime,
    blocked: m.blocked,
    accessExpiresAtIso: m.accessExpiresAtIso,
    createdAtIso: m.createdAtIso,
    updatedAtIso: m.updatedAtIso,
  };
}

export interface ActiveSessionResult {
  uid: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  authorized: boolean;
  blocked: boolean;
  isLifetime: boolean;
  planStatus: PlanStatus;
  durationDays: number;
  accessExpiresAtIso: string;
}

export function extractBearerToken(authHeader: string | null): string {
  return authHeader?.replace(/^Bearer\s+/i, '').trim() || '';
}

export async function verifyActiveSession(
  token: string
): Promise<ActiveSessionResult | null> {
  const payload = verifySessionTokenSignature(token);
  if (!payload) return null;

  const cleanEmail = payload.email.toLowerCase();

  if (payload.role === 'admin' && isAdminEmail(cleanEmail)) {
    const admins = await readAdminsStore();
    const record = admins.find((a) => a.email.toLowerCase() === cleanEmail);
    const defaultName = cleanEmail.split('@')[0] || 'Administradora';
    return {
      uid: payload.uid,
      email: cleanEmail,
      displayName: record?.displayName || defaultName,
      isAdmin: true,
      authorized: true,
      blocked: false,
      isLifetime: true,
      planStatus: 'active',
      durationDays: 0,
      accessExpiresAtIso: new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString(),
    };
  }

  const members = await readMembersStore();
  const member = members.find(
    (m) => m.uid === payload.uid && m.email.toLowerCase() === cleanEmail
  );
  if (!member) {
    return null;
  }

  if (member.blocked) {
    return {
      uid: member.uid,
      email: member.email,
      displayName: member.displayName,
      isAdmin: false,
      authorized: false,
      blocked: true,
      isLifetime: member.isLifetime,
      planStatus: 'expired',
      durationDays: member.durationDays,
      accessExpiresAtIso: member.accessExpiresAtIso,
    };
  }

  const expiresMs = Date.parse(member.accessExpiresAtIso);
  const isActive =
    member.isLifetime ||
    (member.planStatus === 'active' &&
      !Number.isNaN(expiresMs) &&
      expiresMs > Date.now());

  return {
    uid: member.uid,
    email: member.email,
    displayName: member.displayName,
    isAdmin: false,
    authorized: isActive,
    blocked: false,
    isLifetime: member.isLifetime,
    planStatus: isActive ? 'active' : 'expired',
    durationDays: member.durationDays,
    accessExpiresAtIso: member.isLifetime
      ? new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString()
      : member.accessExpiresAtIso,
  };
}

export function buildAdminUid(email: string): string {
  return `adm_${emailToKey(email)}`.slice(0, 128);
}

export function buildMemberUid(email: string): string {
  return `mbr_${emailToKey(email)}`.slice(0, 128);
}

export function sanitizeDisplayName(raw: unknown, email: string): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return (trimmed || email.split('@')[0] || 'Membro').slice(
    0,
    FIELD_LIMITS.DISPLAY_NAME_MAX
  );
}
