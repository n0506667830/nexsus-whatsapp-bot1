-- Lets the WhatsApp bot read a deal's documents, which are open to members only.
-- The bot asks with its own key for one file by its exact name; that one file is then readable for two minutes.
create table if not exists public.bot_read_tickets(name text primary key, exp timestamptz not null);
alter table public.bot_read_tickets enable row level security;
revoke all on public.bot_read_tickets from anon, authenticated;

create or replace function public.bot_read_ticket(tok text, asset text) returns boolean
language plpgsql security definer set search_path to 'public'
as $$
begin
  if bot_ok(tok) is not true then raise exception 'bad key'; end if;
  if asset is null or asset !~ '^[0-9a-f]{32}$' then raise exception 'bad name'; end if;
  delete from bot_read_tickets where exp < now();
  insert into bot_read_tickets values (asset, now() + interval '2 minutes') on conflict (name) do update set exp = excluded.exp;
  return true;
end $$;

create or replace function public.bot_can_read(n text) returns boolean
language sql stable security definer set search_path to 'public'
as $$ select exists (select 1 from bot_read_tickets where name = n and exp > now()) $$;
grant execute on function public.bot_read_ticket(text, text), public.bot_can_read(text) to anon, authenticated;

alter policy nexsus_assets_docs_members on storage.objects using (
  bucket_id <> 'assets'
  or coalesce(metadata ->> 'mimetype', '') like 'image/%'
  or coalesce(metadata ->> 'mimetype', '') like 'video/%'
  or (select my_app_uid()) is not null
  or bot_can_read(name));
