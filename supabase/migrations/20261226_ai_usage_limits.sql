-- Daily AI limits, shared by the apps in this Supabase project.
-- (The same file is in the penecho-app and OCode-web repositories.)
--
-- ai_usage_limits  how many AI requests an app allows per day
-- ai_usage         how many each account has used
-- ai_usage_take()  records one request for the signed-in caller, or refuses it
--
-- Neither table can be read or changed from a browser. The function works only
-- on the caller's own account and stops counting at the limit, so nobody can
-- use up somebody else's share or reset their own.
-- To change a limit: update public.ai_usage_limits set per_person = 200 where app = 'penecho';
-- Safe to run more than once. Existing limits are kept.

begin;

create table if not exists public.ai_usage_limits (
  app text primary key,
  per_person int not null check (per_person >= 0),
  everyone int not null check (everyone >= 0)
);

create table if not exists public.ai_usage (
  app text not null references public.ai_usage_limits (app) on delete cascade,
  day date not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  used int not null default 0,
  primary key (app, day, user_id)
);

alter table public.ai_usage_limits enable row level security;
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage_limits, public.ai_usage from public, anon, authenticated;

insert into public.ai_usage_limits (app, per_person, everyone) values
  ('penecho', 150, 300),
  ('ocode', 60, 120)
on conflict (app) do nothing;

create or replace function public.ai_usage_take(p_app text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_day date := (now() at time zone 'America/Chicago')::date;
  v_limit public.ai_usage_limits%rowtype;
  v_mine int;
  v_all int;
begin
  if v_user is null then
    return jsonb_build_object('allowed', false, 'reason', 'signed_out');
  end if;

  select * into v_limit from public.ai_usage_limits where app = p_app;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'unknown_app');
  end if;

  -- One request at a time per app, so two at once cannot both take the last one.
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_app, 0));

  select coalesce(sum(used), 0), coalesce(sum(used) filter (where user_id = v_user), 0)
    into v_all, v_mine
    from public.ai_usage where app = p_app and day = v_day;

  if v_mine >= v_limit.per_person then
    return jsonb_build_object('allowed', false, 'reason', 'person', 'limit', v_limit.per_person);
  end if;
  if v_all >= v_limit.everyone then
    return jsonb_build_object('allowed', false, 'reason', 'everyone', 'limit', v_limit.everyone);
  end if;

  insert into public.ai_usage as u (app, day, user_id, used) values (p_app, v_day, v_user, 1)
    on conflict (app, day, user_id) do update set used = u.used + 1;
  delete from public.ai_usage where user_id = v_user and day < v_day - 30;

  return jsonb_build_object('allowed', true, 'used', v_mine + 1, 'limit', v_limit.per_person);
end;
$$;

revoke all on function public.ai_usage_take(text) from public, anon;
grant execute on function public.ai_usage_take(text) to authenticated;

commit;
