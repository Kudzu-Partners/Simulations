-- The catalog now has five-digit ids (10008, 10225, 11007…). The original check
-- allowed three or four digits, so one of them made the whole seed.sql insert fail.
alter table public.known_sims drop constraint if exists known_sims_id_check;
alter table public.known_sims add constraint known_sims_id_check check (id ~ '^[0-9]{3,5}$');
