-- Schema completo do banco de dados Bia Prompts IA (Supabase / PostgreSQL)

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. TABELAS E RELACIONAMENTOS
-- ============================================================================

create table if not exists public.profiles (
  uid text primary key,
  email text not null unique,
  display_name text not null,
  role text not null default 'member' check (role in ('member', 'admin')),
  plan_status text not null default 'pending' check (plan_status in ('pending', 'active', 'expired')),
  access_expires_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_profiles_uid_format check (uid ~ '^[a-zA-Z0-9_-]{1,128}$'),
  constraint chk_profiles_email_len check (char_length(email) between 3 and 254),
  constraint chk_profiles_name_len check (char_length(display_name) between 1 and 100)
);

create table if not exists public.approved_purchases (
  email_key text primary key,
  email text not null,
  customer_name text,
  plan_status text not null default 'active' check (plan_status in ('active', 'revoked')),
  duration_days integer not null default 90 check (duration_days >= 0 and duration_days <= 3650),
  order_id text,
  event text,
  granted_by text not null,
  created_at timestamptz not null default now(),
  constraint chk_approved_email_key_format check (email_key ~ '^[a-zA-Z0-9_-]{1,128}$'),
  constraint chk_approved_email_len check (char_length(email) between 3 and 254)
);

create table if not exists public.prompts (
  id text primary key,
  title text not null,
  category text not null check (category in ('POV', 'UGC', 'Celular', 'Movimentos', 'Feminino', 'Moda', 'Casa', 'Cenários', 'Kids')),
  type_label text not null,
  media_url text not null,
  media_type text not null check (media_type in ('image', 'video')),
  prompt_text text not null,
  author_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_prompts_id_format check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  constraint chk_prompts_title_len check (char_length(title) between 2 and 120),
  constraint chk_prompts_type_label_len check (char_length(type_label) between 1 and 40),
  constraint chk_prompts_media_url_len check (char_length(media_url) <= 500),
  constraint chk_prompts_text_len check (char_length(prompt_text) between 10 and 4000)
);

create table if not exists public.favorites (
  user_id text not null references public.profiles (uid) on delete cascade,
  prompt_id text not null references public.prompts (id) on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (user_id, prompt_id)
);

create table if not exists public.generations (
  id text primary key,
  user_id text not null references public.profiles (uid) on delete cascade,
  generator_type text not null check (generator_type in ('video', 'headlines', 'custom')),
  title text not null,
  output_text text not null,
  created_at timestamptz not null default now(),
  constraint chk_generations_id_format check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  constraint chk_generations_title_len check (char_length(title) between 1 and 120),
  constraint chk_generations_output_len check (char_length(output_text) between 5 and 6000)
);

-- ============================================================================
-- 2. ÍNDICES
-- ============================================================================

create index if not exists idx_profiles_email on public.profiles (lower(email));
create index if not exists idx_profiles_plan_expiry on public.profiles (plan_status, access_expires_at);
create index if not exists idx_approved_purchases_email on public.approved_purchases (lower(email));
create index if not exists idx_approved_purchases_status on public.approved_purchases (plan_status);
create index if not exists idx_prompts_category on public.prompts (category);
create index if not exists idx_prompts_created_at on public.prompts (created_at desc);
create index if not exists idx_favorites_user_saved on public.favorites (user_id, saved_at desc);
create index if not exists idx_favorites_prompt_id on public.favorites (prompt_id);
create index if not exists idx_generations_user_created on public.generations (user_id, created_at desc);

-- ============================================================================
-- 3. FUNÇÕES AUXILIARES E TRIGGERS
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_prompts_updated_at on public.prompts;
create trigger trg_prompts_updated_at
  before update on public.prompts
  for each row
  execute function public.set_updated_at();

create or replace function public.is_admin_user(check_uid text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.uid = check_uid
      and (
        p.role = 'admin'
        or lower(p.email) in ('biancaborbado123@gmail.com', 'luanasantosarodrigues@gmail.com', 'biancabordado@gmail.com')
      )
  );
$$;

create or replace function public.has_active_subscription(check_uid text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.uid = check_uid
      and (
        p.role = 'admin'
        or lower(p.email) in ('biancaborbado123@gmail.com', 'luanasantosarodrigues@gmail.com', 'biancabordado@gmail.com')
        or (p.plan_status = 'active' and p.access_expires_at > now())
      )
  );
$$;

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS) E POLÍTICAS
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.approved_purchases enable row level security;
alter table public.prompts enable row level security;
alter table public.favorites enable row level security;
alter table public.generations enable row level security;

-- Políticas: public.profiles
drop policy if exists "profiles_service_all" on public.profiles;
create policy "profiles_service_all"
  on public.profiles
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles
  for select
  to authenticated
  using (uid = auth.uid()::text or public.is_admin_user(auth.uid()::text));

drop policy if exists "profiles_admin_manage" on public.profiles;
create policy "profiles_admin_manage"
  on public.profiles
  for all
  to authenticated
  using (public.is_admin_user(auth.uid()::text))
  with check (public.is_admin_user(auth.uid()::text));

-- Políticas: public.approved_purchases
drop policy if exists "approved_purchases_service_all" on public.approved_purchases;
create policy "approved_purchases_service_all"
  on public.approved_purchases
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "approved_purchases_admin_all" on public.approved_purchases;
create policy "approved_purchases_admin_all"
  on public.approved_purchases
  for all
  to authenticated
  using (public.is_admin_user(auth.uid()::text))
  with check (public.is_admin_user(auth.uid()::text));

-- Políticas: public.prompts (somente assinantes ativos e administradores)
drop policy if exists "prompts_service_all" on public.prompts;
create policy "prompts_service_all"
  on public.prompts
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "prompts_select_paid_only" on public.prompts;
create policy "prompts_select_paid_only"
  on public.prompts
  for select
  to authenticated
  using (public.has_active_subscription(auth.uid()::text));

drop policy if exists "prompts_admin_write" on public.prompts;
create policy "prompts_admin_write"
  on public.prompts
  for all
  to authenticated
  using (public.is_admin_user(auth.uid()::text))
  with check (public.is_admin_user(auth.uid()::text));

-- Políticas: public.favorites
drop policy if exists "favorites_service_all" on public.favorites;
create policy "favorites_service_all"
  on public.favorites
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "favorites_select_own_paid" on public.favorites;
create policy "favorites_select_own_paid"
  on public.favorites
  for select
  to authenticated
  using (user_id = auth.uid()::text and public.has_active_subscription(auth.uid()::text));

drop policy if exists "favorites_insert_own_paid" on public.favorites;
create policy "favorites_insert_own_paid"
  on public.favorites
  for insert
  to authenticated
  with check (user_id = auth.uid()::text and public.has_active_subscription(auth.uid()::text));

drop policy if exists "favorites_delete_own_paid" on public.favorites;
create policy "favorites_delete_own_paid"
  on public.favorites
  for delete
  to authenticated
  using (user_id = auth.uid()::text and public.has_active_subscription(auth.uid()::text));

-- Políticas: public.generations
drop policy if exists "generations_service_all" on public.generations;
create policy "generations_service_all"
  on public.generations
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "generations_select_own_paid" on public.generations;
create policy "generations_select_own_paid"
  on public.generations
  for select
  to authenticated
  using (user_id = auth.uid()::text and public.has_active_subscription(auth.uid()::text));

drop policy if exists "generations_insert_own_paid" on public.generations;
create policy "generations_insert_own_paid"
  on public.generations
  for insert
  to authenticated
  with check (user_id = auth.uid()::text and public.has_active_subscription(auth.uid()::text));

drop policy if exists "generations_delete_own_paid" on public.generations;
create policy "generations_delete_own_paid"
  on public.generations
  for delete
  to authenticated
  using (user_id = auth.uid()::text and public.has_active_subscription(auth.uid()::text));

-- ============================================================================
-- 5. STORAGE BUCKET 'media' (FOTOS E VÍDEOS) E POLÍTICAS
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  true,
  26214400,
  array[
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/ogg'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "media_public_read" on storage.objects;
create policy "media_public_read"
  on storage.objects
  for select
  to public
  using (bucket_id = 'media');

drop policy if exists "media_service_write" on storage.objects;
create policy "media_service_write"
  on storage.objects
  for all
  to service_role
  using (bucket_id = 'media')
  with check (bucket_id = 'media');

drop policy if exists "media_admin_insert" on storage.objects;
create policy "media_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'media' and public.is_admin_user(auth.uid()::text));

drop policy if exists "media_admin_update" on storage.objects;
create policy "media_admin_update"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'media' and public.is_admin_user(auth.uid()::text))
  with check (bucket_id = 'media' and public.is_admin_user(auth.uid()::text));

drop policy if exists "media_admin_delete" on storage.objects;
create policy "media_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'media' and public.is_admin_user(auth.uid()::text));
