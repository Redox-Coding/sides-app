-- Dentro schema v32 (23-dic-2026) · both databases. Same function as schema_v10, one change: rows are kept for 2 days, not 2 hours.
-- The limits "per day" (accounts Dentro opens, faucet, reports, feedback, chat) keep one row per day. The clean-up deleted it after 2 hours,
-- so the count started again many times a day. Nothing else changes; it can be run again and with the app in use.
create or replace function public.rl_hit(p_key text, p_win int, p_max int) returns json
language plpgsql security definer set search_path = public as $$
declare w bigint := floor(extract(epoch from now()) / greatest(p_win, 1)); c int;
begin
  insert into public.rate_limits as t (k, win, n) values (left(p_key, 200), w, 1)
    on conflict (k, win) do update set n = t.n + 1 returning n into c;
  if random() < 0.02 then delete from public.rate_limits where at < now() - interval '2 days'; end if;
  return json_build_object('ok', c <= p_max, 'n', c, 'reset', (w + 1) * greatest(p_win, 1));
end $$;
revoke all on function public.rl_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rl_hit(text, int, int) to service_role;
