# Chess Ladder multiplayer setup

The `multiplayer-development` branch adds online matchmaking and private friend rooms.

## Supabase migrations

Run these migrations in order in the Supabase SQL Editor:

1. `supabase/migrations/202612240001_online_multiplayer.sql` (already applied)
2. `supabase/migrations/202612240002_online_ratings_and_moves.sql`
3. `supabase/migrations/202612240003_matchmaking_handshake.sql`

## Vercel environment variables

The Preview and Production environments need these existing Supabase integration variables:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

The service-role key is used only by server-side API routes and must never be exposed to browser code.

The website uses anonymous Supabase Auth so visitors can play without an email address. Anonymous accounts are temporary and tied to their browser session.
