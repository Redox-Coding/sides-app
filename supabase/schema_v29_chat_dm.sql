-- 14-dic-2026 (Vacas, dentro-seeker#31) 1:1 chat between two profiles: room "dm:<uuid>:<uuid>" (ids sorted).
-- TEST database only (sides-preview) first; the main app needs it before its next release (idempotent).
-- api/chat.js: only the two people (and Sides admins) read or write; GET ?rooms=1 lists them, GET ?dm=<uuid> gives the room name.
alter table public.chat_messages drop constraint if exists chat_messages_room_check;
alter table public.chat_messages add constraint chat_messages_room_check check (room ~ '^(ev|side|order|dm):[A-Za-z0-9_:-]{1,80}$');
