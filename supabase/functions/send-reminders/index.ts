// Life Todo reminder sender — deployed to Supabase as Edge Function "send-reminders" (verify_jwt: false).
// GET  ?action=key   -> { publicKey } (VAPID public key for the app to subscribe)
// POST ?action=test  -> sends a summary to the signed-in user's devices (Bearer user JWT)
// POST ?action=cron  -> hourly job (x-cron-secret header); sends to devices whose local hour matches
// POST ?action=notify -> { id } of a notifications row (x-cron-secret header; called by a database trigger when
//                        a collaborator shares a new task or assigns you one, finishes a shared list, or asks to rejoin
//                        a list you created) → push to that person's devices
// v1.34 / v1.38: nothing is sent while someone is in Do Not Disturb (switched on, or outside their productive hours, per day),
//        and reminders no longer mention overdue tasks.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function config() {
  const { data, error } = await sb.from("push_config").select("*").eq("id", 1).single();
  if (error) throw error;
  if (data.vapid_public && data.vapid_private) return data;
  const k = webpush.generateVAPIDKeys();
  await sb.from("push_config").update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq("id", 1).is("vapid_public", null);
  const { data: d2 } = await sb.from("push_config").select("*").eq("id", 1).single();
  return d2;
}

function local(tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, hm: `${String(Number(p.hour) % 24).padStart(2, "0")}:${p.minute}` };
}
// v1.34 / v1.38: Do Not Disturb from the synced prefs record (same rules as the app):
// quiet = { auto (Productive hours on), per: 'daily' | 'each', from, to, days: { 0–6: { on, from, to } }, override: { on, until } }
// (old `manual: true` = an override with no end). Default: Productive hours on, 09:00–21:00 every day.
// deno-lint-ignore no-explicit-any
const dayCfg = (q: any, wd: number) => q.per === "each" ? { on: true, from: q.from, to: q.to, ...((q.days || {})[wd] || {}) } : { on: true, from: q.from, to: q.to };
// deno-lint-ignore no-explicit-any
function schedDndAt(q: any, wd: number, hm: string) {
  if (!q.auto) return false;
  const prev = dayCfg(q, (wd + 6) % 7);
  if (prev.on && prev.from > prev.to && hm < prev.to) return false;   // yesterday's hours run past midnight
  const c = dayCfg(q, wd);
  if (!c.on) return true;
  return c.from <= c.to ? !(hm >= c.from && hm < c.to) : !(hm >= c.from);
}
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
// deno-lint-ignore no-explicit-any
function inDnd(prefs: any, tz: string, now = new Date()) {
  const q = { auto: true, per: "daily", from: "09:00", to: "21:00", ...(prefs?.quiet || {}) };
  const o = q.override || (q.manual ? { on: true, until: null } : null);
  if (o && (!o.until || now.toISOString() < new Date(o.until).toISOString())) return !!o.on;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, x.value]));
  return schedDndAt(q, WD[p.weekday] ?? now.getUTCDay(), `${String(Number(p.hour) % 24).padStart(2, "0")}:${p.minute}`);
}

// Any list counts as tasks except internal records (cat starting with "_", e.g. _prefs),
// so new lists added in the app (like Gym) are included automatically.
// deno-lint-ignore no-explicit-any
const isTask = (i: any) => typeof i.cat === "string" && !i.cat.startsWith("_");
const addDays = (s: string, n: number) => { const [y, m, d] = s.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); };
const fmtD = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); };
// v1.25: a checked-off repeating task rests until `hideUntil`; "Notify me" (`notify` = days before due)
// adds it to the first reminder of its notify date as "coming up".
// deno-lint-ignore no-explicit-any
const hasNotify = (i: any) => i.notify !== null && i.notify !== undefined && i.notify !== "";
// deno-lint-ignore no-explicit-any
function summarize(items: any[], date: string, firstOfDay = true) {
  const open = items.filter((i) => !i.deleted && isTask(i) && i.priority !== "optional" &&   // v1.53: optional tasks are never reminded about
    (i.cat === "daily" ? !(i.history || []).includes(date) : i.recur ? true : !i.done) &&
    !(i.recur && i.cat !== "daily" && i.hideUntil && date < i.hideUntil));
  const coming = firstOfDay ? open.filter((i) => i.cat !== "daily" && hasNotify(i) && i.due && Number(i.notify) > 0 && addDays(i.due, -Number(i.notify)) === date) : [];
  const overdue = open.filter((i) => i.cat !== "daily" && i.due && i.due < date);   // v1.34: not mentioned
  const dueToday = open.filter((i) => i.cat !== "daily" && i.due === date);
  const high = open.filter((i) => i.priority === "high" && !overdue.includes(i) && !dueToday.includes(i) && !coming.includes(i));
  const parts = [
    coming.length && `${coming.length} coming up`,
    dueToday.length && `${dueToday.length} due today`,
    high.length && `${high.length} high priority`,
  ].filter(Boolean);
  if (!parts.length) return null;
  const fmtT = (t: string) => { const [h, m] = t.split(":").map(Number); return ` ${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""}${h < 12 ? "am" : "pm"}`; };
  const top = [...coming, ...dueToday, ...high].slice(0, 3)
    .map((i) => `• ${i.title}${coming.includes(i) ? ` — due ${fmtD(i.due)}` : i.due === date && i.dueTime ? fmtT(i.dueTime) : ""}`).join("\n");
  return { title: `Life Todo: ${parts.join(" · ")}`, body: top, badge: dueToday.length, url: "./" };
}

// deno-lint-ignore no-explicit-any
async function sendToUser(userId: string, subs: any[], force = false) {
  const { data: rows } = await sb.from("items").select("data").eq("user_id", userId);
  let items = (rows || []).map((r) => r.data).filter((d) => !d.movedTo);
  // v1.27: tasks in shared lists the person belongs to, assigned to them or to no one.
  // (Whole-Household sharing was retired in v1.27; its tasks now live in a shared list.)
  const { data: mem } = await sb.from("list_members").select("list_id").eq("user_id", userId);
  const lids = (mem || []).map((m) => m.list_id);
  if (lids.length) {
    const { data: shared } = await sb.from("list_items").select("data").in("list_id", lids);
    const have = new Set(items.map((i) => i.id));
    for (const r of shared || []) if (r.data && !have.has(r.data.id) && (!r.data.assignee || r.data.assignee === userId)) items.push(r.data);
  }
  // v1.27.4: categories hidden in Settings → Categories (and deleted custom ones) send no reminders
  const prefsRec = items.find((i) => i.id === "prefs") || {};
  const prefs = prefsRec.catPrefs || {};
  // deno-lint-ignore no-explicit-any
  const off = new Set([...(prefs.hidden || []), ...((prefs.custom || []).filter((c: any) => c.deleted).map((c: any) => c.id))]);
  if (off.size) items = items.filter((i) => !off.has(i.cat));
  let sent = 0;
  for (const s of subs) {
    if (!force && inDnd(prefsRec, s.tz)) continue;
    const now = local(s.tz), first = force || now.hour === Math.min(...((s.hours || []).length ? s.hours : [now.hour]));
    const msg = summarize(items, now.date, first) ||
      (force ? { title: "Life Todo", body: "You're all caught up 🎉 Reminders are working.", badge: 0, url: "./" } : null);
    if (!msg) continue;
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify(msg), { TTL: 3600 });
      sent++;
    } catch (e) {
      // deno-lint-ignore no-explicit-any
      const code = (e as any)?.statusCode;
      if (code === 404 || code === 410) await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      else console.error("push failed", code, String(e));
    }
  }
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const action = new URL(req.url).searchParams.get("action");
  try {
    const cfg = await config();
    webpush.setVapidDetails("mailto:reminders@lifetodo.app", cfg.vapid_public, cfg.vapid_private);

    if (action === "key") return json({ publicKey: cfg.vapid_public });

    if (action === "test") {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const { data: u, error } = await sb.auth.getUser(token);
      if (error || !u.user) return json({ error: "Not signed in" }, 401);
      const { data: subs } = await sb.from("push_subscriptions").select("*").eq("user_id", u.user.id);
      if (!subs?.length) return json({ sent: 0, error: "No devices subscribed" });
      return json({ sent: await sendToUser(u.user.id, subs, true) });
    }

    if (action === "cron") {
      if (req.headers.get("x-cron-secret") !== cfg.cron_secret) return json({ error: "forbidden" }, 403);
      const { data: subs } = await sb.from("push_subscriptions").select("*");
      const due = (subs || []).filter((s) => (s.hours || []).includes(local(s.tz).hour));
      const byUser = new Map<string, typeof due>();
      for (const s of due) byUser.set(s.user_id, [...(byUser.get(s.user_id) || []), s]);
      let sent = 0;
      for (const [uid, list] of byUser) sent += await sendToUser(uid, list);
      return json({ checked: subs?.length || 0, due: due.length, sent });
    }
    if (action === "notify") {
      if (req.headers.get("x-cron-secret") !== cfg.cron_secret) return json({ error: "forbidden" }, 403);
      const { id } = await req.json().catch(() => ({}));
      const { data: n } = await sb.from("notifications").select("*").eq("id", id).maybeSingle();
      if (!n) return json({ sent: 0, error: "not found" });
      const { data: pr } = await sb.from("items").select("data").eq("user_id", n.user_id).eq("id", "prefs").maybeSingle();
      const { data: subs } = await sb.from("push_subscriptions").select("*").eq("user_id", n.user_id);
      const who = n.data?.actorName || "Someone", what = `“${n.data?.title || "a task"}”${n.data?.list ? ` · ${n.data.list}` : ""}`;
      const tag = `lifetodo-shared-${n.id}`;
      const lname = n.data?.list || "a list";
      const msg = n.kind === "assigned" ? { title: `${who} assigned you a task`, body: what, url: "./#notifications", tag }
        : n.kind === "list_done" ? { title: `${who} completed ${lname} 🎉`, body: "Everything on the list is checked off.", url: "./#notifications", tag }   // v1.41
        : n.kind === "rejoin" ? { title: `${who} asked to rejoin ${lname}`, body: "Open Notifications to share it with them again.", url: "./#notifications", tag }   // v1.41
        : { title: `${who} shared a task`, body: what, url: "./#notifications", tag };
      let sent = 0;
      for (const s of subs || []) {
        if (inDnd(pr?.data, s.tz)) continue;
        try { await webpush.sendNotification(s.subscription, JSON.stringify(msg), { TTL: 3600 }); sent++; }
        catch (e) {
          // deno-lint-ignore no-explicit-any
          const code = (e as any)?.statusCode;
          if (code === 404 || code === 410) await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        }
      }
      return json({ sent });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});
