// Mock sederhana situs PKL (Laravel + Inertia) untuk tes. Tidak menyentuh situs asli.
import http from "node:http";
import crypto from "node:crypto";

export function startMock({ email = "541240000@student.smktelkom-pwt.sch.id", password = "rahasia-tes", presensi = [] } = {}) {
  const state = { version: "v1", sessions: new Map(), jurnals: [], nextId: 100, presensi, logins: 0 };

  const page = (component, url, props = {}, sess) => {
    const errors = sess?.errors || {};
    if (sess) sess.errors = {};
    return { component, url, version: state.version, props: { errors, auth: { user: sess?.user || null }, flash: {}, ...props } };
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const cookies = Object.fromEntries((req.headers.cookie || "").split(/;\s*/).filter(Boolean).map((c) => c.split("=")));
    let sid = cookies.mock_session;
    if (!sid || !state.sessions.has(sid)) { sid = crypto.randomUUID(); state.sessions.set(sid, { errors: {} }); }
    const sess = state.sessions.get(sid);
    if (!sess.xsrf) sess.xsrf = crypto.randomBytes(8).toString("hex");
    res.setHeader("Set-Cookie", [`mock_session=${sid}; Path=/; HttpOnly`, `XSRF-TOKEN=${encodeURIComponent(sess.xsrf + "=")}; Path=/`]);

    let body = "";
    for await (const c of req) body += c;
    const json = body ? JSON.parse(body) : {};
    const isInertia = req.headers["x-inertia"] === "true";
    const redirect = (to, code = 302) => { res.writeHead(code, { Location: to }); res.end(); };
    const send = (pg) => {
      if (isInertia) { res.writeHead(200, { "Content-Type": "application/json", "X-Inertia": "true", Vary: "X-Inertia" }); return res.end(JSON.stringify(pg)); }
      const attr = JSON.stringify(pg).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><body><div id="app" data-page="${attr}"></div></body></html>`);
    };

    if (req.method !== "GET" && req.headers["x-xsrf-token"] !== sess.xsrf + "=") { res.writeHead(419); return res.end("CSRF"); }
    if (isInertia && req.method === "GET" && req.headers["x-inertia-version"] !== state.version) {
      res.writeHead(409, { "X-Inertia-Location": url.pathname }); return res.end();
    }

    const p = url.pathname;
    if (p === "/login" && req.method === "GET") return send(page("auth/Login", "/login", {}, sess));
    if (p === "/login" && req.method === "POST") {
      if (json.email === email && json.password === password) { sess.user = { name: "SISWA TES" }; state.logins++; return redirect("/dashboard"); }
      sess.errors = { email: "These credentials do not match our records." };
      return redirect("/login");
    }
    if (!sess.user) return redirect("/login");

    const inRange = (t) => (!url.searchParams.get("tanggal_awal") || t >= url.searchParams.get("tanggal_awal")) &&
      (!url.searchParams.get("tanggal_akhir") || t <= url.searchParams.get("tanggal_akhir"));
    const paginate = (rows) => {
      const per = +url.searchParams.get("per_page") || 10, pg = +url.searchParams.get("page") || 1;
      return { data: rows.slice((pg - 1) * per, pg * per), current_page: pg, last_page: Math.max(1, Math.ceil(rows.length / per)), total: rows.length };
    };

    if (p === "/dashboard") return send(page("Dashboard", p, {}, sess));
    if (p === "/jurnal" && req.method === "GET") {
      const rows = state.jurnals.filter((j) => inRange(j.tanggal)).sort((a, b) => b.tanggal.localeCompare(a.tanggal));
      return send(page("Jurnal/Index", p, { jurnals: paginate(rows) }, sess));
    }
    if (p === "/jurnal/create") return send(page("Jurnal/Create", p, { tahun_ajaran_aktif: { id: 1 }, siswa_pkl: { dudi_id: 5, pembimbing_id: 7 } }, sess));
    if (p === "/jurnal" && req.method === "POST") {
      const miss = ["tanggal", "unit_kerja", "instruktur", "pekerjaan", "dudi_id"].filter((k) => !json[k]);
      if (miss.length) { sess.errors = Object.fromEntries(miss.map((k) => [k, `${k} wajib diisi.`])); return redirect("/jurnal/create"); }
      if (state.jurnals.some((j) => j.tanggal === json.tanggal)) { sess.errors = { tanggal: "Jurnal tanggal ini sudah ada." }; return redirect("/jurnal/create"); }
      state.jurnals.push({ id: state.nextId++, ...json });
      return redirect("/jurnal");
    }
    let m = /^\/jurnal\/(\d+)\/edit$/.exec(p);
    if (m) { const j = state.jurnals.find((x) => x.id === +m[1]); return j ? send(page("Jurnal/Edit", p, { jurnal: j }, sess)) : (res.writeHead(404), res.end()); }
    m = /^\/jurnal\/(\d+)$/.exec(p);
    if (m && req.method === "PUT") {
      const j = state.jurnals.find((x) => x.id === +m[1]);
      if (!j) { res.writeHead(404); return res.end(); }
      Object.assign(j, json);
      return redirect("/jurnal", 303);
    }
    if (p === "/presensi") return send(page("Presensi/Index", p, { presensi: paginate(state.presensi.filter((x) => inRange(x.tanggal))) }, sess));
    res.writeHead(404); res.end();
  });

  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => {
    resolve({ url: `http://127.0.0.1:${server.address().port}`, state, close: () => server.close() });
  }));
}
