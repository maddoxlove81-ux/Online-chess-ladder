const { createClient } = require("@supabase/supabase-js");
const { Chess } = require("chess.js");

function reply(res, status, body) {
  return res.status(status).json(body);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return reply(res, 405, { error: "Use POST." });
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !serviceKey) return reply(res, 503, { error: "Server Supabase credentials are missing in Vercel." });

  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return reply(res, 401, { error: "Please reconnect to your online session." });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return reply(res, 401, { error: "Your online session expired. Refresh the page and try again." });

  const { gameId, from, to, promotion } = req.body || {};
  if (!gameId || !/^[a-h][1-8]$/.test(from || "") || !/^[a-h][1-8]$/.test(to || "")) {
    return reply(res, 400, { error: "The move details were incomplete." });
  }

  const { data: row, error: readError } = await admin.from("chess_games").select("*").eq("id", gameId).maybeSingle();
  if (readError || !row) return reply(res, 404, { error: "This game could not be found." });
  if (row.status !== "active") return reply(res, 409, { error: "This game is no longer active." });

  const userId = authData.user.id;
  const color = row.white_player === userId ? "w" : row.black_player === userId ? "b" : null;
  if (!color) return reply(res, 403, { error: "You are not a player in this game." });

  let chess;
  try {
    chess = new Chess(row.fen);
    if (chess.turn() !== color) return reply(res, 409, { error: "It's the other player's turn." });
    const move = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
    if (!move) return reply(res, 400, { error: "That move is not legal." });
  } catch (e) {
    return reply(res, 400, { error: "That move could not be applied." });
  }

  const ended = chess.isGameOver();
  let result = null;
  if (ended) result = chess.isCheckmate() ? (chess.turn() === "w" ? "black" : "white") : "draw";
  const update = {
    fen: chess.fen(),
    pgn: chess.pgn(),
    move_number: (row.move_number || 0) + 1,
    updated_at: new Date().toISOString()
  };
  if (ended) { update.status = "completed"; update.result = result; }

  const { data: saved, error: saveError } = await admin.from("chess_games")
    .update(update).eq("id", gameId).eq("status", "active").eq("updated_at", row.updated_at)
    .select("*").maybeSingle();
  if (saveError) return reply(res, 500, { error: "The move could not be saved. Please try again." });
  if (!saved) return reply(res, 409, { error: "The board changed before your move was saved. Please wait for it to update." });

  let ratings = null;
  if (ended) {
    try {
      const ids = [row.white_player, row.black_player];
      await admin.from("chess_player_profiles").upsert(ids.map(player_id => ({ player_id })), { onConflict: "player_id", ignoreDuplicates: true });
      const { data: profiles, error: profileError } = await admin.from("chess_player_profiles").select("*").in("player_id", ids);
      if (profileError) throw profileError;
      const white = profiles.find(p => p.player_id === row.white_player);
      const black = profiles.find(p => p.player_id === row.black_player);
      const scoreW = result === "white" ? 1 : result === "draw" ? 0.5 : 0;
      const next = (p, score, opponentRating) => {
        const games = p.games_played || 0;
        let rating = p.rating || 100, placement = Number(p.placement_score || 0);
        if (games < 3) {
          placement += score;
          rating = Math.max(100, Math.min(300, 100 + Math.round(200 * placement / 3)));
        } else {
          const expected = 1 / (1 + Math.pow(10, ((opponentRating || 100) - rating) / 400));
          rating = Math.max(100, Math.min(4000, Math.round(rating + 32 * (score - expected))));
        }
        return { player_id: p.player_id, rating, games_played: games + 1, placement_score: placement,
          wins: p.wins + (score === 1 ? 1 : 0), draws: p.draws + (score === 0.5 ? 1 : 0),
          losses: p.losses + (score === 0 ? 1 : 0), updated_at: new Date().toISOString() };
      };
      const updates = [next(white, scoreW, black.rating), next(black, 1 - scoreW, white.rating)];
      const { error: ratingError } = await admin.from("chess_player_profiles").upsert(updates, { onConflict: "player_id" });
      if (ratingError) throw ratingError;
      ratings = updates;
    } catch (e) {
      console.error("Rating update failed after completed game:", e);
    }
  }
  return reply(res, 200, { game: saved, ratings });
};
