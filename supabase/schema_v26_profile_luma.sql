-- 13-dic-2026 (Redox feedback on the Seeker app, Vacas-Coded/dentro-seeker#15 / #17): a profile can link the email of its
-- Luma account, so a Luma ticket bought on Dentro is transferred there without typing the email at every purchase.
-- Additive and idempotent. Until it runs, POST /api/me {action:"link"} answers 503 luma_link_unavailable for luma_email
-- and GET /api/me returns linked.luma_email = null (api/me.js reads it apart, so nothing else breaks).
alter table public.profiles add column if not exists luma_email text check (luma_email is null or length(luma_email) <= 200);
