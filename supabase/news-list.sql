-- Read-only list of the deal room's news articles for the WhatsApp bot. Guarded by the bot's own key, like bot_snapshot.
create or replace function public.news_list(tok text)
returns table(id text, title text, summary text, url text, city text, date text, added bigint)
language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if bot_ok(tok) is not true then raise exception 'bad key'; end if;
  return query select d.id, d.data->>'title', d.data->>'summary', d.data->>'url', d.data->>'city', d.data->>'date', (d.data->>'addedAt')::numeric::bigint
    from docs d where d.col = 'news' and d.data->>'kind' = 'news'
    order by (d.data->>'addedAt')::numeric desc nulls last limit 60;
end $$;
