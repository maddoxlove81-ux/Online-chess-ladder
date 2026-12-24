const { createClient } = require("@supabase/supabase-js");
module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  const token = (req.headers.authorization || "").replace(/^Bearer\\s+/i, "");
  if (!url || !key || !token) return res.status(401).json({ error: "Online session unavailable." });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return res.status(401).json({ error: "Please refresh your online session." });
  const { data, error } = await db.from("chess_player_profiles").upsert({ player_id: auth.user.id }, { onConflict: "player_id", ignoreDuplicates: true }).select().maybeSingle();
  if (error) return res.status(500).json({ error: "Could not load your online rating." });
  if (data) return res.status(200).json({ profile: data });
  const result = await db.from("chess_player_profiles").select("*").eq("player_id", auth.user.id).single();
  if (result.error) return res.status(500).json({ error: "Could not load your online rating." });
  return res.status(200).json({ profile: result.data });
};
