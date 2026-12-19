#!/usr/bin/env node
// PKL Recap — isi jurnal PKL (pkl.smktelkom-pwt.sch.id) dari agent AI mana pun.
// Tanpa dependensi. Butuh Node.js >= 20. Tool tidak resmi.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const VERSION = "0.2.3";
const BASE = (process.env.PKL_BASE_URL || "https://pkl.smktelkom-pwt.sch.id").replace(/\/$/, "");
const EMAIL_DOMAIN = "student.smktelkom-pwt.sch.id";
const SERVICE = "pkl-recap";
const SKILL_SOURCE = process.env.PKL_SKILL_SOURCE || "xue-yuki/pkl-recap";
const INSTALL_CMD = "npx pkl-recap";
const SELF = fileURLToPath(import.meta.url);
const IS_WIN = process.platform === "win32";
const IS_MAC = process.platform === "darwin";
const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

class PklError extends Error {}

// ───────────────────────── util ─────────────────────────
const out = (...a) => console.log(...a);
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) throw new PklError(`Format tanggal harus YYYY-MM-DD, bukan "${s}"`);
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getMonth() !== m - 1) throw new PklError(`Tanggal tidak valid: ${s}`);
  return dt;
};
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const hariTanggal = (s) => { const d = parseYmd(s); return `${HARI[d.getDay()]}, ${s}`; };
const resolveTanggal = (s) => {
  if (!s || s === "hari-ini" || s === "today") return ymd();
  if (s === "kemarin" || s === "yesterday") return addDays(ymd(), -1);
  parseYmd(s);
  return s;
};

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2);
      if (v !== undefined) args[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) args[k] = argv[++i];
      else args[k] = true;
    } else if (a === "-a" && argv[i + 1]) args.agent = argv[++i];
    else args._.push(a);
  }
  return args;
}

const unescapeHtml = (s) => s
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function htmlToText(h) {
  return unescapeHtml(String(h || "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n\n").replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")).replace(/\n{3,}/g, "\n\n").trim();
}

export function toHtml(text) {
  text = String(text || "").trim();
  if (!text || text.startsWith("<")) return text;
  return text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
}

export function joinHtml(oldH, newText) {
  const o = String(oldH || "").trim();
  const n = toHtml(newText);
  if (!o) return n;
  const oh = o.startsWith("<") ? o : toHtml(o);
  return oh.includes(n) ? oh : oh + n;
}

export function joinText(a, b) {
  a = String(a || "").trim(); b = String(b || "").trim();
  if (!a) return b;
  if (!b || a.includes(b)) return a;
  return `${a}\n\n${b}`;
}

// Sensor data rahasia sebelum teks dibaca agent / dikirim.
const SECRET_PATTERNS = [
  [/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}/g, "[TOKEN]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, "[TOKEN]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, "[TOKEN]"],
  [/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}/g, "[TOKEN]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, "[TOKEN]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[TOKEN]"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, "[TOKEN]"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[PRIVATE KEY]"],
  [/(\w+:\/\/)[^\s:@/]+:[^\s@/]+@/g, "$1[KREDENSIAL]@"],
  [/\b([\w.-]+):[^\s:@/]{3,}@(?=[\w-]+\.[\w.-]+)/g, "$1:[DISENSOR]@"],
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, "[IP]"],
  [/\b(?=[\w.-]*\d)(?=[\w.-]*[a-f])[\w.-]*[0-9a-f]{12,}[\w-]*/gi, "[TOKEN]"],
  [/(?<!\[)\b(pw|pwd|pass|passwd|password|sandi|kata\s?sandi|passcode|pin|token|api[_ -]?key|secret)\b(\s*(?:nya|:|=|adalah|is)?\s*)("[^"]+"|'[^']+'|\S+)/gi, "$1: [DISENSOR]"],
];
export function redact(s) {
  let t = String(s || "");
  for (const [re, rep] of SECRET_PATTERNS) t = t.replace(re, rep);
  return t;
}
export function findSecrets(s) {
  const hits = [];
  for (const [re] of SECRET_PATTERNS) {
    const m = String(s || "").match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"));
    if (m) hits.push(...m.map((x) => x.slice(0, 40)));
  }
  return hits;
}

// ───────────────────────── config & secret ─────────────────────────
function configDir() {
  if (process.env.PKL_RECAP_HOME) return process.env.PKL_RECAP_HOME;
  if (IS_WIN) return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "pkl-recap");
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "pkl-recap");
}
const cfgPath = (f) => path.join(configDir(), f);

function readJson(f, def = null) {
  try { return JSON.parse(fs.readFileSync(cfgPath(f), "utf8")); } catch { return def; }
}
function writeJson(f, data) {
  fs.mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  const p = cfgPath(f);
  fs.writeFileSync(p, JSON.stringify(data, null, 2), { mode: 0o600 });
  try { fs.chmodSync(p, 0o600); } catch {}
}
function rmCfg(f) { try { fs.rmSync(cfgPath(f), { force: true }); } catch {} }

const loadConfig = () => readJson("config.json", {});
const saveConfig = (c) => writeJson("config.json", c);

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: "utf8", timeout: 20000, windowsHide: true, ...opts });
}
const hasCmd = (cmd) => {
  const r = IS_WIN ? run("where", [cmd]) : run("sh", ["-c", `command -v ${cmd}`]);
  return r.status === 0;
};

const PS = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command"];
const secretBackends = {
  "secret-tool": {
    label: /kde|plasma/i.test(process.env.XDG_CURRENT_DESKTOP || "") ? "KWallet" : "GNOME Keyring",
    available: () => !IS_WIN && !IS_MAC && hasCmd("secret-tool"),
    set(acct, pw) {
      const r = run("secret-tool", ["store", "--label=PKL Recap", "service", SERVICE, "account", acct], { input: pw });
      if (r.status !== 0) throw new Error(r.stderr || "secret-tool store gagal");
    },
    get(acct) {
      const r = run("secret-tool", ["lookup", "service", SERVICE, "account", acct]);
      return r.status === 0 && r.stdout ? r.stdout.replace(/\n$/, "") : null;
    },
    del(acct) { run("secret-tool", ["clear", "service", SERVICE, "account", acct]); },
  },
  keychain: {
    label: "macOS Keychain",
    available: () => IS_MAC && hasCmd("security"),
    set(acct, pw) {
      // Lewat stdin (`security -i`) dalam bentuk hex, supaya password tidak muncul di daftar proses.
      const hex = Buffer.from(pw, "utf8").toString("hex");
      const r = run("security", ["-i"], { input: `add-generic-password -U -a "${acct}" -s "${SERVICE}" -X ${hex}\n` });
      if (r.status !== 0 || /error/i.test(r.stderr || "")) throw new Error(r.stderr || "security gagal");
    },
    get(acct) {
      const r = run("security", ["find-generic-password", "-a", acct, "-s", SERVICE, "-w"]);
      return r.status === 0 ? r.stdout.replace(/\n$/, "") : null;
    },
    del(acct) { run("security", ["delete-generic-password", "-a", acct, "-s", SERVICE]); },
  },
  dpapi: {
    label: "penyimpanan terenkripsi Windows",
    available: () => IS_WIN,
    set(acct, pw) {
      const script = "$b=[Console]::In.ReadToEnd().Trim();$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b));" +
        "ConvertTo-SecureString -String $p -AsPlainText -Force | ConvertFrom-SecureString";
      const r = run("powershell.exe", [...PS, script], { input: Buffer.from(pw, "utf8").toString("base64") });
      const blob = (r.stdout || "").trim();
      if (r.status !== 0 || !blob) throw new Error(r.stderr || "DPAPI gagal");
      writeJson("secret.dpapi.json", { account: acct, blob });
    },
    get(acct) {
      const s = readJson("secret.dpapi.json");
      if (!s || s.account !== acct) return null;
      const script = "$b=[Console]::In.ReadToEnd().Trim();$s=ConvertTo-SecureString -String $b;" +
        "$p=[Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s));" +
        "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p))";
      const r = run("powershell.exe", [...PS, script], { input: s.blob });
      const b64 = (r.stdout || "").trim();
      return r.status === 0 && b64 ? Buffer.from(b64, "base64").toString("utf8") : null;
    },
    del() { rmCfg("secret.dpapi.json"); },
  },
  file: {
    label: "file lokal (hanya bisa dibaca akunmu)",
    available: () => true,
    set(acct, pw) { writeJson("secret.json", { account: acct, password: pw }); },
    get(acct) { const s = readJson("secret.json"); return s && s.account === acct ? s.password : null; },
    del() { rmCfg("secret.json"); },
  },
};

function pickBackend() {
  const forced = process.env.PKL_SECRET_BACKEND;
  if (forced) {
    if (!secretBackends[forced]) throw new PklError(`PKL_SECRET_BACKEND tidak dikenal: ${forced}`);
    return forced;
  }
  for (const k of ["keychain", "dpapi", "secret-tool"]) if (secretBackends[k].available()) return k;
  return "file";
}

function storeSecret(acct, pw) {
  const order = [pickBackend(), "file"];
  for (const k of [...new Set(order)]) {
    try {
      secretBackends[k].set(acct, pw);
      if (secretBackends[k].get(acct) !== pw) throw new Error("verifikasi baca-ulang gagal");
      return k;
    } catch (e) {
      if (k !== "file") {
        const why = /not provided by any \.service|org\.freedesktop\.secrets|Cannot autolaunch|DBus/i.test(String(e.message)) ? "keyring tidak aktif di sistem ini" : String(e.message).trim().slice(0, 100);
        out(`ℹ️  ${secretBackends[k].label} tidak bisa dipakai (${why}), jadi password disimpan di file lokal.`);
      }
      else throw e;
    }
  }
}

function getPassword(cfg) {
  if (process.env.PKL_PASSWORD) return process.env.PKL_PASSWORD;
  if (!cfg.email) return null;
  const b = secretBackends[cfg.secret_backend || "file"];
  try { return b ? b.get(cfg.email) : null; } catch { return null; }
}

// ───────────────────────── prompt ─────────────────────────
function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => {
    let done = false;
    rl.question(q, (a) => { done = true; rl.close(); res(a.trim()); });
    rl.on("close", () => { if (!done) { done = true; out(""); res(""); } });
  });
}

function askHidden(q) {
  const stdin = process.stdin;
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    if (process.env.MSYSTEM) throw new PklError("Terminal ini (Git Bash/MSYS) tidak bisa menyembunyikan ketikan password.\n   Jalankan dari PowerShell / CMD / Windows Terminal, atau: winpty npx pkl-recap");
    throw new PklError("Butuh terminal interaktif untuk mengetik password. Jalankan perintah ini langsung di terminal-mu.");
  }
  process.stdout.write(q);
  return new Promise((resolve) => {
    let buf = "";
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    const onData = (chunk) => {
      // Buang kode escape terminal (panah, bracketed paste \e[200~ … \e[201~, dll.)
      chunk = chunk.replace(/\x1b\[[0-9;?]*[~A-Za-z]|\x1bO[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b./g, "");
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false); stdin.pause(); stdin.removeListener("data", onData);
          process.stdout.write("\n"); return resolve(buf);
        }
        if (ch === "\u0003") { stdin.setRawMode(false); process.stdout.write("\n"); process.exit(130); }
        if (ch === "\u007f" || ch === "\b") { if (buf.length) { buf = buf.slice(0, -1); process.stdout.write("\b \b"); } continue; }
        if (ch < " ") continue;
        buf += ch; process.stdout.write("•");
      }
    };
    stdin.on("data", onData);
  });
}

// ───────────────────────── HTTP (Laravel + Inertia) ─────────────────────────
class Pkl {
  constructor(cfg) {
    this.cfg = cfg;
    const s = readJson("session.json", {});
    this.jar = new Map(Object.entries(s.cookies || {}));
    this.version = s.version || null;
  }
  saveSession() {
    // Cache sesi hanya pelengkap: di sandbox agent (mis. Codex) folder config bisa read-only — abaikan.
    try { writeJson("session.json", { cookies: Object.fromEntries(this.jar), version: this.version }); } catch {}
  }
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  takeCookies(res) {
    const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair, ...attrs] = c.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i).trim(), val = pair.slice(i + 1).trim();
      const a = attrs.join(";").toLowerCase();
      const maxAge = /max-age=(-?\d+)/.exec(a);
      const exp = /expires=([^;]+)/.exec(a);
      const dead = (maxAge && +maxAge[1] <= 0) || (exp && Date.parse(exp[1]) < Date.now()) || val === "deleted";
      if (dead) this.jar.delete(name); else this.jar.set(name, val);
    }
  }
  async raw(method, p, { headers = {}, body, params } = {}) {
    let url = new URL(p, BASE);
    if (params) for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, v);
    for (let hop = 0; hop < 10; hop++) {
      const h = { "User-Agent": `pkl-recap/${VERSION} (+https://github.com/${SKILL_SOURCE})`, ...headers };
      if (this.jar.size) h.Cookie = this.cookieHeader();
      const xsrf = this.jar.get("XSRF-TOKEN");
      if (xsrf) h["X-XSRF-TOKEN"] = decodeURIComponent(xsrf);
      let res;
      const doFetch = () => fetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
      try {
        try { res = await doFetch(); }
        catch (e) {
          // Situs PKL kadang lambat/putus: coba ulang sekali untuk error jaringan sementara.
          const c = e.cause?.code || e.code || "";
          if (!["UND_ERR_CONNECT_TIMEOUT", "ETIMEDOUT", "ECONNRESET", "UND_ERR_SOCKET", "EAI_AGAIN"].includes(c) || process.env.CODEX_SANDBOX_NETWORK_DISABLED) throw e;
          await new Promise((r) => setTimeout(r, 1500));
          res = await doFetch();
        }
      } catch (e) {
        const code = e.cause?.code || e.code || "";
        const sandboxed = process.env.CODEX_SANDBOX_NETWORK_DISABLED === "1" || process.env.CODEX_SANDBOX;
        if (sandboxed || ["EPERM", "EACCES"].includes(code) || (code === "EAI_AGAIN" && !process.env.PKL_NO_SANDBOX_HINT)) {
          throw new PklError(`Tidak bisa terhubung ke ${url.host} (${code}). Kemungkinan besar akses internet diblokir SANDBOX agent, ` +
            "bukan jaringanmu. Agent: jalankan ulang perintah ini dengan izin jaringan / di luar sandbox (minta persetujuan user). " +
            "Codex: tambahkan `[sandbox_workspace_write]` + `network_access = true` di ~/.codex/config.toml.");
        }
        if (["ENOTFOUND", "ECONNREFUSED", "ETIMEDOUT", "ECONNRESET", "UND_ERR_CONNECT_TIMEOUT"].includes(code)) {
          throw new PklError(`Tidak bisa terhubung ke ${url.host} (${code}). Cek koneksi internet, atau situs PKL sedang down.`);
        }
        throw new PklError(`Tidak bisa terhubung ke ${url.host}: ${code || e.message}`);
      }
      this.takeCookies(res);
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get("location")) {
        url = new URL(res.headers.get("location"), url);
        if (res.status !== 307 && res.status !== 308) { method = "GET"; body = undefined; delete headers["Content-Type"]; }
        continue;
      }
      return { res, url };
    }
    throw new PklError("Terlalu banyak redirect");
  }
  static pageFromHtml(text) {
    const m = /data-page="([^"]*)"/.exec(text) || /<script[^>]*data-page[^>]*>([\s\S]*?)<\/script>/.exec(text);
    if (!m) return null;
    return JSON.parse(m[0].startsWith("data-page") ? unescapeHtml(m[1]) : m[1]);
  }
  async refreshVersion(p = "/login") {
    const { res } = await this.raw("GET", p);
    const text = await res.text();
    const page = Pkl.pageFromHtml(text);
    if (!page) {
      const cf = res.headers.get("cf-mitigated");
      if (res.status === 403 && cf) throw new PklError(`Diblokir Cloudflare (${cf}). Situs PKL menolak koneksi dari jaringan ini — coba dari jaringan lain (WiFi rumah/HP).`);
      throw new PklError(`Halaman ${p} tidak bisa dibaca (HTTP ${res.status}). Situs PKL mungkin sedang bermasalah atau strukturnya berubah.`);
    }
    this.version = page.version || null;
  }
  async inertia(method, p, { body, params } = {}) {
    if (!this.version) await this.refreshVersion();
    for (let attempt = 0; attempt < 2; attempt++) {
      const headers = { "X-Inertia": "true", "X-Requested-With": "XMLHttpRequest", Accept: "text/html, application/xhtml+xml" };
      if (this.version) headers["X-Inertia-Version"] = this.version;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const { res } = await this.raw(method, p, { headers, body, params });
      if (res.status === 409) { await this.refreshVersion(); continue; }
      if (res.status === 419) throw new PklError("Sesi kedaluwarsa (419). Coba lagi.");
      if (res.status === 403 && res.headers.get("cf-mitigated")) throw new PklError("Diblokir Cloudflare. Coba dari jaringan lain (WiFi rumah/HP).");
      if (res.status >= 400) throw new PklError(`${method} ${p} gagal: HTTP ${res.status}`);
      if (res.headers.get("x-inertia") === "true") return res.json();
      const page = Pkl.pageFromHtml(await res.text());
      if (!page) throw new PklError(`Respons tak terduga dari ${p}`);
      return page;
    }
    throw new PklError("Versi aplikasi situs PKL berubah terus — coba lagi sebentar lagi.");
  }
  static isLogin(page) { return /login$/i.test(page?.component || "") || String(page?.url || "").startsWith("/login"); }

  async login(email, password) {
    this.jar.clear();
    await this.refreshVersion("/login");
    const page = await this.inertia("POST", "/login", { body: { email, password, remember: true } });
    if (Pkl.isLogin(page)) {
      const errs = Object.values(page.props?.errors || {}).join("; ");
      throw new PklError(`Login gagal: ${errs || "NIS atau password salah"}`);
    }
    this.saveSession();
    return page;
  }
  async ensureLogin(page, retry) {
    if (!Pkl.isLogin(page)) return page;
    const pw = getPassword(this.cfg);
    if (!this.cfg.email || !pw) throw new PklError("Belum login. Jalankan `npx pkl-recap` di terminal-mu untuk setup NIS & password.");
    await this.login(this.cfg.email, pw);
    const again = await retry();
    if (Pkl.isLogin(again)) throw new PklError("Masih diarahkan ke halaman login setelah login ulang.");
    return again;
  }
  async get(p, params) {
    const page = await this.ensureLogin(await this.inertia("GET", p, { params }), () => this.inertia("GET", p, { params }));
    this.saveSession();
    return page;
  }
  async send(method, p, body) {
    const page = await this.ensureLogin(await this.inertia(method, p, { body }), () => this.inertia(method, p, { body }));
    const errs = page.props?.errors || {};
    if (Object.keys(errs).length) throw new PklError("Ditolak situs: " + Object.entries(errs).map(([k, v]) => `${k}: ${v}`).join("; "));
    if (page.props?.flash?.error) throw new PklError(`Situs: ${page.props.flash.error}`);
    this.saveSession();
    return page;
  }

  // ── data ──
  async paged(p, key, params) {
    const rows = [];
    for (let page = 1; page <= 20; page++) {
      const pg = await this.get(p, { ...params, per_page: 100, page });
      const box = pg.props?.[key];
      if (!box) throw new PklError(`Data "${key}" tidak ditemukan di ${p} — struktur situs mungkin berubah.`);
      rows.push(...(box.data || []));
      if (!box.last_page || page >= box.last_page) break;
    }
    return rows;
  }
  jurnalRange(dari, sampai) { return this.paged("/jurnal", "jurnals", { tanggal_awal: dari, tanggal_akhir: sampai }); }
  presensiRange(dari, sampai) { return this.paged("/presensi", "presensi", { tanggal_awal: dari, tanggal_akhir: sampai }); }
  async findJurnal(tanggal) {
    return (await this.jurnalRange(tanggal, tanggal)).find((j) => String(j.tanggal).slice(0, 10) === tanggal) || null;
  }
  async latestJurnal(n = 5) {
    const pg = await this.get("/jurnal", { per_page: n, page: 1 });
    return (pg.props?.jurnals?.data || []).slice(0, n);
  }
  async jurnalDetail(id) { return (await this.get(`/jurnal/${id}/edit`)).props.jurnal; }
  async createProps() { return (await this.get("/jurnal/create")).props; }
}

// ───────────────────────── riwayat sesi agent ─────────────────────────
const NOISE = [
  /^<(task-notification|system-reminder|local-command|command-(name|message|stdout)|environment_context|user_instructions|INSTRUCTIONS|permissions)/i,
  /^\[Request interrupted/i, /^This session is being continued/i, /^# AGENTS\.md instructions/i,
  /^Caveat: The messages below/i, /^<artifact-content/i,
];
const proj = (p) => {
  if (!p) return "";
  const parts = String(p).split(/[\\/]+/).filter(Boolean);
  const home = os.homedir().split(/[\\/]+/).filter(Boolean);
  const rel = parts.slice(0, home.length).join("/") === home.join("/") ? parts.slice(home.length) : parts;
  return rel.slice(-2).join("/") || "~";
};
const isNoise = (t) => !t.trim() || NOISE.some((re) => re.test(t.trim()));
const clean = (t, n) => redact(String(t).replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/g, "[tempelan teks]").replace(/\s+/g, " ").trim()).slice(0, n);

function* walk(dir, pred, depth = 6) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth > 0) yield* walk(p, pred, depth - 1);
    else if (e.isFile() && pred(p)) yield p;
  }
}
function* jsonl(file) {
  let data;
  try { data = fs.readFileSync(file, "utf8"); } catch { return; }
  for (const line of data.split("\n")) { if (!line) continue; try { yield JSON.parse(line); } catch {} }
}
const textOf = (c) => typeof c === "string" ? c : Array.isArray(c)
  ? c.filter((x) => x && (x.type === "text" || x.type === "input_text" || x.type === "output_text")).map((x) => x.text).join(" ") : "";

function claudeHistory(from, to) {
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");
  const ev = [];
  let dirs = [];
  try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return ev; }
  for (const d of dirs) {
    for (const f of fs.readdirSync(path.join(root, d.name)).filter((x) => x.endsWith(".jsonl"))) {
      const fp = path.join(root, d.name, f);
      if (fs.statSync(fp).mtimeMs < from) continue;
      for (const e of jsonl(fp)) {
        if ((e.type !== "user" && e.type !== "assistant") || e.isMeta || e.isSidechain || !e.timestamp) continue;
        const t = Date.parse(e.timestamp);
        if (t < from || t >= to) continue;
        let text = textOf(e.message?.content);
        const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text);
        if (args) text = args[1];
        if (isNoise(text)) continue;
        ev.push({ t, agent: "claude", project: proj(e.cwd) || d.name, session: f, role: e.type, text });
      }
    }
  }
  return ev;
}

function codexHistory(from, to) {
  const root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
  const ev = [];
  for (const fp of walk(root, (p) => p.endsWith(".jsonl"))) {
    try { if (fs.statSync(fp).mtimeMs < from) continue; } catch { continue; }
    let project = "";
    for (const e of jsonl(fp)) {
      const p = e.payload || {};
      if (e.type === "session_meta") project = proj(p.cwd);
      if (e.type !== "response_item" || p.type !== "message" || !["user", "assistant"].includes(p.role)) continue;
      const t = Date.parse(e.timestamp);
      if (!(t >= from && t < to)) continue;
      const text = textOf(p.content);
      if (isNoise(text)) continue;
      ev.push({ t, agent: "codex", project, session: path.basename(fp), role: p.role, text });
    }
  }
  return ev;
}

async function opencodeHistory(from, to) {
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  const db = [path.join(dataHome, "opencode", "opencode.db"),
    IS_WIN && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "opencode", "opencode.db") : null]
    .filter(Boolean).find((p) => fs.existsSync(p));
  if (!db) return [];
  let DatabaseSync;
  try {
    const emit = process.emitWarning; process.emitWarning = () => {};
    ({ DatabaseSync } = await import("node:sqlite"));
    process.emitWarning = emit;
  } catch { return [{ t: from, agent: "opencode", project: "", role: "info", text: "(riwayat OpenCode butuh Node.js >= 22.13 — dilewati)" }]; }
  const ev = [];
  try {
    const con = new DatabaseSync(db, { readOnly: true });
    const rows = con.prepare(`select m.time_created t, m.data md, p.data pd, s.directory dir, m.session_id sid
      from part p join message m on p.message_id = m.id join session s on s.id = m.session_id
      where m.time_created >= ? and m.time_created < ? order by m.time_created`).all(from, to);
    for (const r of rows) {
      let md, pd;
      try { md = JSON.parse(r.md); pd = JSON.parse(r.pd); } catch { continue; }
      if (pd.type !== "text" || !["user", "assistant"].includes(md.role) || isNoise(pd.text || "")) continue;
      ev.push({ t: Number(r.t), agent: "opencode", project: proj(r.dir), session: r.sid, role: md.role, text: pd.text });
    }
    con.close();
  } catch (e) {
    ev.push({ t: from, agent: "opencode", project: "", role: "info", text: `(riwayat OpenCode tidak bisa dibaca: ${e.message})` });
  }
  return ev;
}

async function history(dari, sampai, agents) {
  const from = parseYmd(dari).getTime(), to = parseYmd(addDays(sampai, 1)).getTime();
  const want = new Set(agents);
  let ev = [];
  if (want.has("claude")) ev.push(...claudeHistory(from, to));
  if (want.has("codex")) ev.push(...codexHistory(from, to));
  if (want.has("opencode")) ev.push(...await opencodeHistory(from, to));
  return ev.sort((a, b) => a.t - b.t);
}

// ───────────────────────── perintah ─────────────────────────
const C = {};

C.help = () => out(`PKL Recap v${VERSION} — isi jurnal PKL dari agent AI (tool tidak resmi)

Setup (di terminal-mu sendiri):
  npx pkl-recap                  dashboard (kalender jurnal + menu); setup kalau belum
  npx pkl-recap setup            setup ulang: NIS + password, pasang skill, pengingat
  npx pkl-recap login            ganti akun / password saja
  npx pkl-recap install [--agent codex,claude-code]
                                 pasang skill ke agent (tanpa --agent: pilih dari daftar)
  npx pkl-recap update           perbarui skill di agent yang dulu dipilih
  npx pkl-recap logout           hapus password, sesi, dan pengingat dari laptop ini

Dipakai agent:
  check                          status login + jurnal hari ini
  status [--dari D --sampai D]   tabel presensi vs jurnal (default: minggu ini)
  bolong [--dari D] [--sampai D] tanggal hadir yang belum ada jurnalnya
  show --tanggal D | --terakhir N  lihat isi jurnal (N terakhir = contoh gaya tulisan)
  sesi --tanggal D [--sampai D] [--agent claude,codex,opencode]
                                 riwayat sesi agent per tanggal (data rahasia disensor)
  submit --file draf.json [--dry-run] [--mode append|replace] [--paksa]
                                 kirim jurnal. JSON: {tanggal, pekerjaan, catatan, unit_kerja?, instruktur?}
  remind install [--jam 17:00] | uninstall | run | status
                                 pengingat harian kalau jurnal hari itu belum diisi

Tanggal: YYYY-MM-DD, "kemarin", atau kosong = hari ini.`);

// ───────────────────────── tampilan terminal ─────────────────────────
const COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const sty = (code) => (t) => (COLOR ? `\x1b[${code}m${t}\x1b[0m` : String(t));
const bold = sty("1"), dim = sty("2"), red = sty("31"), green = sty("32"), yellow = sty("33"), cyan = sty("36"), magenta = sty("35");

const TRUECOLOR = /truecolor|24bit/i.test(process.env.COLORTERM || "");
const brand = (t) => (COLOR ? (TRUECOLOR ? `\x1b[38;2;230;30;43m${t}\x1b[0m` : `\x1b[31m${t}\x1b[0m`) : String(t));
const vlen = (t) => String(t).replace(/\x1b\[[0-9;]*m/g, "").length;
// Berapa baris layar yang dipakai teks (baris panjang terlipat di terminal sempit).
export const physRows = (lines) => { const w = process.stdout.columns || 80; return lines.reduce((n, l) => n + Math.max(1, Math.ceil(vlen(l) / w)), 0); };
const shortList = (names, max = 2) => (names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} +${names.length - max} lainnya`);
const AUTHOR = "Erlangga";
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const WORDMARKS = {
  future: {
    pkl: ["┏━┓╻┏ ╻  ", "┣━┛┣┻┓┃  ", "╹  ╹ ╹┗━╸"],
    recap: ["┏━┓┏━╸┏━╸┏━┓┏━┓", "┣┳┛┣╸ ┃  ┣━┫┣━┛", "╹┗╸┗━╸┗━╸╹ ╹╹  "],
  },
  pagga: {
    pkl: ["█▀█░█░█░█░░", "█▀▀░█▀▄░█░░", "▀░░░▀░▀░▀▀▀"],
    recap: ["█▀▄░█▀▀░█▀▀░█▀█░█▀█", "█▀▄░█▀▀░█░░░█▀█░█▀▀", "▀░▀░▀▀▀░▀▀▀░▀░▀░▀░░"],
  },
  block: {
    pkl: ["   ▌  ▜ ", "▛▀▖▌▗▘▐ ", "▙▄▘▛▚ ▐ ", "▌  ▘ ▘ ▘"],
    recap: ["               ", "▙▀▖▞▀▖▞▀▖▝▀▖▛▀▖", "▌  ▛▀ ▌ ▖▞▀▌▙▄▘", "▘  ▝▀▘▝▀ ▝▀▘▌  "],
  },
};
const PLAIN_TERM = Boolean(process.env.PKL_ASCII) || (IS_WIN && !process.env.WT_SESSION && !process.env.TERM_PROGRAM);

function banner(style = process.env.PKL_BANNER || "pagga") {
  const meta = (label, val) => `${dim(label.padEnd(7))} ${val}`;
  const rightW = Math.max(vlen(meta("versi", VERSION)), vlen(meta("author", AUTHOR)));
  const right = [meta("versi", VERSION), meta("author", bold(AUTHOR))].map((t) => t + " ".repeat(rightW - vlen(t)));
  const wm = WORDMARKS[style];
  const col = wm && !PLAIN_TERM ? 4 + vlen(wm.pkl[0]) + 2 + vlen(wm.recap[0]) + 6 : 42; // kolom mulai versi/author
  const line = (left, r = "") => (r ? left + " ".repeat(Math.max(2, col - vlen(left))) + r : left);
  out("");
  if (!wm || PLAIN_TERM) {
    out(line(` ${brand("▌")}  ${brand(bold("pkl"))} ${bold("recap")}`, right[0]));
    out(line(`    ${dim('jurnal PKL, tinggal bilang "recap"')}`, right[1]));
    return;
  }
  const rows = wm.pkl.length;
  const metaAt = rows - 2; // versi & author sejajar dua baris terakhir wordmark
  for (let i = 0; i < rows; i++) {
    const left = ` ${brand("▌")}  ${brand(wm.pkl[i])}  ${bold(wm.recap[i])}`;
    out(line(left, i >= metaAt ? right[i - metaAt] : ""));
  }
  out(`    ${dim('jurnal PKL, tinggal bilang "recap"')}`);
}
const step = (n, total, title) => out(`\n ${brand(bold(String(n)))}${dim(`/${total}`)}  ${bold(title)}`);

async function streakOf(pkl, sampai = ymd()) {
  const [pres, jur] = await Promise.all([pkl.presensiRange(addDays(sampai, -90), sampai), pkl.jurnalRange(addDays(sampai, -90), sampai)]);
  const J = new Set(jur.map((j) => String(j.tanggal).slice(0, 10)));
  let streak = 0;
  for (const p of pres.filter((p) => p.status === "hadir").sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)))) {
    const d = String(p.tanggal).slice(0, 10);
    if (J.has(d)) streak++;
    else if (d === ymd()) continue; // hari ini belum selesai, jangan putuskan streak
    else break;
  }
  return streak;
}

// Kalender jurnal ala grafik kontribusi: minggu per baris, Sen–Sab.
async function calendar(pkl, weeks = 5) {
  const today = ymd();
  const dow = (parseYmd(today).getDay() + 6) % 7;
  const mon0 = addDays(today, -dow - 7 * (weeks - 1));
  const [pres, jur, streak] = await Promise.all([pkl.presensiRange(mon0, today), pkl.jurnalRange(mon0, today), streakOf(pkl, today)]);
  const P = new Map(pres.map((p) => [String(p.tanggal).slice(0, 10), p.status]));
  const J = new Set(jur.map((j) => String(j.tanggal).slice(0, 10)));
  let terisi = 0, bolong = 0;
  const LW = 14;
  const L = [`   ${" ".repeat(LW)}${dim(["Sen", "Sel", "Rab", "Kam", "Jum", "Sab"].map((h) => h + " ").join(""))}`];
  // lewati minggu-minggu awal yang belum ada data sama sekali (belum mulai PKL)
  let w0 = 0;
  while (w0 < weeks - 1 && ![0, 1, 2, 3, 4, 5].some((i) => { const d = addDays(mon0, 7 * w0 + i); return P.has(d) || J.has(d); })) w0++;
  for (let w = w0; w < weeks; w++) {
    const start = addDays(mon0, 7 * w), end = addDays(start, 5);
    const sd = parseYmd(start), ed = parseYmd(end);
    const label = sd.getMonth() === ed.getMonth()
      ? `${sd.getDate()}–${ed.getDate()} ${BULAN[ed.getMonth()]}`
      : `${sd.getDate()} ${BULAN[sd.getMonth()]}–${ed.getDate()} ${BULAN[ed.getMonth()]}`;
    let row = `   ${dim(label.padEnd(LW))}`;
    for (let i = 0; i < 6; i++) {
      const d = addDays(start, i);
      let c;
      if (d > today) c = " ";
      else if (J.has(d)) { c = green("■"); terisi++; }
      else if (P.get(d) === "hadir") { if (d === today) c = yellow("■"); else { c = red("■"); bolong++; } }
      else if (P.get(d)) c = cyan("■");
      else c = dim("·");
      row += ` ${c}  `;
    }
    L.push(row);
  }
  L.push("");
  L.push(`   ${green("■")} ${dim("terisi")}   ${red("■")} ${dim("bolong")}   ${yellow("■")} ${dim("hari ini")}   ${cyan("■")} ${dim("izin/sakit")}   ${dim("· tidak hadir")}`);
  L.push("");
  L.push(`   ${bold(String(terisi))} ${dim("terisi")}  ${bolong ? red(bold(String(bolong))) : bold("0")} ${dim("bolong")}  ${bold(String(streak))} ${dim("hari streak")}`);
  if (bolong) L.push(`   ${dim("→ bilang")} "jurnal yang bolong" ${dim("ke agent-mu")}`);
  return { lines: L, terisi, bolong, streak };
}

function detectAgents() {
  const H = os.homedir();
  const xdg = process.env.XDG_CONFIG_HOME || path.join(H, ".config");
  const list = [
    ["claude-code", "Claude Code", [process.env.CLAUDE_CONFIG_DIR || path.join(H, ".claude")]],
    ["codex", "Codex", [process.env.CODEX_HOME || path.join(H, ".codex")], "setujui izin jaringan saat diminta"],
    ["opencode", "OpenCode", [path.join(xdg, "opencode"), path.join(H, ".opencode")]],
    ["antigravity", "Antigravity", [path.join(H, ".gemini", "antigravity")]],
    ["gemini-cli", "Gemini CLI", [path.join(H, ".gemini")]],
    ["github-copilot", "GitHub Copilot", [path.join(H, ".copilot")]],
    ["cursor", "Cursor", [path.join(H, ".cursor")]],
    ["kiro-cli", "Kiro CLI", [path.join(H, ".kiro")]],
    ["cline", "Cline", [path.join(H, ".cline")]],
    ["qwen-code", "Qwen Code", [path.join(H, ".qwen")]],
    ["hermes-agent", "Hermes Agent", [path.join(H, ".hermes")]],
    ["goose", "Goose", [path.join(xdg, "goose")]],
    ["amp", "Amp", [path.join(xdg, "amp")]],
  ];
  return list.map(([id, name, paths, note]) => ({ id, name, note, detected: paths.some((p) => fs.existsSync(p)) }))
    .sort((a, b) => Number(b.detected) - Number(a.detected));
}

// Semua agent yang didukung installer `skills` (npx skills add … -a <id>)
const ALL_AGENT_IDS = ("aider-desk amp antigravity antigravity-cli astrbot autohand-code augment bob claude-code openclaw cline " +
  "codearts-agent codebuddy codemaker codestudio codex command-code continue cortex crush cursor deepagents devin dexto droid eve " +
  "firebender forgecode fx gemini-cli github-copilot goose grok hermes-agent inference-sh jazz junie iflow-cli kilo kimchi " +
  "kimi-code-cli kiro-cli kode lingma loaf mcpjam minimax-code mistral-vibe moxby mux opencode openhands ona pi posit-assistant " +
  "qoder qoder-cn qwen-code replit reasonix rovodev roo sarvam-code tabnine-cli terramind tinycloud trae trae-cn warp windsurf " +
  "zed zcode zencoder zenflow neovate pochi promptscript adal").split(" ");
const AGENT_NAMES = {
  "aider-desk": "AiderDesk", "github-copilot": "GitHub Copilot", "gemini-cli": "Gemini CLI", "kiro-cli": "Kiro CLI", "iflow-cli": "iFlow CLI",
  "kimi-code-cli": "Kimi Code CLI", "tabnine-cli": "Tabnine CLI", openhands: "OpenHands", opencode: "OpenCode", "claude-code": "Claude Code",
  "qwen-code": "Qwen Code", mcpjam: "MCPJam", "inference-sh": "inference.sh", "codearts-agent": "CodeArts Agent", codebuddy: "CodeBuddy",
  codestudio: "Code Studio", deepagents: "Deep Agents", forgecode: "ForgeCode", roo: "Roo Code", rovodev: "Rovo Dev", "qoder-cn": "Qoder CN",
  "trae-cn": "Trae CN", "antigravity-cli": "Antigravity CLI", zcode: "ZCode", fx: "fx", adal: "AdaL", astrbot: "AstrBot", openclaw: "OpenClaw",
  "minimax-code": "MiniMax Code", "mistral-vibe": "Mistral Vibe", "posit-assistant": "Posit Assistant", promptscript: "PromptScript",
  "hermes-agent": "Hermes Agent", "command-code": "Command Code", "autohand-code": "Autohand Code CLI", "sarvam-code": "Sarvam Code",
};
const agentName = (id) => AGENT_NAMES[id] || id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

async function pickAgents(list) {
  const stdin = process.stdin;
  const byId = new Map(list.map((a) => [a.id, a]));
  const lookup = (id) => byId.get(id) || { id, name: agentName(id) };
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    list.forEach((a, i) => out(`  ${String(i + 1).padStart(2)}. ${a.name}${a.detected ? green("  terdeteksi") : ""}`));
    out(dim(`      atau tulis ID agent lain, mis. windsurf, zed (${ALL_AGENT_IDS.length} didukung)`));
    const def = list.map((a, i) => (a.detected ? i + 1 : null)).filter(Boolean).join(",");
    const ans = (await ask(`  Nomor/ID agent, pisah koma${def ? ` [${def}]` : ""}: `)) || def;
    return ans.split(/[,\s]+/).filter(Boolean).map((x) => (/^\d+$/.test(x) ? list[+x - 1] : ALL_AGENT_IDS.includes(x) ? lookup(x) : null)).filter(Boolean);
  }
  const sel = new Set(list.filter((a) => a.detected).map((a) => a.id));
  let mode = "list", cur = 0, query = "", warn = "", drawn = 0;
  const results = () => {
    const q = query.toLowerCase();
    return ALL_AGENT_IDS.map(lookup).filter((a) => !q || a.id.includes(q) || a.name.toLowerCase().includes(q)).slice(0, 8);
  };
  const row = (a, i) => {
    const on = sel.has(a.id), raw = a.name.padEnd(18);
    return `  ${i === cur ? brand("▸") : " "} ${on ? green("[x]") : dim("[ ]")} ${i === cur ? bold(raw) : raw}` +
      `${a.detected ? green("terdeteksi") : ""}${on && a.note ? yellow(`  ! ${a.note}`) : ""}`;
  };
  const render = () => {
    const L = [];
    if (mode === "list") {
      L.push(dim("  ↑↓ pindah · spasi centang · / cari agent lain · enter lanjut · esc batal"));
      list.forEach((a, i) => L.push(row(a, i)));
      L.push(`  ${cur === list.length ? brand("▸") : " "} ${dim(`/  cari dari ${ALL_AGENT_IDS.length} agent (windsurf, zed, trae, roo, warp…)`)}`);
      const extra = [...sel].filter((id) => !byId.has(id)).map((id) => lookup(id).name);
      if (extra.length) L.push(`    ${dim("juga dipilih:")} ${shortList(extra, 3)}`);
    } else {
      L.push(dim("  ketik untuk cari · ↑↓ pindah · spasi centang · enter/esc kembali"));
      L.push(`  ${brand("/")} ${query}${dim("▏")}`);
      const r = results();
      if (!r.length) L.push(dim("    (tidak ada yang cocok)"));
      r.forEach((a, i) => L.push(row(a, i)));
    }
    L.push(warn ? yellow(`  ${warn}`) : "");
    if (drawn) process.stdout.write(`\x1b[${drawn}A`);
    process.stdout.write("\x1b[J" + L.join("\n") + "\n");
    drawn = physRows(L);
  };
  process.stdout.write("\x1b[?25l");
  render();
  return new Promise((resolve) => {
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    const finish = (val) => {
      stdin.setRawMode(false); stdin.pause(); stdin.removeListener("data", onKey);
      process.stdout.write("\x1b[?25h");
      resolve(val);
    };
    const toggle = (id) => (sel.has(id) ? sel.delete(id) : sel.add(id));
    const onKey = (k) => {
      warn = "";
      const n = mode === "list" ? list.length + 1 : results().length;
      if (k === "\x03") { render(); return finish(null); }
      if (k === "\x1b[A") cur = (cur - 1 + Math.max(n, 1)) % Math.max(n, 1);
      else if (k === "\x1b[B") cur = (cur + 1) % Math.max(n, 1);
      else if (mode === "list") {
        if (k === "k") cur = (cur - 1 + n) % n;
        else if (k === "j") cur = (cur + 1) % n;
        else if (k === "/" || (k === " " && cur === list.length)) { mode = "search"; query = ""; cur = 0; }
        else if (k === " ") toggle(list[cur].id);
        else if (k === "a") { if (list.every((a) => sel.has(a.id))) list.forEach((a) => sel.delete(a.id)); else list.forEach((a) => sel.add(a.id)); }
        else if (k === "\r" || k === "\n") {
          if (!sel.size) warn = "Pilih minimal satu agent (spasi untuk mencentang).";
          else { render(); return finish([...sel].map(lookup)); }
        } else if (k === "\x1b" || k === "q") { render(); return finish(null); }
      } else {
        const r = results();
        if (k === " ") { if (r[cur]) toggle(r[cur].id); }
        else if (k === "\r" || k === "\n" || k === "\x1b") { mode = "list"; cur = 0; }
        else if (k === "\x7f" || k === "\b") { if (query) { query = query.slice(0, -1); cur = 0; } else { mode = "list"; cur = 0; } }
        else if (/^[\w .-]+$/.test(k)) { query += k.replace(/\s/g, ""); cur = 0; }
      }
      render();
    };
    stdin.on("data", onKey);
  });
}

function skillInstalled() {
  const H = os.homedir();
  return [path.join(H, ".agents", "skills", "pkl-recap", "SKILL.md"),
    path.join(process.env.CLAUDE_CONFIG_DIR || path.join(H, ".claude"), "skills", "pkl-recap", "SKILL.md")].some((p) => fs.existsSync(p));
}

function runSkillsCli(ids) {
  return new Promise((resolve) => {
    const argv = ["-y", "skills", "add", SKILL_SOURCE, "-g", ...ids.flatMap((i) => ["-a", i]), "-y"];
    let log = "", child;
    try {
      child = spawn(IS_WIN ? "npx.cmd" : "npx", argv, { shell: IS_WIN, windowsHide: true, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" } });
    } catch (e) { return resolve({ code: 1, log: String(e) }); }
    const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
    let f = 0;
    const timer = process.stdout.isTTY
      ? setInterval(() => process.stdout.write(`\r  ${cyan(frames[f++ % frames.length])} Memasang skill ke ${ids.length} agent…`), 80) : null;
    child.stdout.on("data", (d) => { log += d; });
    child.stderr.on("data", (d) => { log += d; });
    const done = (code) => { if (timer) { clearInterval(timer); process.stdout.write("\r\x1b[K"); } resolve({ code, log }); };
    child.on("error", (e) => { log += String(e); done(1); });
    child.on("close", (code) => done(code ?? 1));
  });
}

async function installFlow(args) {
  const all = detectAgents();
  let chosen;
  if (args.agent && args.agent !== true) {
    chosen = String(args.agent).split(",").map((x) => x.trim()).filter(Boolean)
      .map((id) => all.find((a) => a.id === id) || { id, name: id });
  } else {
    if (!all.some((a) => a.detected)) out(dim("  (Belum ada agent yang terdeteksi — pilih agent yang kamu pakai.)"));
    chosen = await pickAgents(all);
  }
  if (!chosen || !chosen.length) {
    out(yellow("  Dibatalkan — skill belum terpasang."));
    out(dim(`  Pasang kapan saja: ${INSTALL_CMD} install`));
    return null;
  }
  const r = await runSkillsCli(chosen.map((a) => a.id));
  const clean = r.log.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
  const ok = r.code === 0 && !/Installation cancelled|SKILLS_[A-Z_]+/.test(clean) && (skillInstalled() || /Installed \d+ skill/.test(clean));
  if (!ok) {
    out(red("  ❌ Gagal memasang skill."));
    const tail = clean.trim().split("\n").filter((l) => l.trim() && !/^[│┌└◇●■]\s*$/.test(l.trim())).slice(-6);
    if (tail.length) out(dim(tail.map((l) => "     " + l.trim()).join("\n")));
    out(`  Coba manual: ${bold(`npx skills add ${SKILL_SOURCE}`)}`);
    return null;
  }
  for (const a of chosen) out(`  ${green("✔")} ${a.name}${a.note ? dim(`  — ${a.note}`) : ""}`);
  try { saveConfig({ ...loadConfig(), agents: chosen.map((a) => a.id) }); } catch {}
  return chosen;
}

async function doLogin(args) {
  let nis = args.nis || process.env.PKL_NIS;
  const cfg = loadConfig();
  while (!nis) {
    nis = (await ask(`  NIS${cfg.nis ? dim(` [${cfg.nis}]`) : ""}: `)) || cfg.nis;
    if (!nis && !process.stdin.isTTY) throw new PklError("NIS kosong.");
    if (nis && !/^[\w.+-]+(@[\w.-]+)?$/.test(nis)) { out(yellow("  NIS tidak valid, coba lagi.")); nis = ""; }
  }
  const email = nis.includes("@") ? nis : `${nis}@${EMAIL_DOMAIN}`;
  let saved = !process.env.PKL_PASSWORD && cfg.email === email ? getPassword(cfg) : null;
  if (saved && !args["ganti-password"]) {
    const a = await ask(`  Password sudah tersimpan di laptop ini. Pakai yang tersimpan? ${dim("[Y/n]")} `);
    if (/^n/i.test(a)) saved = null;
  } else saved = null;
  for (let attempt = 1; ; attempt++) {
    const pw = process.env.PKL_PASSWORD || saved || await askHidden("  Password: ");
    saved = null; // kalau yang tersimpan gagal, percobaan berikutnya minta ketik
    if (!pw) { out(yellow("  Password kosong.")); continue; }
    process.stdout.write(`  ${dim("mengecek login…")} `);
    const pkl = new Pkl({ email });
    try {
      await pkl.login(email, pw);
      const props = await pkl.createProps();
      const last = (await pkl.latestJurnal(1))[0];
      const user = props.auth?.user || {};
      process.stdout.write(COLOR ? "\r\x1b[K" : "\n");
      out(`  ${green("✔")} Halo, ${bold(user.name || email)}`);
      const backend = storeSecret(email, pw);
      saveConfig({
        ...cfg, nis: nis.split("@")[0], email, secret_backend: backend,
        instruktur: cfg.instruktur || last?.instruktur || "", unit_kerja: cfg.unit_kerja || last?.unit_kerja || "",
      });
      out(`  ${green("✔")} Password disimpan di ${secretBackends[backend].label}`);
      try { fs.copyFileSync(SELF, cfgPath("pkl.mjs")); } catch {}
      return { user, last };
    } catch (e) {
      process.stdout.write("\n");
      out(`  ${red("✖")} ${e.message}`);
      if (/Login gagal/.test(e.message) && !process.env.PKL_PASSWORD) out(dim("    Cek Caps Lock / salah ketik — ketikan password memang tidak terlihat. Coba lagi:"));
      if (process.env.PKL_PASSWORD || attempt >= 3 || !(e instanceof PklError) || !/Login gagal/.test(e.message)) throw new PklError("Setup dibatalkan.");
    }
  }
}

C.login = async (args) => {
  banner();
  step(1, 1, "Akun PKL");
  await doLogin(args);
  out(`\n${green(bold("Beres!"))} Akun tersimpan.`);
};

C.setup = async (args) => {
  banner();
  const n = await updateNotice("    ");
  if (n) out("\n" + n);
  const total = 3;
  step(1, total, "Akun PKL");
  await doLogin(args);
  try { out(""); for (const l of (await calendar(client())).lines) out(l); } catch {}
  let chosen = [];
  if (args["no-skill"]) step(2, total, `Pasang skill ${dim("(dilewati)")}`);
  else { step(2, total, "Pasang skill ke agent"); chosen = await installFlow(args); }
  step(3, total, `Pengingat ${dim("(opsional)")}`);
  if (!args["no-remind"]) {
    const a = args.remind === true ? "y" : await ask(`  Ingatkan jam 17:00 (Sen–Sab) kalau jurnal hari itu belum diisi? ${dim("[y/N]")} `);
    if (/^y/i.test(a)) {
      try { await C.remind({ _: ["remind", "install"], jam: args.jam }); }
      catch (e) { out(`  ${yellow("!")} Pengingat tidak bisa dipasang: ${e.message}`); out(dim("    Tidak apa-apa — agent tetap menawarkan recap saat kamu selesai kerja.")); }
    } else out(dim("  Dilewati. Aktifkan kapan saja: npx pkl-recap remind install"));
  }
  out("");
  if (args["no-skill"] || chosen?.length) {
    out(` ${green("✓")} ${bold("Beres.")} Buka agent-mu lalu bilang ${bold('"recap"')}.`);
    if (chosen?.some((a) => a.id === "codex")) out(dim('   Codex: saat diminta izin akses jaringan untuk perintah pkl-recap, pilih setuju.'));
  } else {
    out(` ${yellow("!")} Akun sudah tersimpan, tapi skill belum terpasang.`);
    out(`   Pasang dengan: ${bold(`${INSTALL_CMD} install`)}`);
    process.exitCode = 1;
  }
};

C.install = async (args) => {
  if (!args.noBanner) banner();
  step(1, 1, "Pasang skill ke agent");
  const chosen = await installFlow(args);
  if (!chosen) { process.exitCode = 1; return; }
  out(`\n ${green("✓")} ${bold("Beres.")} Buka agent-mu lalu bilang ${bold('"recap"')}.`);
};

C.update = async (args) => {
  const cfg = loadConfig();
  if (!args.agent && cfg.agents?.length) args.agent = cfg.agents.join(",");
  if (!args.noBanner) banner();
  step(1, 1, "Perbarui skill");
  const chosen = await installFlow(args);
  if (!chosen) { process.exitCode = 1; return; }
  try { fs.copyFileSync(SELF, cfgPath("pkl.mjs")); } catch {}
  out(`\n${green(bold("✔ Skill diperbarui."))} ${dim(`Untuk versi terbaru dari npm: ${INSTALL_CMD}@latest update`)}`);
};

C.logout = async () => {
  const cfg = loadConfig();
  for (const b of Object.values(secretBackends)) { try { if (b.available()) b.del(cfg.email || ""); } catch {} }
  await C.remind({ _: ["remind", "uninstall"], quiet: true });
  for (const f of ["secret.json", "secret.dpapi.json", "session.json", "config.json", "pkl.mjs"]) rmCfg(f);
  out("✅ Password, sesi, config, dan pengingat sudah dihapus dari laptop ini.");
};

function client() {
  const cfg = loadConfig();
  if (!cfg.email && !process.env.PKL_NIS) throw new PklError("Belum setup. Minta user menjalankan `npx pkl-recap` di terminal mereka sendiri (jangan minta password di chat).");
  if (!cfg.email) cfg.email = `${process.env.PKL_NIS}@${EMAIL_DOMAIN}`;
  return new Pkl(cfg);
}

// Tanggal hadir yang belum ada jurnalnya.
async function missingDays(pkl, dari, sampai) {
  const [pres, jur] = await Promise.all([pkl.presensiRange(dari, sampai), pkl.jurnalRange(dari, sampai)]);
  const ada = new Set(jur.map((j) => String(j.tanggal).slice(0, 10)));
  return [...new Set(pres.filter((p) => p.status === "hadir").map((p) => String(p.tanggal).slice(0, 10)))]
    .filter((d) => !ada.has(d)).sort();
}

C.check = async (args) => {
  const pkl = client();
  const props = await pkl.createProps();
  const tanggal = resolveTanggal(args.tanggal);
  const j = await pkl.findJurnal(tanggal);
  out(`✅ Login OK: ${props.auth?.user?.name || pkl.cfg.email}`);
  out(`   Default unit kerja: ${pkl.cfg.unit_kerja || "-"} · instruktur: ${pkl.cfg.instruktur || "-"}`);
  out(`   Jurnal ${hariTanggal(tanggal)}: ${j ? `sudah ada → ${BASE}/jurnal/${j.id}` : "belum ada"}`);
  try {
    const lain = (await missingDays(pkl, addDays(ymd(), -60), ymd())).filter((d) => d !== tanggal);
    if (lain.length) out(`   Hari hadir lain yang BELUM ada jurnalnya (${lain.length}): ${lain.map(hariTanggal).join("; ")}` +
      " → setelah urusan sekarang selesai, tawarkan ke user untuk mengisinya sekalian.");
    else out("   Tidak ada hari hadir lain yang bolong.");
  } catch {}
  const v = await latestVersion();
  if (v && newer(v, VERSION)) out(`   Info: pkl-recap ${v} tersedia (terpasang ${VERSION}). Sarankan user menjalankan: npx pkl-recap@latest update`);
};

function weekRange() {
  const t = new Date(); const dow = (t.getDay() + 6) % 7; // Senin = 0
  const mon = new Date(t); mon.setDate(t.getDate() - dow);
  return [ymd(mon), ymd()];
}

C.status = async (args) => {
  const pkl = client();
  if (!args.tabel && !args.dari && !args.sampai) {
    out(`\n ${brand("▌")}${bold("jurnal kamu")}  ${dim(`${weekRange()[1]}`)}\n`);
    for (const l of (await calendar(pkl)).lines) out(l);
    out(dim("\n   (tabel lengkap: status --tabel)"));
    return;
  }
  let [dari, sampai] = weekRange();
  if (args.dari) dari = resolveTanggal(args.dari);
  if (args.sampai) sampai = resolveTanggal(args.sampai);
  const [pres, jur] = await Promise.all([pkl.presensiRange(dari, sampai), pkl.jurnalRange(dari, sampai)]);
  const P = new Map(pres.map((p) => [String(p.tanggal).slice(0, 10), p]));
  const J = new Map(jur.map((j) => [String(j.tanggal).slice(0, 10), j]));
  out(`Status ${dari} s/d ${sampai}\n`);
  out("Tanggal               Presensi   Masuk  Pulang  Jurnal");
  for (let d = dari; d <= sampai; d = addDays(d, 1)) {
    const p = P.get(d), j = J.get(d);
    if (!p && !j && parseYmd(d).getDay() === 0) continue;
    out(`${hariTanggal(d).padEnd(21)} ${(p?.status || "-").padEnd(10)} ${String(p?.jam_masuk || "-").slice(0, 5).padEnd(6)} ${String(p?.jam_pulang || "-").slice(0, 5).padEnd(7)} ${j ? "✅" : p?.status === "hadir" ? "❌ belum" : "-"}`);
  }
  out(`\n🔥 Streak jurnal: ${await streakOf(pkl, sampai)} hari hadir berturut-turut sudah terisi.`);
};

C.bolong = async (args) => {
  const pkl = client();
  const sampai = resolveTanggal(args.sampai);
  const dari = args.dari ? resolveTanggal(args.dari) : addDays(sampai, -60);
  const miss = await missingDays(pkl, dari, sampai);
  if (!miss.length) return out(`✅ Tidak ada yang bolong (${dari} s/d ${sampai}). Semua hari hadir sudah ada jurnalnya.`);
  out(`⚠️  ${miss.length} hari hadir belum ada jurnalnya (${dari} s/d ${sampai}):`);
  for (const d of miss) out(`  - ${hariTanggal(d)}`);
  if (args.json) out(JSON.stringify(miss));
};

C.show = async (args) => {
  const pkl = client();
  let rows;
  if (args.terakhir) rows = await pkl.latestJurnal(Math.min(+args.terakhir || 5, 20));
  else {
    const t = resolveTanggal(args.tanggal);
    const j = await pkl.findJurnal(t);
    if (!j) return out(`Belum ada jurnal untuk ${hariTanggal(t)}.`);
    rows = [j];
  }
  if (!rows.length) return out("Belum ada jurnal sama sekali.");
  for (const j of rows) {
    out(`── ${hariTanggal(String(j.tanggal).slice(0, 10))} · ${BASE}/jurnal/${j.id}`);
    out(`Unit kerja : ${j.unit_kerja || "-"}\nInstruktur : ${j.instruktur || "-"}`);
    out(`Pekerjaan  : ${htmlToText(j.pekerjaan)}`);
    out(`Catatan    : ${htmlToText(j.catatan) || "-"}\n`);
  }
};

C.sesi = async (args) => {
  const dari = resolveTanggal(args.tanggal || args.dari);
  const sampai = args.sampai ? resolveTanggal(args.sampai) : dari;
  const agents = String(args.agent || "claude,codex,opencode").split(",").map((s) => s.trim().toLowerCase());
  const ev = await history(dari, sampai, agents);
  if (!ev.length) return out(`Tidak ada riwayat sesi (${agents.join(", ")}) untuk ${dari}${sampai !== dari ? ` s/d ${sampai}` : ""}.`);
  const byDay = new Map();
  for (const e of ev) { const d = ymd(new Date(e.t)); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(e); }
  const max = +args.max || 250;
  out("Catatan: password/token/IP sudah disensor. Ini bahan mentah — rangkum, jangan disalin.\n");
  for (const [d, list] of byDay) {
    out(`===== ${hariTanggal(d)} (${list.filter((e) => e.role === "user").length} pesan user)`);
    // pesan user + jawaban terakhir agent per sesi (biasanya berisi ringkasan hasil)
    const lastAsst = new Map();
    for (const e of list) if (e.role === "assistant") lastAsst.set(e.session, e);
    let n = 0;
    for (const e of list) {
      if (e.role === "info") { out(`  ${e.text}`); continue; }
      if (e.role === "user" && n++ < max) {
        const hm = new Date(e.t).toTimeString().slice(0, 5);
        out(`  ${hm} [${e.agent}] ${e.project}: ${clean(e.text, 260)}`);
      }
    }
    for (const e of lastAsst.values()) out(`  ↳ ringkasan akhir [${e.agent}] ${e.project}: ${clean(e.text, 400)}`);
    if (n > max) out(`  … ${n - max} pesan lain dipotong (pakai --max)`);
    out("");
  }
};

function readDraft(args) {
  let raw;
  if (args.file && args.file !== true) raw = fs.readFileSync(args.file, "utf8");
  else if (!process.stdin.isTTY) raw = fs.readFileSync(0, "utf8");
  else throw new PklError("Butuh --file draf.json (atau JSON lewat stdin).");
  try { return JSON.parse(raw.replace(/^﻿/, "")); } catch (e) { throw new PklError(`JSON draf tidak valid: ${e.message}`); }
}

C.submit = async (args) => {
  if (process.env.PKL_DRY_RUN === "1") args["dry-run"] = true; // pengaman untuk tes
  const d = readDraft(args);
  const pekerjaan = String(d.pekerjaan || "").trim();
  if (!pekerjaan) throw new PklError('Field "pekerjaan" wajib diisi.');
  const tanggal = resolveTanggal(d.tanggal);
  if (tanggal > ymd()) throw new PklError(`Tanggal ${tanggal} ada di masa depan.`);
  const secrets = findSecrets(`${pekerjaan}\n${d.catatan || ""}`).filter((s) => !/^\[/.test(s));
  if (secrets.length && !args.paksa) throw new PklError(`Draf kemungkinan berisi data rahasia (${secrets.join(", ")}). Hapus dulu, atau pakai --paksa kalau yakin aman.`);
  const mode = args.mode || d.mode || "append";
  const pkl = client();
  const existing = await pkl.findJurnal(tanggal);
  let method, p, payload, action;
  if (existing) {
    const old = await pkl.jurnalDetail(existing.id);
    const replace = mode === "replace";
    payload = {
      tanggal: String(old.tanggal).slice(0, 10),
      unit_kerja: (replace && d.unit_kerja) || old.unit_kerja || d.unit_kerja || pkl.cfg.unit_kerja,
      instruktur: (replace && d.instruktur) || old.instruktur || d.instruktur || pkl.cfg.instruktur,
      pekerjaan: replace ? toHtml(pekerjaan) : joinHtml(old.pekerjaan, pekerjaan),
      catatan: replace ? String(d.catatan || "").trim() : joinText(old.catatan, d.catatan),
    };
    method = "PUT"; p = `/jurnal/${existing.id}`; action = replace ? "diganti" : "ditambahkan ke jurnal yang sudah ada";
  } else {
    const props = await pkl.createProps();
    const s = props.siswa_pkl || {};
    if (!s.dudi_id) throw new PklError("Data tempat PKL (DUDI) belum ada di akunmu — hubungi pembimbing.");
    payload = {
      tahun_ajaran_id: props.tahun_ajaran_aktif?.id, dudi_id: s.dudi_id, pembimbing_id: s.pembimbing_id, tanggal,
      unit_kerja: d.unit_kerja || pkl.cfg.unit_kerja, instruktur: d.instruktur || pkl.cfg.instruktur,
      pekerjaan: toHtml(pekerjaan), catatan: String(d.catatan || "").trim(),
    };
    method = "POST"; p = "/jurnal"; action = "jurnal baru";
  }
  if (!payload.unit_kerja) throw new PklError('Unit kerja kosong — isi field "unit_kerja" di draf.');
  if (!payload.instruktur) throw new PklError('Instruktur kosong — isi field "instruktur" di draf.');
  if (args["dry-run"]) {
    out(`[dry-run] ${method} ${p} (${action}) — tidak dikirim`);
    return out(JSON.stringify({ ...payload, pekerjaan: htmlToText(payload.pekerjaan) }, null, 2));
  }
  await pkl.send(method, p, payload);
  const j = await pkl.findJurnal(tanggal);
  if (!j) throw new PklError("Terkirim tapi jurnal tidak ditemukan saat dicek ulang — cek manual di situs.");
  const cfg = loadConfig();
  if (d.unit_kerja || d.instruktur) saveConfig({ ...cfg, unit_kerja: d.unit_kerja || cfg.unit_kerja, instruktur: d.instruktur || cfg.instruktur });
  out(`✅ Jurnal ${hariTanggal(tanggal)} terkirim (${action}) → ${BASE}/jurnal/${j.id}`);
};

// ── pengingat ──
const UNIT = "pkl-recap-remind";
function notify(title, body) {
  if (IS_MAC) return run("osascript", ["-e", `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}`]);
  if (IS_WIN) {
    const s = `Add-Type -AssemblyName System.Windows.Forms;$n=New-Object System.Windows.Forms.NotifyIcon;$n.Icon=[System.Drawing.SystemIcons]::Information;` +
      `$n.Visible=$true;$n.ShowBalloonTip(15000,${JSON.stringify(title).replace(/"/g, "'")},${JSON.stringify(body).replace(/"/g, "'")},'Info');Start-Sleep 16;$n.Dispose()`;
    return run("powershell.exe", [...PS, s], { timeout: 30000 });
  }
  return run("notify-send", ["-a", "PKL Recap", "-u", "normal", title, body]);
}

C.remind = async (args) => {
  const sub = args._[1] || "status";
  const script = cfgPath("pkl.mjs");
  if (sub === "run") {
    const t = ymd();
    if (parseYmd(t).getDay() === 0) return;
    try {
      const pkl = client();
      const [pres] = await pkl.presensiRange(t, t);
      if (pres && pres.status !== "hadir") return; // izin/sakit: tidak perlu jurnal
      if (!(await pkl.findJurnal(t))) notify("Jurnal PKL hari ini belum diisi", 'Buka agent-mu (Claude/Codex/OpenCode) dan bilang "recap".');
    } catch (e) { notify("PKL Recap", `Gagal mengecek jurnal: ${e.message}`.slice(0, 200)); }
    return;
  }
  const [hh, mm] = String(args.jam || "17:00").split(":").map((x) => pad(+x || 0));
  if (sub === "install") {
    if (!fs.existsSync(script)) fs.copyFileSync(SELF, script);
    const node = process.execPath;
    if (IS_WIN) {
      const r = run("schtasks", ["/Create", "/F", "/TN", "PKL Recap Reminder", "/SC", "WEEKLY", "/D", "MON,TUE,WED,THU,FRI,SAT",
        "/ST", `${hh}:${mm}`, "/TR", `"${node}" "${script}" remind run`]);
      if (r.status !== 0) throw new PklError(`Gagal membuat Task Scheduler: ${r.stderr || r.stdout}`);
    } else if (IS_MAC) {
      const plist = path.join(os.homedir(), "Library", "LaunchAgents", "com.pkl-recap.remind.plist");
      const days = [1, 2, 3, 4, 5, 6].map((w) => `<dict><key>Weekday</key><integer>${w}</integer><key>Hour</key><integer>${+hh}</integer><key>Minute</key><integer>${+mm}</integer></dict>`).join("");
      fs.mkdirSync(path.dirname(plist), { recursive: true });
      fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>com.pkl-recap.remind</string><key>ProgramArguments</key><array><string>${escapeHtml(node)}</string><string>${escapeHtml(script)}</string><string>remind</string><string>run</string></array><key>StartCalendarInterval</key><array>${days}</array></dict></plist>`);
      run("launchctl", ["unload", plist]); run("launchctl", ["load", plist]);
    } else if (run("systemctl", ["--user", "show-environment"]).status === 0) {
      const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "systemd", "user");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${UNIT}.service`), `[Unit]\nDescription=PKL Recap: ingatkan jurnal\n\n[Service]\nType=oneshot\nExecStart="${node}" "${script}" remind run\n`);
      fs.writeFileSync(path.join(dir, `${UNIT}.timer`), `[Unit]\nDescription=PKL Recap: ingatkan jurnal\n\n[Timer]\nOnCalendar=Mon..Sat ${hh}:${mm}\n\n[Install]\nWantedBy=timers.target\n`);
      run("systemctl", ["--user", "daemon-reload"]);
      const r = run("systemctl", ["--user", "enable", "--now", `${UNIT}.timer`]);
      if (r.status !== 0) throw new PklError(`Gagal mengaktifkan timer: ${r.stderr}`);
    } else if (hasCmd("crontab")) {
      const cur = run("crontab", ["-l"]).stdout || "";
      const line = `${+mm} ${+hh} * * 1-6 "${node}" "${script}" remind run # ${UNIT}`;
      run("crontab", ["-"], { input: cur.split("\n").filter((l) => !l.includes(UNIT) && l).concat(line).join("\n") + "\n" });
    } else throw new PklError("di sistem ini tidak ada systemd (user) maupun cron. Kalau mau, pasang cron (cronie) lalu jalankan: remind install");
    return out(`⏰ Pengingat aktif: Senin–Sabtu ${hh}:${mm}, hanya muncul kalau jurnal hari itu belum diisi.`);
  }
  if (sub === "uninstall") {
    if (IS_WIN) run("schtasks", ["/Delete", "/F", "/TN", "PKL Recap Reminder"]);
    else if (IS_MAC) { const pl = path.join(os.homedir(), "Library", "LaunchAgents", "com.pkl-recap.remind.plist"); run("launchctl", ["unload", pl]); fs.rmSync(pl, { force: true }); }
    else {
      run("systemctl", ["--user", "disable", "--now", `${UNIT}.timer`]);
      const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "systemd", "user");
      for (const x of ["service", "timer"]) fs.rmSync(path.join(dir, `${UNIT}.${x}`), { force: true });
      if (hasCmd("crontab")) {
        const cur = run("crontab", ["-l"]).stdout || "";
        if (cur.includes(UNIT)) run("crontab", ["-"], { input: cur.split("\n").filter((l) => !l.includes(UNIT)).join("\n") });
      }
    }
    if (!args.quiet) out("Pengingat dimatikan.");
    return;
  }
  // status
  out(remindOn() ? "⏰ Pengingat: aktif" : "Pengingat: tidak aktif (aktifkan: remind install --jam 17:00)");
};

function remindOn() {
  if (IS_WIN) return run("schtasks", ["/Query", "/TN", "PKL Recap Reminder"]).status === 0;
  if (IS_MAC) return fs.existsSync(path.join(os.homedir(), "Library", "LaunchAgents", "com.pkl-recap.remind.plist"));
  return run("systemctl", ["--user", "is-enabled", `${UNIT}.timer`]).stdout?.trim() === "enabled" || (run("crontab", ["-l"]).stdout || "").includes(UNIT);
}

// ── cek versi baru (maks sekali sehari, gagal diam-diam) ──
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function latestVersion() {
  if (process.env.PKL_NO_UPDATE_CHECK) return null;
  const cache = readJson("update-check.json", {});
  if (cache.at && Date.now() - cache.at < 864e5) return cache.latest || null;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch("https://registry.npmjs.org/pkl-recap/latest", { signal: ctl.signal });
    clearTimeout(t);
    const latest = r.ok ? (await r.json()).version : null;
    try { writeJson("update-check.json", { at: Date.now(), latest }); } catch {}
    return latest;
  } catch { return null; }
}
async function updateNotice(indent = "  ") {
  const v = await latestVersion();
  if (v && newer(v, VERSION)) return `${indent}${yellow("!")} versi ${bold(v)} tersedia ${dim(`(kamu: ${VERSION})`)} → ${bold("npx pkl-recap@latest update")}`;
  return null;
}

// ── menu pilih satu ──
async function selectMenu(items) {
  const stdin = process.stdin;
  let cur = 0, drawn = 0;
  const render = () => {
    const L = items.map((it, i) => `  ${i === cur ? brand("▸") : " "} ${i === cur ? bold(it.label) : it.label}${it.hint ? "  " + dim(it.hint) : ""}`);
    L.push(dim("  ↑↓ pindah · enter pilih · esc tutup"));
    if (drawn) process.stdout.write(`\x1b[${drawn}A`);
    process.stdout.write("\x1b[J" + L.join("\n") + "\n");
    drawn = physRows(L);
  };
  process.stdout.write("\x1b[?25l");
  render();
  return new Promise((resolve) => {
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    const finish = (v) => { stdin.setRawMode(false); stdin.pause(); stdin.removeListener("data", onKey); process.stdout.write("\x1b[?25h"); resolve(v); };
    const onKey = (k) => {
      if (k === "\x1b[A" || k === "k") cur = (cur - 1 + items.length) % items.length;
      else if (k === "\x1b[B" || k === "j") cur = (cur + 1) % items.length;
      else if (k === "\r" || k === "\n") return finish(items[cur].value);
      else if (k === "\x1b" || k === "q" || k === "\x03") return finish(null);
      render();
    };
    stdin.on("data", onKey);
  });
}

// ── dashboard: `npx pkl-recap` kalau sudah setup ──
C.dashboard = async (args) => {
  const cfg = loadConfig();
  banner();
  const notice = updateNotice("    ");
  const pkl = client();
  let name = cfg.email;
  try { name = (await pkl.createProps()).auth?.user?.name || name; }
  catch (e) { out(`\n  ${red("✖")} ${e.message}`); out(dim("    Ganti akun / password: npx pkl-recap login")); return; }
  const n = await notice;
  if (n) out("\n" + n);
  const where = (cfg.agents?.length ? shortList(cfg.agents.map(agentName), 3) : "") || (skillInstalled() ? "terpasang" : "");
  out(`\n  ${green("✓")} ${bold(name)}  ${where ? dim(`· skill: ${where}`) : yellow("· skill belum dipasang → pilih menu pertama")}\n`);
  try { for (const l of (await calendar(pkl)).lines) out(l); } catch {}
  out("");
  const on = remindOn();
  const choice = await selectMenu([
    { label: "Pasang skill ke agent lain", value: "install" },
    { label: "Perbarui skill", hint: cfg.agents?.length ? `(${shortList(cfg.agents.map(agentName))})` : "", value: "update" },
    { label: `Pengingat harian: ${on ? green("aktif") : dim("nonaktif")}`, hint: on ? "enter untuk matikan" : "enter untuk nyalakan (17:00)", value: "remind" },
    { label: "Ganti akun / password", value: "login" },
    { label: "Hapus akun dari laptop ini", value: "logout" },
    { label: "Tutup", value: null },
  ]);
  if (!choice) return;
  if (choice === "install") return C.install({ ...args, _: ["install"], noBanner: true });
  if (choice === "update") return C.update({ ...args, _: ["update"], noBanner: true });
  if (choice === "login") { out(""); await doLogin({ "ganti-password": true }); return out(`\n ${green("✓")} ${bold("Akun diperbarui.")}`); }
  if (choice === "remind") {
    try { await C.remind({ _: ["remind", on ? "uninstall" : "install"] }); }
    catch (e) { out(`  ${yellow("!")} ${e.message}`); }
    return;
  }
  if (choice === "logout") {
    const a = await ask(`  Yakin hapus akun, password, dan pengingat dari laptop ini? ${dim("[y/N]")} `);
    if (/^y/i.test(a)) return C.logout();
    return out(dim("  Tidak jadi."));
  }
};

C.version = () => out(VERSION);

C.preview = async (args) => {
  if (args.semua) {
    for (const st of Object.keys(WORDMARKS)) { out(`\n${dim(`── ${st} ${"─".repeat(40)}`)}`); banner(st); }
    out(""); return;
  }
  banner();
  step(1, 3, "Akun PKL");
  const pkl = client();
  const props = await pkl.createProps();
  out(`  ${green("✓")} Halo, ${bold(props.auth?.user?.name || pkl.cfg.email)}`);
  out(`  ${green("✓")} Password disimpan di ${secretBackends[pkl.cfg.secret_backend || "file"].label}`);
  out("");
  for (const l of (await calendar(pkl)).lines) out(l);
  step(2, 3, "Pasang skill ke agent");
  out(dim("  (pilihan agent muncul di sini)"));
  step(3, 3, `Pengingat ${dim("(opsional)")}`);
  out(dim("  …"));
  out(`\n ${green("✓")} ${bold("Beres.")} Buka agent-mu lalu bilang ${bold('"recap"')}.\n`);
};

// ───────────────────────── main ─────────────────────────
export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  let cmd = args._[0];
  if (!cmd) {
    const cfg = loadConfig();
    const interactive = process.stdin.isTTY && process.stdout.isTTY;
    cmd = !interactive ? "help" : cfg.email && getPassword(cfg) ? "dashboard" : "setup";
  }
  if (args.help || cmd === "--help" || cmd === "-h") cmd = "help";
  if (args.version || cmd === "-v") cmd = "version";
  const fn = C[cmd];
  if (!fn) { out(`Perintah tidak dikenal: ${cmd}\n`); C.help(); return 2; }
  try {
    await fn(args);
    return 0;
  } catch (e) {
    console.error(`❌ ${e instanceof PklError ? e.message : e.stack || e}`);
    return 1;
  }
}

const invokedDirectly = (() => {
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(SELF); } catch { return false; }
})();
if (invokedDirectly) process.stdout.on("error", (e) => { if (e.code === "EPIPE") process.exit(0); });
if (invokedDirectly) main().then((code) => { if (code) process.exitCode = code; });
