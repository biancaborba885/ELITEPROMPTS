import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  MediaType,
  PlanStatus,
  PromptCategory,
  UNLIMITED_ADMIN_EXPIRY_MS,
  emailToKey,
  isAdminEmail,
} from '@/lib/prompts-seed';

function normalizeSupabaseBaseUrl(rawUrl?: string): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  const url = normalizeSupabaseBaseUrl(process.env.SUPABASE_URL);
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim();
  return Boolean(url && key);
}

export function hasSupabaseServiceRole(): boolean {
  const url = normalizeSupabaseBaseUrl(process.env.SUPABASE_URL);
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return Boolean(url && serviceKey);
}

export function getSupabaseServerClient(
  preferAdmin = true
): SupabaseClient | null {
  const url = normalizeSupabaseBaseUrl(process.env.SUPABASE_URL);
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
  const key = preferAdmin ? serviceKey || anonKey : anonKey || serviceKey;

  if (!url || !key) return null;

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export interface SupabaseProfileInput {
  uid: string;
  email: string;
  displayName: string;
  planStatus: PlanStatus;
  accessExpiresAtIso: string;
}

export async function upsertSupabaseProfile(
  input: SupabaseProfileInput
): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  const cleanEmail = input.email.trim().toLowerCase();
  const cleanName = (
    input.displayName.trim() ||
    cleanEmail.split('@')[0] ||
    'Membro'
  ).slice(0, 100);
  const admin = isAdminEmail(cleanEmail);
  const nowIso = new Date().toISOString();

  try {
    const { error } = await client.from('profiles').upsert(
      {
        uid: input.uid,
        email: cleanEmail,
        display_name: cleanName,
        role: admin ? 'admin' : 'member',
        plan_status: admin ? 'active' : input.planStatus,
        access_expires_at: admin
          ? new Date(UNLIMITED_ADMIN_EXPIRY_MS).toISOString()
          : input.accessExpiresAtIso,
        updated_at: nowIso,
      },
      { onConflict: 'uid' }
    );
    if (error) {
      console.warn('Supabase upsertSupabaseProfile:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Supabase upsertSupabaseProfile falhou:', err);
    return false;
  }
}

export async function getSupabaseProfileByUid(uid: string): Promise<{
  plan_status: PlanStatus;
  access_expires_at: string;
  role: string;
} | null> {
  const client = getSupabaseServerClient(true);
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('profiles')
      .select('plan_status, access_expires_at, role')
      .eq('uid', uid)
      .maybeSingle();

    if (error || !data) return null;
    return data as {
      plan_status: PlanStatus;
      access_expires_at: string;
      role: string;
    };
  } catch {
    return null;
  }
}

export async function activateSupabaseProfileByEmail(
  email: string,
  durationDays = 90,
  expiresAtIsoOverride?: string
): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  const cleanEmail = email.trim().toLowerCase();
  const nowMs = Date.now();
  const parsedOverride = expiresAtIsoOverride
    ? Date.parse(expiresAtIsoOverride)
    : Number.NaN;
  const expiryIso =
    !Number.isNaN(parsedOverride) && parsedOverride > nowMs
      ? new Date(parsedOverride).toISOString()
      : new Date(nowMs + durationDays * 86400000).toISOString();

  try {
    const { error } = await client
      .from('profiles')
      .update({
        plan_status: 'active',
        access_expires_at: expiryIso,
        updated_at: new Date(nowMs).toISOString(),
      })
      .eq('email', cleanEmail);

    if (error) {
      console.warn('Supabase activateSupabaseProfileByEmail:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function expireSupabaseProfileByEmail(
  email: string
): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  const cleanEmail = email.trim().toLowerCase();
  const nowMs = Date.now();
  const expiredIso = new Date(nowMs - 60000).toISOString();

  try {
    const { error } = await client
      .from('profiles')
      .update({
        plan_status: 'expired',
        access_expires_at: expiredIso,
        updated_at: new Date(nowMs).toISOString(),
      })
      .eq('email', cleanEmail);

    if (error) {
      console.warn('Supabase expireSupabaseProfileByEmail:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function upsertSupabaseApprovedPurchase(params: {
  email: string;
  customerName?: string;
  durationDays?: number;
  orderId?: string;
  event?: string;
  grantedBy?: string;
}): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  const cleanEmail = params.email.trim().toLowerCase();
  const emailKey = emailToKey(cleanEmail);

  try {
    const { error } = await client.from('approved_purchases').upsert(
      {
        email_key: emailKey,
        email: cleanEmail,
        customer_name: params.customerName || null,
        plan_status: 'active',
        duration_days: params.durationDays ?? 90,
        order_id: params.orderId || null,
        event: params.event || 'approved',
        granted_by: params.grantedBy || 'cakto_webhook',
        created_at: new Date().toISOString(),
      },
      { onConflict: 'email_key' }
    );
    if (error) {
      console.warn('Supabase upsertSupabaseApprovedPurchase:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function revokeSupabaseApprovedPurchase(
  email: string
): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  const emailKey = emailToKey(email);
  try {
    const { error } = await client
      .from('approved_purchases')
      .update({ plan_status: 'revoked' })
      .eq('email_key', emailKey);
    return !error;
  } catch {
    return false;
  }
}

export async function deleteSupabaseApprovedPurchase(
  emailKey: string
): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  try {
    const { error } = await client
      .from('approved_purchases')
      .delete()
      .eq('email_key', emailKey);
    return !error;
  } catch {
    return false;
  }
}

export async function getSupabaseApprovedPurchaseByEmail(
  email: string
): Promise<{
  durationDays: number;
  customerName?: string;
  createdAtMs: number;
  expiresAtIso: string;
} | null> {
  const client = getSupabaseServerClient(true);
  if (!client) return null;

  const emailKey = emailToKey(email);
  try {
    const { data, error } = await client
      .from('approved_purchases')
      .select('plan_status, duration_days, customer_name, created_at')
      .eq('email_key', emailKey)
      .maybeSingle();

    if (error || !data || data.plan_status !== 'active') return null;

    const durationDays =
      typeof data.duration_days === 'number' && data.duration_days > 0
        ? Math.min(90, data.duration_days)
        : 90;
    const createdAtMs = Date.parse(String(data.created_at || ''));
    if (Number.isNaN(createdAtMs)) return null;

    const expiresAtMs = createdAtMs + durationDays * 86400000;
    if (expiresAtMs <= Date.now()) return null;

    return {
      durationDays,
      customerName: data.customer_name || undefined,
      createdAtMs,
      expiresAtIso: new Date(expiresAtMs).toISOString(),
    };
  } catch {
    return null;
  }
}

export interface SupabasePromptInput {
  id: string;
  title: string;
  category: PromptCategory;
  typeLabel: string;
  mediaUrl: string;
  mediaType: MediaType;
  promptText: string;
  authorId: string;
}

export async function upsertSupabasePrompt(
  item: SupabasePromptInput
): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  const nowIso = new Date().toISOString();
  const cleanTypeLabel = (item.typeLabel.trim() || 'Criativo').slice(0, 40);
  try {
    const { error } = await client.from('prompts').upsert(
      {
        id: item.id,
        title: item.title,
        category: item.category,
        type_label: cleanTypeLabel,
        media_url: item.mediaUrl,
        media_type: item.mediaType,
        prompt_text: item.promptText,
        author_id: item.authorId,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.warn('Supabase upsertSupabasePrompt:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function deleteSupabasePrompt(promptId: string): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  try {
    const { error } = await client.from('prompts').delete().eq('id', promptId);
    return !error;
  } catch {
    return false;
  }
}

export async function setSupabaseFavorite(
  userId: string,
  promptId: string,
  active: boolean
): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  try {
    if (active) {
      const { error } = await client.from('favorites').upsert(
        {
          user_id: userId,
          prompt_id: promptId,
          saved_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,prompt_id' }
      );
      return !error;
    }

    const { error } = await client
      .from('favorites')
      .delete()
      .eq('user_id', userId)
      .eq('prompt_id', promptId);
    return !error;
  } catch {
    return false;
  }
}

export async function saveSupabaseGeneration(params: {
  id: string;
  userId: string;
  generatorType: 'video' | 'headlines' | 'custom';
  title: string;
  outputText: string;
}): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  try {
    const { error } = await client.from('generations').upsert(
      {
        id: params.id,
        user_id: params.userId,
        generator_type: params.generatorType,
        title: params.title,
        output_text: params.outputText,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function deleteSupabaseGeneration(
  userId: string,
  genId: string
): Promise<boolean> {
  const client = getSupabaseServerClient(true);
  if (!client) return false;

  try {
    const { error } = await client
      .from('generations')
      .delete()
      .eq('id', genId)
      .eq('user_id', userId);
    return !error;
  } catch {
    return false;
  }
}

export async function uploadMediaToSupabaseStorage(
  filename: string,
  buffer: Buffer,
  contentType: string
): Promise<string | null> {
  const client = getSupabaseServerClient(true);
  if (!client) return null;

  try {
    const { error } = await client.storage
      .from('media')
      .upload(filename, buffer, {
        contentType,
        upsert: true,
      });

    if (error) {
      console.warn('Supabase Storage upload fallback:', error.message);
      return null;
    }

    const { data } = client.storage.from('media').getPublicUrl(filename);
    return data?.publicUrl || null;
  } catch {
    return null;
  }
}
