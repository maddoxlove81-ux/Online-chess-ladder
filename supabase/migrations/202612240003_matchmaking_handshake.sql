-- Ensure the first player in a random match receives the game as well.
-- The waiting player's queue row temporarily stores the matched game ID.

alter table public.chess_matchmaking_queue
  add column if not exists matched_game_id uuid references public.chess_games(id) on delete set null;

create index if not exists chess_matchmaking_queue_matched_game_idx
  on public.chess_matchmaking_queue (matched_game_id)
  where matched_game_id is not null;

create or replace function public.chess_find_match()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_opponent uuid;
  v_waiting_game uuid;
  v_game public.chess_games%rowtype;
begin
  if v_me is null then
    raise exception 'Sign in is required to play online.';
  end if;

  perform pg_advisory_xact_lock(hashtext('chess_ladder_matchmaking'));

  select matched_game_id into v_waiting_game
  from public.chess_matchmaking_queue
  where player_id = v_me and matched_game_id is not null
  for update;

  if v_waiting_game is not null then
    select * into v_game from public.chess_games where id = v_waiting_game;
    delete from public.chess_matchmaking_queue where player_id = v_me;
    if found then
      return jsonb_build_object(
        'state','matched',
        'game_id',v_game.id,
        'color',case when v_game.white_player = v_me then 'white' else 'black' end
      );
    end if;
  end if;

  select player_id into v_opponent
  from public.chess_matchmaking_queue
  where player_id <> v_me and matched_game_id is null
  order by queued_at
  limit 1
  for update skip locked;

  if v_opponent is not null then
    if random() < 0.5 then
      insert into public.chess_games (white_player, black_player, status)
      values (v_me, v_opponent, 'active') returning * into v_game;
    else
      insert into public.chess_games (white_player, black_player, status)
      values (v_opponent, v_me, 'active') returning * into v_game;
    end if;

    update public.chess_matchmaking_queue
      set matched_game_id = v_game.id
      where player_id = v_opponent;
    delete from public.chess_matchmaking_queue where player_id = v_me;

    return jsonb_build_object(
      'state','matched',
      'game_id',v_game.id,
      'color',case when v_game.white_player = v_me then 'white' else 'black' end
    );
  end if;

  insert into public.chess_matchmaking_queue (player_id)
  values (v_me)
  on conflict (player_id) do update
    set queued_at = case
      when public.chess_matchmaking_queue.matched_game_id is null
      then public.chess_matchmaking_queue.queued_at
      else now()
    end;

  return jsonb_build_object('state','waiting');
end;
$$;

revoke all on function public.chess_find_match() from public;
grant execute on function public.chess_find_match() to authenticated;
