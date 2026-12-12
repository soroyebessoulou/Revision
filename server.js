// Yebe Révision - serveur : connexion par numéro (OTP SMS), paiement Wave automatique,
// statut Premium, et service de l'interface (dossier public/). Node 18+.
// Vérifiez les champs et l'en-tête de signature dans la documentation Wave Checkout.
const express = require("express");
const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");

const env = process.env;
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
const PRIX = "1000", JOURS = 30;
const app = express();

// ---------- Utilitaires d'authentification ----------
const hmac = (s, key) => crypto.createHmac("sha256", key).update(s).digest("hex");
const safeEq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const normPhone = (p) => String(p || "").replace(/[^0-9]/g, "").replace(/^00/, "").replace(/^225/, "");
const validPhone = (p) => /^\d{10}$/.test(p); // numéros ivoiriens à 10 chiffres

function makeToken(phone) {
  const body = Buffer.from(phone + "." + (Date.now() + 90 * 864e5)).toString("base64url");
  return body + "." + hmac(body, env.SESSION_SECRET);
}
function auth(req, res, next) {
  const [body, sig] = (req.get("Authorization") || "").replace("Bearer ", "").split(".");
  if (!body || !sig || !safeEq(sig, hmac(body, env.SESSION_SECRET))) return res.status(401).json({ error: "auth" });
  const [phone, exp] = Buffer.from(body, "base64url").toString().split(".");
  if (Date.now() > Number(exp)) return res.status(401).json({ error: "auth" });
  req.phone = phone;
  next();
}

// ---------- Envoi de SMS : à brancher sur votre fournisseur ----------
// Exemples : Orange SMS API Côte d'Ivoire, Infobip, Twilio. En attendant, le code s'affiche dans les logs.
async function sendSms(phone, text) {
  if (!env.SMS_API_URL) return console.log("[SMS simulé]", phone, text);
  await fetch(env.SMS_API_URL, {
    method: "POST",
    headers: { Authorization: "Bearer " + env.SMS_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ to: "+225" + phone, text }),
  });
}

// ---------- Connexion par code SMS (OTP) ----------
const otps = new Map(); // phone -> { code, exp, tries, last }
app.post("/api/otp/send", express.json(), async (req, res) => {
  const phone = normPhone(req.body.phone);
  if (!validPhone(phone)) return res.status(400).json({ error: "Numéro invalide (10 chiffres)." });
  const old = otps.get(phone);
  if (old && Date.now() - old.last < 60000) return res.status(429).json({ error: "Patientez 1 minute avant de redemander un code." });
  const code = String(crypto.randomInt(100000, 1000000));
  otps.set(phone, { code, exp: Date.now() + 10 * 60000, tries: 0, last: Date.now() });
  await sendSms(phone, "Yebe Révision : votre code est " + code);
  res.json({ ok: true });
});
app.post("/api/otp/verify", express.json(), (req, res) => {
  const phone = normPhone(req.body.phone), o = otps.get(phone);
  if (!o || Date.now() > o.exp || o.tries >= 5) return res.status(400).json({ error: "Code expiré. Redemandez-en un." });
  o.tries++;
  if (!safeEq(String(req.body.code || ""), o.code)) return res.status(400).json({ error: "Code incorrect." });
  otps.delete(phone);
  res.json({ token: makeToken(phone) });
});

// ---------- Paiement Wave ----------
app.post("/api/pay", auth, async (req, res) => {
  const r = await fetch("https://api.wave.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.WAVE_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      amount: PRIX, currency: "XOF", client_reference: req.phone + ":" + Date.now(),
      success_url: env.APP_URL + "/?paiement=ok", error_url: env.APP_URL + "/?paiement=echec",
    }),
  });
  const s = await r.json();
  if (!r.ok) return res.status(502).json({ error: "Wave indisponible, réessayez." });
  await db.from("payments").insert({ session_id: s.id, user_id: req.phone, status: "pending" });
  res.json({ url: s.wave_launch_url });
});

// Wave confirme le paiement : signature vérifiée, traité une seule fois
app.post("/api/wave-webhook", express.raw({ type: "*/json" }), async (req, res) => {
  const h = req.get("Wave-Signature") || "";
  const t = (h.match(/t=(\d+)/) || [])[1], sig = (h.match(/v1=([a-f0-9]+)/) || [])[1];
  if (!t || !sig) return res.sendStatus(400);
  if (!safeEq(sig, hmac(t + req.body.toString(), env.WAVE_WEBHOOK_SECRET))) return res.sendStatus(401);
  const ev = JSON.parse(req.body.toString()), d = ev.data || {};
  if (ev.type !== "checkout.session.completed" || d.payment_status !== "succeeded" || String(d.amount) !== PRIX)
    return res.sendStatus(200);
  const { data: p } = await db.from("payments")
    .update({ status: "paid", wave_tx: d.transaction_id || d.id })
    .eq("session_id", d.id).eq("status", "pending").select().single();
  if (!p) return res.sendStatus(200); // déjà traité ou inconnu
  const { data: sub } = await db.from("subs").select("until").eq("user_id", p.user_id).maybeSingle();
  const base = Math.max(Date.now(), sub ? new Date(sub.until).getTime() : 0);
  await db.from("subs").upsert({ user_id: p.user_id, until: new Date(base + JOURS * 864e5).toISOString() });
  res.sendStatus(200);
});

// ---------- Statut Premium ----------
app.get("/api/status", auth, async (req, res) => {
  const { data } = await db.from("subs").select("until").eq("user_id", req.phone).maybeSingle();
  const ok = !!data && new Date(data.until) > new Date();
  res.json({ premium: ok, until: ok ? data.until : null });
});

app.use(express.static("public"));
app.listen(env.PORT || 3000, () => console.log("Yebe Révision prêt"));

/* Tables Supabase (SQL Editor) :
create table subs(user_id text primary key, until timestamptz not null);
create table payments(session_id text primary key, user_id text, status text, wave_tx text unique);
*/
