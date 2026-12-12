-- MarketPilot encrypted, per-user practice-book backups.
-- Encrypted backup payload only: no plaintext balances, exchange API keys, or bank data.
-- The client encrypts the payload with AES-256-GCM before it reaches Supabase.
create table if not exists public.marketpilot_cloud_backups (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null
    check (
      jsonb_typeof(payload) = 'object'
      and payload ->> 'format' = 'marketpilot-encrypted-backup'
      and payload ->> 'cipher' = 'AES-256-GCM'
      and payload ->> 'kdf' = 'PBKDF2-SHA-256'
    ),
  updated_at timestamptz not null default now()
);

comment on table public.marketpilot_cloud_backups is
  'One encrypted MarketPilot local practice-book backup per auth user. No API credentials or plaintext financial records.';

alter table public.marketpilot_cloud_backups enable row level security;

revoke all on table public.marketpilot_cloud_backups from anon;
revoke all on table public.marketpilot_cloud_backups from authenticated;
grant select, insert, update on table public.marketpilot_cloud_backups to authenticated;

drop policy if exists "Users read their own MarketPilot backup" on public.marketpilot_cloud_backups;
create policy "Users read their own MarketPilot backup"
  on public.marketpilot_cloud_backups
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users create their own MarketPilot backup" on public.marketpilot_cloud_backups;
create policy "Users create their own MarketPilot backup"
  on public.marketpilot_cloud_backups
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users update their own MarketPilot backup" on public.marketpilot_cloud_backups;
create policy "Users update their own MarketPilot backup"
  on public.marketpilot_cloud_backups
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
