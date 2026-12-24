-- Chess Ladder online multiplayer foundation
-- Run this file in the Supabase SQL Editor for the project connected to Vercel.

create extension if not exists pgcrypto;

create table if not exists public.chess_games (
  id uuid primary key default gen_random_uuid(),
  white_player uuid not null references auth.users(id) on delete cascade,
  black_player uuid references auth.users(id) on delete cascade,
  room_code text unique,
  status text not null default 'waiting' check (status in ('waiting','active','completed','cancelled')),
  fen text not null default 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  pgn text not null default '',
  result text check (result in ('white','black','draw')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (white_player is distinct from black_player)
);

create table if not exists public.chess_matchmaking_queue (
  player_id uuid primary key references auth.users(id) on delete cascade,
  queued_at timestamptz not null default now()
);

create index if not exists chess_matchmaking_queue_queued_at_idx
  on public.chess_matchmaking_queue (queued_at);

alter table public.chess_games enable row level security;
alter table public.chess_matchmaking_queue enable row level security;

drop policy if exists "Players can read their own games" on public.chess_games;
create policy "Players can read their own games"
  on public.chess_games for select to authenticated
  using (auth.uid() = white_player or auth.uid() = black_player);

drop policy if exists "Players can read their own queue entry" on public.chess_matchmaking_queue;
create policy "Players can read their own queue entry"
  on public.chess_matchmaking_queue for select to authenticated
  using (auth.uid() = player_id);

revoke all on public.chess_games from anon, authenticated;
revoke all on public.chess_matchmaking_queue from anon, authenticated;
grant select on public.chess_games to authenticated;
grant select on public.chess_matchmaking_queue to authenticated;

create or replace function public.chess_find_match()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_opponent uuid;
  v_game public.chess_games%rowtype;
begin
  if v_me is null then
    raise exception 'Sign in is required to play online.';
  end if;

  -- Serialize queue pairing so two simultaneous requests cannot claim the same player.
  perform pg_advisory_xact_lock(hashtext('chess_ladder_matchmaking'));

  select player_id into v_opponent
  from public.chess_matchmaking_queue
  where player_id <> v_me
  order by queued_at
  for update skip locked
  limit 1;

  if v_opponent is not null then
    delete from public.chess_matchmaking_queue where player_id in (v_me, v_opponent);

    if random() < 0.5 then
      insert into public.chess_games (white_player, black_player, status)
      values (v_me, v_opponent, 'active') returning * into v_game;
      return jsonb_build_object('state','matched','game_id',v_game.id,'color','white');
    else
      insert into public.chess_games (white_player, black_player, status)
      values (v_opponent, v_me, 'active') returning * into v_game;
      return jsonb_build_object('state','matched','game_id',v_game.id,'color','black');
    end if;
  end if;

  insert into public.chess_matchmaking_queue (player_id)
  values (v_me)
  on conflict (player_id) do update set queued_at = now();

  return jsonb_build_object('state','waiting');
end;
$$;

create or replace function public.chess_leave_queue()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.chess_matchmaking_queue where player_id = auth.uid();
$$;

create or replace function public.chess_create_friend_game()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_code text;
  v_game public.chess_games%rowtype;
begin
  if v_me is null then
    raise exception 'Sign in is required to create a private game.';
  end if;

  loop
    v_code := upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 6));
    exit when not exists (select 1 from public.chess_games where room_code = v_code);
  end loop;

  insert into public.chess_games (white_player, room_code, status)
  values (v_me, v_code, 'waiting')
  returning * into v_game;

  return jsonb_build_object('game_id',v_game.id,'room_code',v_code,'color','white');
end;
$$;

create or replace function public.chess_join_friend_game(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_game public.chess_games%rowtype;
begin
  if v_me is null then
    raise exception 'Sign in is required to join a private game.';
  end if;

  select * into v_game
  from public.chess_games
  where room_code = upper(trim(p_room_code))
    and status = 'waiting'
    and black_player is null
  for update;

  if not found then
    raise exception 'That room code is invalid or the game is already full.';
  end if;
  if v_game.white_player = v_me then
    raise exception 'You cannot join your own room.';
  end if;

  update public.chess_games
  set black_player = v_me, status = 'active', updated_at = now()
  where id = v_game.id
  returning * into v_game;

  return jsonb_build_object('game_id',v_game.id,'color','black');
end;
$$;

revoke all on function public.chess_find_match() from public;
revoke all on function public.chess_leave_queue() from public;
revoke all on function public.chess_create_friend_game() from public;
revoke all on function public.chess_join_friend_game(text) from public;
grant execute on function public.chess_find_match() to authenticated;
grant execute on function public.chess_leave_queue() to authenticated;
grant execute on function public.chess_create_friend_game() to authenticated;
grant execute on function public.chess_join_friend_game(text) to authenticated;

-- Allow Supabase Realtime to publish game-row changes.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'chess_games'
  ) then
    alter publication supabase_realtime add table public.chess_games;
  end if;
end
$$;
