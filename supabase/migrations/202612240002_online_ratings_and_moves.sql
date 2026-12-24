-- Online chess: persistent player ratings and secure move submission support.
-- Existing games and queue are preserved.

create table if not exists public.chess_player_profiles (
  player_id uuid primary key references auth.users(id) on delete cascade,
  rating integer not null default 100 check (rating between 100 and 4000),
  games_played integer not null default 0,
  placement_score numeric(4,2) not null default 0,
  wins integer not null default 0,
  draws integer not null default 0,
  losses integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.chess_player_profiles enable row level security;
drop policy if exists "Players can read their own chess profile" on public.chess_player_profiles;
create policy "Players can read their own chess profile"
  on public.chess_player_profiles for select to authenticated
  using (auth.uid() = player_id);

revoke all on public.chess_player_profiles from anon, authenticated;
grant select on public.chess_player_profiles to authenticated;

alter table public.chess_games
  add column if not exists move_number integer not null default 0;

create index if not exists chess_games_waiting_room_code_idx
  on public.chess_games (room_code) where status = 'waiting';
