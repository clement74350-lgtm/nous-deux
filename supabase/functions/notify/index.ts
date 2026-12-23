// Chez nous : fonction « notify » (Supabase Edge Function).
// - notifications push quand l'autre ajoute quelque chose (appelée par la base),
// - rappels du matin : événements du lendemain, tâches du jour, dates clés,
// - rappel avant chaque événement (1 h avant par défaut, réglable par événement),
// - flux d'agenda (.ics) pour l'abonnement dans Calendrier sur iPhone.
// À déployer avec « Verify JWT » désactivé : la sécurité est faite ici.
import webpush from "npm:web-push@3.6.7";
import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "content-type": "application/json" } });

type Role = string;
type Doc = Record<string, any>;
const ROLES = ["a", "b", "c", "d", "e", "f"];
const isRole = (r: unknown): r is Role => typeof r === "string" && ROLES.includes(r);

async function cfg(key: string) {
  const r = await sql`select value from app_config where key = ${key}`;
  return r[0]?.value;
}
async function vapid(): Promise<{ publicKey: string; privateKey: string }> {
  let v = await cfg("vapid");
  if (!v) {
    const k = webpush.generateVAPIDKeys();
    await sql`insert into app_config(key, value) values ('vapid', ${sql.json(k)}) on conflict do nothing`;
    v = await cfg("vapid");
  }
  return v;
}

const KINDS: Record<string, { e: string; u: string; yr: (a: string) => string; body: string }> = {
  couple: { e: "❤️", u: "jours ensemble", yr: (a) => `vos ${a} ensemble`, body: "Joyeux anniversaire de couple !" },
  famille: { e: "👫", u: "jours de fratrie", yr: (a) => `${a} de fratrie`, body: "Joyeux anniversaire au/à la petit·e dernier·e !" },
  coloc: { e: "🏠", u: "jours de coloc", yr: (a) => `${a} de coloc`, body: "Joyeux anniversaire de coloc !" },
  amis: { e: "🤝", u: "jours d'amitié", yr: (a) => `${a} d'amitié`, body: "Joyeux anniversaire d'amitié !" },
};

async function spaceInfo(space: string) {
  const r = await sql`select data from docs where space_id = ${space} and col = 'space' and id = 'main'`;
  const d = r[0]?.data || {};
  const roles = ROLES.filter((k) => k === "a" || k === "b" || (d[k] && d[k].name));
  const names: Record<string, string> = {};
  roles.forEach((k, i) => (names[k] = String(d[k]?.name || "Personne " + (i + 1))));
  return { roles, names, cur: String(d.cur || "EUR"), since: String(d.since || ""), kind: String(d.kind || "couple"), name: String(d.name || "Chez nous") };
}

async function push(space: string, roles: Role[], msg: { title: string; body?: string; url?: string; tag?: string }) {
  if (!roles.length) return 0;
  const subs = await sql`select endpoint, sub from push_subs where space_id = ${space} and role = any(${roles})`;
  if (!subs.length) return 0;
  const v = await vapid();
  webpush.setVapidDetails("mailto:nous-deux@users.noreply.github.com", v.publicKey, v.privateKey);
  let n = 0;
  await Promise.all(subs.map(async (s: Doc) => {
    try {
      await webpush.sendNotification(s.sub, JSON.stringify(msg), { TTL: 86400 });
      n++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410 || e?.statusCode === 403) await sql`delete from push_subs where endpoint = ${s.endpoint}`;
      else console.error("push", e?.statusCode, e?.body ?? e?.message ?? e);
    }
  }));
  return n;
}

// ---------- dates (heure de Paris) ----------
const parisDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);
const pd = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const dk = (d: Date) => d.toISOString().slice(0, 10);
const addD = (s: string, n: number) => { const d = pd(s); d.setUTCDate(d.getUTCDate() + n); return dk(d); };
const dayDiff = (a: string, b: string) => Math.round((pd(b).getTime() - pd(a).getTime()) / 864e5);
const okDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const dlong = (s: string) => { const d = pd(s); return `${JOURS[d.getUTCDay()]} ${d.getUTCDate()} ${MOIS[d.getUTCMonth()]}`; };
const ft = (t: string) => /^\d\d:\d\d$/.test(t || "") ? `${+t.slice(0, 2)}h${t.slice(3) === "00" ? "" : t.slice(3)}` : "";
function startsOn(e: Doc, d: string) {
  if (!okDate(e.date)) return false;
  if (e.date === d) return true;
  if (!e.repeat || e.repeat === "never" || d < e.date) return false;
  const a = pd(e.date), b = pd(d);
  if (e.repeat === "week") return a.getUTCDay() === b.getUTCDay();
  if (e.repeat === "month") return a.getUTCDate() === b.getUTCDate();
  if (e.repeat === "year") return a.getUTCDate() === b.getUTCDate() && a.getUTCMonth() === b.getUTCMonth();
  return false;
}
const money = (c: number, cur: string) => { try { return new Intl.NumberFormat("fr-FR", { style: "currency", currency: cur }).format((+c || 0) / 100); } catch { return ((+c || 0) / 100).toFixed(2) + " " + cur; } };
const cut = (s: unknown, n = 120) => { const t = String(s ?? ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

// ---------- une modification de l'un → notification pour l'autre ----------
async function onChange(p: Doc) {
  const space = p.space_id, col = p.col, d: Doc = p.record || {}, o: Doc | null = p.old || null, ins = p.type === "INSERT";
  if (!space || !d) return 0;
  const N = await spaceInfo(space);
  const nm = (r: Role) => N.names[r] || "";
  let by: unknown = null, to: Role[] | null = null, msg: { title: string; body?: string; url?: string; tag?: string } | null = null;
  switch (col) {
    case "events":
      if (ins) { by = d.by; msg = { title: `${d.emoji || "📅"} ${isRole(d.by) ? nm(d.by) : ""} a ajouté un événement`, body: `${cut(d.title)} · ${okDate(d.date) ? dlong(d.date) : ""}`, url: "#agenda" }; }
      else if (d.ut && d.ut !== o?.ut) { by = d.ub; msg = { title: `✏️ ${isRole(d.ub) ? nm(d.ub) : ""} a modifié un événement`, body: cut(d.title), url: "#agenda" }; }
      else if ((d.photos || []).length > (o?.photos || []).length) { by = d.pby; msg = { title: `📸 ${isRole(d.pby) ? nm(d.pby) : ""} a ajouté des souvenirs`, body: cut(d.title), url: "#souvenirs" }; }
      break;
    case "notes":
      if (d.text && d.text !== o?.text) { by = d.from; msg = { title: `💌 Petit mot de ${isRole(d.from) ? nm(d.from) : ""}`, body: cut(d.text, 200), url: "#accueil", tag: "mot" }; }
      else if (d.heart && !o?.heart && isRole(d.from)) { by = isRole(d.hby) ? d.hby : N.roles.find((r) => r !== d.from); to = [d.from]; msg = { title: `❤️ ${isRole(by) ? nm(by) : ""} a aimé ton petit mot`, body: cut(d.text), url: "#accueil" }; }
      break;
    case "lists":
      if (ins) { by = d.by; msg = { title: `📝 ${isRole(d.by) ? nm(d.by) : ""} a créé une liste`, body: `${d.emoji || ""} ${cut(d.title)}`, url: "#listes" }; }
      break;
    case "expenses":
      if (ins && d.kind === "settle") { by = d.by; msg = { title: `🤝 ${isRole(d.by) ? nm(d.by) : ""} a marqué un remboursement`, body: money(d.amount, N.cur), url: "#depenses" }; }
      else if (ins) { by = d.by; msg = { title: `💶 ${isRole(d.by) ? nm(d.by) : ""} a ajouté une dépense`, body: `${cut(d.title)} · ${money(d.amount, N.cur)}`, url: "#depenses" }; }
      break;
    case "ideas":
      if (ins) { by = d.by; msg = { title: `💡 Nouvelle idée de ${isRole(d.by) ? nm(d.by) : ""}`, body: `${d.emoji || ""} ${cut(d.title)}`, url: "#idees" }; }
      break;
    case "dates":
      if (ins) { by = d.by; msg = { title: `📌 ${isRole(d.by) ? nm(d.by) : ""} a ajouté une date clé`, body: `${d.emoji || ""} ${cut(d.title)}`, url: "#accueil" }; }
      break;
    case "matches":
      if (ins && isRole(d.by)) {
        by = d.by;
        const c = (d.card || {}) as Doc, what = `${c.emoji || "💘"} ${cut(c.title, 80)}`;
        const body = d.cat === "diner" ? `Ce soir : ${what}${d.added ? ` · ${d.added} ingrédient${d.added > 1 ? "s" : ""} ajouté${d.added > 1 ? "s" : ""} à la liste de courses` : ""}`
          : d.cat === "film" ? `Ce soir, on regarde : ${what}` : `Votre prochaine sortie : ${what}`;
        msg = { title: "💘 C'est un match !", body, url: d.cat === "diner" && d.list ? "#listes" : "#match", tag: "match-" + (d.cat || "") };
      }
      break;
    case "chores":
      if (d.lastT && d.lastT !== o?.lastT && isRole(d.lastBy)) { by = d.lastBy; msg = { title: `✅ ${nm(d.lastBy)} s'en est occupé·e`, body: `${d.emoji || "🧹"} ${cut(d.title)}`, url: "#maison", tag: "chore-" + d.id }; }
      break;
  }
  if (!msg || !isRole(by)) return 0;
  return push(space, (to || N.roles).filter((r) => r !== by), msg);
}

// ---------- rappels du matin ----------
function choreDue(c: Doc, td: string) {
  const every = Math.max(1, Math.min(365, +c.every || 7));
  return okDate(c.last) ? addD(c.last, every) : (okDate(c.start) ? c.start : td);
}
function choreTurn(c: Doc, roles: Role[]): Role[] {
  if (isRole(c.mode)) return [c.mode];
  if (c.mode === "both") return roles;
  const i = isRole(c.lastBy) ? roles.indexOf(c.lastBy) : -1;
  return [roles[(i + 1) % roles.length]];
}
async function daily() {
  const td = parisDay(), tm = addD(td, 1);
  const rows = await sql`select space_id, col, id, data from docs where col in ('events','chores','dates','space')`;
  const by: Record<string, Doc[]> = {};
  for (const r of rows) (by[r.space_id] ||= []).push(r);
  let sent = 0;
  for (const [space, docs] of Object.entries(by)) {
    const N = await spaceInfo(space);
    const ev = docs.filter((r) => r.col === "events").map((r) => r.data).filter((e) => startsOn(e, tm));
    for (const e of ev) {
      const when = e.allDay || !e.start ? "toute la journée" : `à ${ft(e.start)}`;
      sent += await push(space, N.roles, { title: `${e.emoji || "📅"} Demain : ${cut(e.title, 60)}`, body: `${dlong(tm)}, ${when}${e.place ? " · " + cut(e.place, 40) : ""}`, url: "#agenda", tag: "ev-" + e.id });
    }
    for (const c of docs.filter((r) => r.col === "chores").map((r) => r.data)) {
      if (choreDue(c, td) !== td) continue;
      const roles = choreTurn(c, N.roles);
      sent += await push(space, roles, { title: `${c.emoji || "🧹"} C'est le jour : ${cut(c.title, 60)}`, body: roles.length > 1 ? (roles.length === 2 ? "À vous deux !" : "À vous tous !") : `C'est le tour de ${N.names[roles[0]] || ""}.`, url: "#maison", tag: "chore-" + c.id });
    }
    const keys = docs.filter((r) => r.col === "dates").map((r) => r.data).filter((k) => okDate(k.date));
    for (const k of keys) {
      const y = +tm.slice(0, 4) - +k.date.slice(0, 4);
      if (y > 0 && k.date.slice(5) === tm.slice(5)) sent += await push(space, N.roles, { title: `${k.emoji || "📌"} Demain : ${y} an${y > 1 ? "s" : ""}`, body: cut(k.title), url: "#accueil" });
    }
    if (okDate(N.since)) {
      const n = dayDiff(N.since, tm), y = +tm.slice(0, 4) - +N.since.slice(0, 4);
      const K = KINDS[N.kind] || KINDS.couple, ans = `${y} an${y > 1 ? "s" : ""}`;
      if (n > 0 && n % 500 === 0) sent += await push(space, N.roles, { title: `${K.e} Demain : ${n.toLocaleString("fr-FR")} ${K.u}`, body: "Une bonne occasion de fêter ça !", url: "#accueil" });
      if (y > 0 && N.since.slice(5) === tm.slice(5)) sent += await push(space, N.roles, { title: `${K.e} Demain : ${K.yr(ans)}`, body: K.body, url: "#accueil" });
    }
  }
  return sent;
}

// ---------- rappel avant l'événement (appelé toutes les 5 minutes) ----------
const PARIS = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Paris", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
function parisOffset(ms: number) { // minutes d'avance de Paris sur UTC à cet instant
  const p: Record<string, number> = {};
  for (const x of PARIS.formatToParts(new Date(Math.floor(ms / 60000) * 60000))) if (x.type !== "literal") p[x.type] = +x.value;
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - Math.floor(ms / 60000) * 60000) / 60000);
}
function parisToUtc(date: string, time: string) {
  const [y, m, d] = date.split("-").map(Number), [h, mi] = time.split(":").map(Number);
  const g = Date.UTC(y, m - 1, d, h, mi);
  return g - parisOffset(g - parisOffset(g) * 60000) * 60000;
}
const inTxt = (min: number) => { const m = Math.max(5, Math.round(min / 5) * 5), h = Math.floor(m / 60), r = m % 60; return "Dans " + (h ? `${h} h${r ? " " + String(r).padStart(2, "0") : ""}` : `${r} min`); };
async function soon() {
  const now = Date.now(), td = parisDay(), days = [td, addD(td, 1)];
  const rows = await sql`select space_id, id, data from docs where col = 'events'`;
  const infos: Record<string, Awaited<ReturnType<typeof spaceInfo>>> = {};
  let sent = 0;
  for (const r of rows) {
    const e: Doc = r.data || {};
    if (e.allDay || !/^\d\d:\d\d$/.test(e.start || "")) continue;
    const rem = e.remind === undefined || e.remind === null ? 60 : +e.remind;
    if (!(rem > 0) || rem > 1440) continue;
    for (const d of days) {
      if (!startsOn(e, d)) continue;
      const st = parisToUtc(d, e.start), due = st - rem * 60000;
      if (st <= now || due > now + 150000 || due < now - 15 * 60000) continue;
      const key = `soon:${r.space_id}:${r.id}:${d}:${e.start}:${rem}`;
      const ins = await sql`insert into push_sent(key) values (${key}) on conflict do nothing returning key`;
      if (!ins.length) continue;
      const N = (infos[r.space_id] ||= await spaceInfo(r.space_id));
      const to = isRole(e.who) && N.roles.includes(e.who) ? [e.who] : N.roles;
      sent += await push(r.space_id, to, { title: `${e.emoji || "📅"} ${cut(e.title, 60)}`, body: `${inTxt((st - now) / 60000)} · ${ft(e.start)}${e.place ? " · " + cut(e.place, 40) : ""}`, url: "#agenda", tag: "soon-" + r.id });
    }
  }
  await sql`delete from push_sent where at < now() - interval '3 days'`;
  return sent;
}

// ---------- agenda .ics ----------
const icsEsc = (s: unknown) => String(s ?? "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (m) => "\\" + m);
const icsDate = (s: string) => s.replace(/-/g, "");
function fold(line: string) {
  const out: string[] = []; let cur = "", len = 0;
  for (const ch of line) { const b = new TextEncoder().encode(ch).length; if (len + b > 73) { out.push(cur); cur = " "; len = 1; } cur += ch; len += b; }
  out.push(cur); return out.join("\r\n");
}
async function calendar(token: string, only: string | null) {
  const s = await sql`select id from spaces where cal_token = ${token}`;
  if (!s.length) return new Response("Agenda introuvable", { status: 404, headers: CORS });
  const space = s[0].id, N = await spaceInfo(space);
  const rows = only
    ? await sql`select col, id, data from docs where space_id = ${space} and col = 'events' and id = ${only}`
    : await sql`select col, id, data from docs where space_id = ${space} and col in ('events','dates')`;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Chez nous//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${icsEsc(N.name)}`, "X-WR-TIMEZONE:Europe/Paris", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  const RR: Record<string, string> = { week: "WEEKLY", month: "MONTHLY", year: "YEARLY" };
  for (const r of rows) {
    const e = r.data; if (!okDate(e.date)) continue;
    L.push("BEGIN:VEVENT", `UID:${r.col}-${r.id}@nous-deux`, `DTSTAMP:${stamp}`);
    if (r.col === "dates") {
      L.push(`DTSTART;VALUE=DATE:${icsDate(e.date)}`, `DTEND;VALUE=DATE:${icsDate(addD(e.date, 1))}`, "RRULE:FREQ=YEARLY", `SUMMARY:${icsEsc((e.emoji || "📌") + " " + e.title)}`);
    } else {
      const end = okDate(e.endDate) && e.endDate > e.date ? e.endDate : e.date;
      if (e.allDay || !e.start) L.push(`DTSTART;VALUE=DATE:${icsDate(e.date)}`, `DTEND;VALUE=DATE:${icsDate(addD(end, 1))}`);
      else {
        const et = e.end && (end > e.date || e.end > e.start) ? e.end : e.start;
        L.push(`DTSTART;TZID=Europe/Paris:${icsDate(e.date)}T${e.start.replace(":", "")}00`, `DTEND;TZID=Europe/Paris:${icsDate(end)}T${et.replace(":", "")}00`);
      }
      if (RR[e.repeat]) L.push(`RRULE:FREQ=${RR[e.repeat]}`);
      L.push(`SUMMARY:${icsEsc(((e.emoji || "") + " " + (e.title || "")).trim())}`);
      if (e.place) L.push(`LOCATION:${icsEsc(e.place)}`);
      const who = isRole(e.who) && N.names[e.who] ? N.names[e.who] : N.roles.length > 2 ? "Tout le monde" : "Nous deux";
      L.push(`DESCRIPTION:${icsEsc((e.note ? e.note + "\n\n" : "") + "Pour : " + who)}`);
    }
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  const h: Record<string, string> = { ...CORS, "content-type": "text/calendar; charset=utf-8", "cache-control": "max-age=900" };
  if (only) h["content-disposition"] = 'inline; filename="evenement.ics"';
  return new Response(L.map(fold).join("\r\n") + "\r\n", { headers: h });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  try {
    if (req.method === "GET") {
      if (url.searchParams.has("vapid")) return json({ publicKey: (await vapid()).publicKey });
      const cal = url.searchParams.get("cal");
      if (cal && /^[a-f0-9]{16,64}$/.test(cal)) return await calendar(cal, url.searchParams.get("ev"));
      return json({ ok: true });
    }
    // Appels internes (base de données) : protégés par le secret partagé stocké dans app_config.
    const hook = await cfg("hook");
    if (!hook || req.headers.get("x-hook") !== hook) return json({ error: "interdit" }, 401);
    const p = await req.json();
    if (p.type === "daily") return json({ sent: await daily() });
    if (p.type === "soon") return json({ sent: await soon() });
    if (p.type === "test") return json({ sent: await push(p.space_id, isRole(p.role) ? [p.role] : [], { title: "🔔 Notifications activées", body: "Tout fonctionne !", url: "#accueil" }) });
    return json({ sent: await onChange(p) });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
