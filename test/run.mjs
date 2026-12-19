// Tes end-to-end pkl.mjs terhadap mock server. Jalankan: node test/run.mjs
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startMock } from "./mock-server.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, "skills", "pkl-recap", "scripts", "pkl.mjs");
const lib = await import(new URL(`file://${CLI.replace(/\\/g, "/").replace(/^([A-Za-z]):/, "/$1:")}`).href);

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const today = ymd(new Date());

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pkl-recap-test-"));
const home = path.join(tmp, "home");
const NIS = "541240000", PW = "rahasia-tes";
const mock = await startMock({
  presensi: [day(-3), day(-2), day(-1)].map((t, i) => ({ id: i + 1, tanggal: t, status: "hadir", jam_masuk: "08:00:00", jam_pulang: "16:00:00" }))
    .concat([{ id: 9, tanggal: day(-4), status: "izin" }]),
});

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`✓ ${name}`); }
  catch (e) { failed++; console.log(`✗ ${name}\n   ${String(e.stack || e).split("\n").slice(0, 4).join("\n   ")}`); }
}

function cli(args, { env = {}, input } = {}) {
  return new Promise((resolve) => {
    const child = execFile(process.execPath, [CLI, ...args], {
      env: { ...process.env, PKL_NO_UPDATE_CHECK: "1", PKL_BASE_URL: mock.url, PKL_RECAP_HOME: home, PKL_SECRET_BACKEND: process.env.TEST_BACKEND || "file",
        CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), CODEX_HOME: path.join(tmp, "codex"), XDG_DATA_HOME: path.join(tmp, "data"), ...env },
      timeout: 60000,
    }, (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, out: stdout + stderr }));
    if (input !== undefined) child.stdin.end(input); else child.stdin.end();
  });
}
const draft = (obj) => { const f = path.join(tmp, `draf-${Math.random().toString(36).slice(2)}.json`); fs.writeFileSync(f, JSON.stringify(obj)); return f; };

// ── unit ──
await test("redact menyensor password, token, IP", () => {
  assert.equal(lib.redact("pw nya contohsandi aja"), "pw: [DISENSOR] aja");
  assert.equal(lib.redact("admin pw:Contoh123x"), "admin pw: [DISENSOR]");
  assert.equal(lib.redact("ip 10.20.30.40 ok"), "ip [IP] ok");
  assert.equal(lib.redact("ghp_abcdefghijklmnopqrstuvwxyz123456"), "[TOKEN]");
  assert.equal(lib.redact("demo.abc123def456789abc"), "[TOKEN]");
  assert.equal(lib.redact("ssh user:hunter2@host.com"), "ssh user:[DISENSOR]@host.com");
  assert.equal(lib.redact("jam 10:30 rapat di kantor 2026-12-16"), "jam 10:30 rapat di kantor 2026-12-16");
});
await test("physRows menghitung baris terlipat (regresi menu dobel)", () => {
  const w = process.stdout.columns || 80;
  assert.equal(lib.physRows(["pendek", "x".repeat(w * 2 + 1), "\x1b[2m" + "y".repeat(w) + "\x1b[0m"]), 1 + 3 + 1);
});
await test("toHtml / joinHtml / htmlToText", () => {
  assert.equal(lib.toHtml("a & b\n\nc"), "<p>a &amp; b</p><p>c</p>");
  assert.equal(lib.joinHtml("<p>lama</p>", "baru"), "<p>lama</p><p>baru</p>");
  assert.equal(lib.joinHtml("<p>lama</p><p>baru</p>", "baru"), "<p>lama</p><p>baru</p>");
  assert.equal(lib.htmlToText("<p>a &amp; b</p><p>c<br>d</p>"), "a & b\n\nc\nd");
});

// ── e2e ──
await test("belum setup → pesan jelas", async () => {
  const r = await cli(["check"]);
  assert.equal(r.code, 1); assert.match(r.out, /Belum setup/);
});
await test("login salah → gagal, tidak tersimpan", async () => {
  const r = await cli(["login"], { env: { PKL_NIS: NIS, PKL_PASSWORD: "salah" } });
  assert.equal(r.code, 1); assert.match(r.out, /Login gagal/);
  assert.ok(!fs.existsSync(path.join(home, "config.json")));
});
await test("login benar → config + secret tersimpan", async () => {
  const r = await cli(["login"], { env: { PKL_NIS: NIS, PKL_PASSWORD: PW } });
  assert.equal(r.code, 0, r.out); assert.match(r.out, /Halo, SISWA TES/);
  const cfg = JSON.parse(fs.readFileSync(path.join(home, "config.json"), "utf8"));
  assert.equal(cfg.email, `${NIS}@student.smktelkom-pwt.sch.id`);
  assert.ok(!JSON.stringify(cfg).includes(PW), "password tidak boleh ada di config.json");
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(home, "config.json")).mode & 0o777, 0o600);
});
await test("setup tanpa keyring & tanpa systemd/cron → tetap selesai (regresi)", async () => {
  if (process.platform !== "linux") return;
  const bin = path.join(tmp, "emptybin"); fs.mkdirSync(bin, { recursive: true });
  try { fs.symlinkSync(process.execPath, path.join(bin, "node")); } catch {}
  const h2 = path.join(tmp, "home-setup");
  const r = await cli(["setup", "--remind", "--no-skill"], { env: { PATH: bin, HOME: path.join(tmp, "fakehome"), PKL_RECAP_HOME: h2,
    PKL_SECRET_BACKEND: "secret-tool", PKL_NIS: NIS, PKL_PASSWORD: PW } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Pengingat tidak bisa dipasang/);
  assert.match(r.out, /Beres/);
  assert.ok(fs.existsSync(path.join(h2, "secret.json")));
});
await test("check (password dibaca dari penyimpanan, bukan env)", async () => {
  const r = await cli(["check"]);
  assert.equal(r.code, 0, r.out); assert.match(r.out, /belum ada/);
});
await test("submit baru", async () => {
  const r = await cli(["submit", "--file", draft({ tanggal: day(-1), unit_kerja: "Pengembangan Web", instruktur: "Kak Tes", pekerjaan: "Hari ini saya membuat fitur A.", catatan: "Sudah diuji." })]);
  assert.equal(r.code, 0, r.out); assert.match(r.out, /✅/);
  assert.equal(mock.state.jurnals.length, 1);
  assert.equal(mock.state.jurnals[0].pekerjaan, "<p>Hari ini saya membuat fitur A.</p>");
});
await test("submit kedua di tanggal sama → ditambahkan, bukan dobel", async () => {
  const r = await cli(["submit", "--file", draft({ tanggal: day(-1), pekerjaan: "Selain itu, saya memperbaiki bug B.", catatan: "Bug B beres." })]);
  assert.equal(r.code, 0, r.out);
  assert.equal(mock.state.jurnals.length, 1);
  assert.equal(mock.state.jurnals[0].pekerjaan, "<p>Hari ini saya membuat fitur A.</p><p>Selain itu, saya memperbaiki bug B.</p>");
  assert.equal(mock.state.jurnals[0].instruktur, "Kak Tes");
  assert.match(mock.state.jurnals[0].catatan, /Sudah diuji\.\n\nBug B beres\./);
});
await test("submit --mode replace", async () => {
  const r = await cli(["submit", "--mode", "replace", "--file", draft({ tanggal: day(-1), pekerjaan: "Versi baru.", catatan: "" })]);
  assert.equal(r.code, 0, r.out);
  assert.equal(mock.state.jurnals[0].pekerjaan, "<p>Versi baru.</p>");
});
await test("submit --dry-run tidak mengirim", async () => {
  const r = await cli(["submit", "--dry-run", "--file", draft({ tanggal: day(-2), pekerjaan: "Tes dry run." })]);
  assert.equal(r.code, 0, r.out); assert.match(r.out, /dry-run/);
  assert.equal(mock.state.jurnals.length, 1);
});
await test("submit menolak data rahasia & tanggal masa depan", async () => {
  let r = await cli(["submit", "--file", draft({ tanggal: day(-2), pekerjaan: "Setup NVR password: abc12345 di 10.0.0.5" })]);
  assert.equal(r.code, 1); assert.match(r.out, /data rahasia/);
  r = await cli(["submit", "--file", draft({ tanggal: day(3), pekerjaan: "x" })]);
  assert.equal(r.code, 1); assert.match(r.out, /masa depan/);
  assert.equal(mock.state.jurnals.length, 1);
});
await test("check menyebut hari lain yang bolong (untuk ditawarkan agent)", async () => {
  const r = await cli(["check"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /BELUM ada jurnalnya \(2\)/);
  assert.match(r.out, /tawarkan/);
});
await test("bolong: hadir tanpa jurnal (izin diabaikan)", async () => {
  const r = await cli(["bolong", "--json"]);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(JSON.parse(r.out.trim().split("\n").pop()), [day(-3), day(-2)]);
});
await test("status jalan", async () => {
  const r = await cli(["status", "--dari", day(-4), "--sampai", today]);
  assert.equal(r.code, 0, r.out); assert.match(r.out, /Streak/);
});
await test("show --terakhir", async () => {
  const r = await cli(["show", "--terakhir", "3"]);
  assert.equal(r.code, 0, r.out); assert.match(r.out, /Versi baru\./);
});
await test("sesi server hilang → login ulang otomatis", async () => {
  mock.state.sessions.clear();
  const before = mock.state.logins;
  const r = await cli(["check"]);
  assert.equal(r.code, 0, r.out);
  assert.equal(mock.state.logins, before + 1);
});
await test("folder config read-only (sandbox agent) → tidak crash", async () => {
  if (process.platform === "win32" || process.getuid?.() === 0) return;
  fs.chmodSync(home, 0o500);
  try {
    mock.state.sessions.clear(); // paksa login ulang, sesi baru tidak bisa disimpan
    const r = await cli(["check"]);
    assert.equal(r.code, 0, r.out); assert.match(r.out, /Login OK/);
  } finally { fs.chmodSync(home, 0o700); }
});
await test("versi Inertia berubah (409) → tetap jalan", async () => {
  mock.state.version = "v2";
  const r = await cli(["check"]);
  assert.equal(r.code, 0, r.out);
});
await test("sesi: baca riwayat Claude Code + Codex, dengan sensor", async () => {
  const t = new Date(); t.setHours(10, 0, 0, 0);
  const iso = t.toISOString();
  const cdir = path.join(tmp, "claude", "projects", "-home-x-proj");
  fs.mkdirSync(cdir, { recursive: true });
  fs.writeFileSync(path.join(cdir, "s1.jsonl"), [
    { type: "user", timestamp: iso, cwd: "/home/x/proj-kasir", message: { content: "bikin fitur kasir dong, pw nya rahasia99" } },
    { type: "user", timestamp: iso, cwd: "/home/x/proj-kasir", message: { content: "<task-notification>noise</task-notification>" } },
    { type: "assistant", timestamp: iso, cwd: "/home/x/proj-kasir", message: { content: [{ type: "text", text: "Fitur kasir selesai, semua tes lulus." }] } },
  ].map((x) => JSON.stringify(x)).join("\n"));
  const xdir = path.join(tmp, "codex", "sessions", "2026", "01", "01");
  fs.mkdirSync(xdir, { recursive: true });
  fs.writeFileSync(path.join(xdir, "rollout-1.jsonl"), [
    { type: "session_meta", timestamp: iso, payload: { cwd: "/srv/web-sekolah" } },
    { type: "response_item", timestamp: iso, payload: { type: "message", role: "user", content: [{ type: "input_text", text: "perbaiki layout navbar" }] } },
    { type: "response_item", timestamp: iso, payload: { type: "message", role: "user", content: [{ type: "input_text", text: "# AGENTS.md instructions\nbla" }] } },
  ].map((x) => JSON.stringify(x)).join("\n"));
  const r = await cli(["sesi"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[claude\] .*proj-kasir: bikin fitur kasir dong, pw: \[DISENSOR\]/);
  assert.match(r.out, /\[codex\] .*web-sekolah: perbaiki layout navbar/);
  assert.match(r.out, /ringkasan akhir \[claude\].*Fitur kasir selesai/);
  assert.doesNotMatch(r.out, /rahasia99|task-notification|AGENTS\.md/);
});
await test("install --agent codex → skill benar-benar terpasang", async () => {
  const fh = path.join(tmp, "insthome"); fs.mkdirSync(fh, { recursive: true });
  const r = await cli(["install", "--agent", "codex"], { env: { HOME: fh, USERPROFILE: fh, PKL_SKILL_SOURCE: ROOT } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /✔ Codex/);
  assert.ok(fs.existsSync(path.join(fh, ".agents", "skills", "pkl-recap", "SKILL.md")), r.out);
});
await test("install tanpa pilihan agent (dibatalkan) → tidak bilang sukses", async () => {
  const fh = path.join(tmp, "insthome2"); fs.mkdirSync(fh, { recursive: true });
  const none = path.join(fh, "tidak-ada");
  const r = await cli(["install"], { env: { HOME: fh, USERPROFILE: fh, PKL_SKILL_SOURCE: ROOT,
    CLAUDE_CONFIG_DIR: none, CODEX_HOME: none, XDG_CONFIG_HOME: none } });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Dibatalkan/);
  assert.doesNotMatch(r.out, /Beres/);
});
await test("logout menghapus semua", async () => {
  const r = await cli(["logout"]);
  assert.equal(r.code, 0, r.out);
  for (const f of ["config.json", "secret.json", "secret.dpapi.json", "session.json"]) assert.ok(!fs.existsSync(path.join(home, f)), f);
});

mock.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} lulus, ${failed} gagal`);
process.exit(failed ? 1 : 0);
