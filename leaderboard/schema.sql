-- Life of Colors leaderboard (Supabase / Postgres).
-- Run once in the Supabase dashboard: SQL Editor -> paste -> Run. Safe to run again.
--
-- One board for everybody (rules: src/engine/leaderboard.js). Points: every star counts its
-- place's level number. The table keeps only the best 100 rows; the game shows the top 10 and a
-- player's own rank up to 100.
--
-- Privacy by design: a row is a name the player typed, their points, and when the points last
-- grew. Nothing links it to telemetry, a visit, a device or a person. A row is changed only with
-- its key, which the database stores hashed; the browser keeps the key (for the visit, or with
-- the saved progress when the player allowed saving).
--
-- Access: the public (anon/publishable) key can neither read nor write the table; it may only
-- call the three functions below (security definer). The owner can delete rows in the dashboard.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.leaderboard (
  id        bigint generated always as identity primary key,
  key_hash  text not null unique,
  name      text not null check (char_length(name) between 1 and 12 and name ~ '^[[:alnum:] ]+$'),
  points    integer not null check (points between 1 and 1000000),
  since     timestamptz not null default now()      -- when the points last grew (earlier = above on a tie)
);
create index if not exists leaderboard_rank on public.leaderboard (points desc, since asc);

alter table public.leaderboard enable row level security;      -- no policies: no direct access
revoke all on public.leaderboard from anon, authenticated;

-- The top 10: rank, name, points, and whether the row is the caller's (p_key).
create or replace function public.lb_top(p_key text default null)
returns table (rank integer, name text, points integer, mine boolean)
language sql stable security definer set search_path = public, extensions as $$
  select (row_number() over (order by l.points desc, l.since asc))::integer,
         l.name, l.points,
         p_key is not null and l.key_hash = encode(digest(p_key, 'sha256'), 'hex')
  from public.leaderboard l
  order by l.points desc, l.since asc
  limit 10
$$;

-- The rank p_points takes on the board (the caller's own row, p_key, left out), or null beyond 100.
create or replace function public.lb_rank(p_points integer, p_key text default null)
returns integer
language sql stable security definer set search_path = public, extensions as $$
  select case when r <= 100 then r end from (
    select (count(*) + 1)::integer as r
    from public.leaderboard l
    where l.points >= p_points
      and (p_key is null or l.key_hash <> encode(digest(p_key, 'sha256'), 'hex'))
  ) x
$$;

-- Enter or update a row. With the key of an existing row: that row gets the name and (if higher)
-- the points. Otherwise a new row, if the points make the best 100. Returns the row's key (a new
-- one for a new row), or null when nothing was stored. Then rows beyond 100 are removed.
create or replace function public.lb_submit(p_name text, p_points integer, p_key text default null)
returns text
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_key  text;
  v_hit  bigint;
begin
  if char_length(v_name) not between 1 and 12 or v_name !~ '^[[:alnum:] ]+$'
     or p_points is null or p_points not between 1 and 1000000 then
    return null;
  end if;
  if p_key is not null and p_key ~ '^[0-9a-f-]{20,64}$' then
    update public.leaderboard l
       set name = v_name,
           since = case when p_points > l.points then now() else l.since end,
           points = greatest(l.points, p_points)
     where l.key_hash = encode(digest(p_key, 'sha256'), 'hex')
    returning l.id into v_hit;
    if v_hit is not null then
      v_key := p_key;
    end if;
  end if;
  if v_key is null then
    if public.lb_rank(p_points) is null then
      return null;                                  -- not good enough for the best 100
    end if;
    v_key := replace(gen_random_uuid()::text, '-', '');
    insert into public.leaderboard (key_hash, name, points)
    values (encode(digest(v_key, 'sha256'), 'hex'), v_name, p_points);
  end if;
  delete from public.leaderboard
   where id in (select id from public.leaderboard order by points desc, since asc offset 100);
  return v_key;
end
$$;

revoke all on function public.lb_top(text), public.lb_rank(integer, text), public.lb_submit(text, integer, text) from public;
grant execute on function public.lb_top(text), public.lb_rank(integer, text), public.lb_submit(text, integer, text) to anon, authenticated;
