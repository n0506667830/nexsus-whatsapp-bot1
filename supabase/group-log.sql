-- Messages of the work groups a manager asked the bot to keep (log_groups). No app user can read the table; the office reads it with SQL.
create table if not exists public.group_log(id text primary key, chat text not null, grp text, sender text, kind text, body text, extra text, at timestamptz not null, saved_at timestamptz not null default now());
alter table public.group_log enable row level security;
revoke all on public.group_log from anon, authenticated;

create or replace function public.group_log_put(tok text, items jsonb) returns int
language plpgsql security definer set search_path to 'public'
as $$
declare n int;
begin
  if bot_ok(tok) is not true then raise exception 'bad key'; end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 200 then raise exception 'bad items'; end if;
  insert into group_log(id, chat, grp, sender, kind, body, extra, at)
    select x->>'id', x->>'chat', x->>'grp', x->>'sender', x->>'kind', left(x->>'body', 4000), left(x->>'extra', 2000), to_timestamp((x->>'at')::numeric / 1000)
    from jsonb_array_elements(items) x on conflict (id) do nothing;
  get diagnostics n = row_count;
  delete from group_log where at < now() - interval '120 days';
  return n;
end $$;
grant execute on function public.group_log_put(text, jsonb) to anon, authenticated;
