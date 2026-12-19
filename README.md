# PKL Recap

Isi **jurnal PKL** ([pkl.smktelkom-pwt.sch.id](https://pkl.smktelkom-pwt.sch.id)) langsung dari agent AI-mu.
Cukup bilang **"recap"**. Agent merangkum apa yang kamu kerjakan hari itu, menampilkan draf, dan mengirimnya setelah kamu bilang "ok".

Jalan di **Claude Code, Codex, OpenCode, Antigravity, Gemini CLI, Cursor, GitHub Copilot**, dan agent lain yang
mendukung [Agent Skills](https://skills.sh). Bisa dipakai di Linux, macOS, dan Windows.

> ⚠️ **Tool tidak resmi.** Tidak dibuat atau didukung sekolah. Isi jurnal tetap tanggung jawabmu: baca drafnya
> sebelum bilang "ok".

## Pasang

Butuh [Node.js](https://nodejs.org) 20 ke atas. Jalankan di terminal (di Windows pakai PowerShell atau Windows Terminal):

```
npx pkl-recap
```

```
╭────────────────────────────────────────────╮
│ PKL RECAP  ·  v0.2.0                       │
│ Jurnal PKL langsung dari agent AI-mu       │
╰────────────────────────────────────────────╯

[1/3] Akun PKL
  NIS: 54124xxxx
  Password: ••••••••
  ✔ Halo, NAMA KAMU
  ✔ Password disimpan di GNOME Keyring / macOS Keychain / Windows DPAPI

[2/3] Pasang skill ke agent
  ↑↓ pindah · spasi centang · a semua · enter lanjut · esc batal
  ▸ [x] Claude Code      terdeteksi
    [x] Codex            terdeteksi  ⚠ setujui izin jaringan saat diminta
    [ ] OpenCode
    …
  ✔ Claude Code
  ✔ Codex

[3/3] Pengingat (opsional)
  Ingatkan jam 17:00 (Sen–Sab) kalau jurnal hari itu belum diisi? [y/N]

🎉 Beres! Buka agent-mu lalu bilang "recap".
```

Setelah itu buka agent-mu dan bilang **"recap"**.

Jalankan `npx pkl-recap` lagi kapan saja untuk membuka **dashboard**: kalender jurnalmu, plus menu pasang/perbarui skill, pengingat, dan ganti akun.

- Pasang ke agent lain: `npx pkl-recap install`
- Perbarui skill: `npx pkl-recap@latest update`
- Tanpa npm (langsung dari GitHub, butuh Git): `npx github:xue-yuki/pkl-recap`

## Yang bisa dilakukan

| Bilang ke agent | Yang terjadi |
|---|---|
| `recap` | Rangkum semua sesi agent hari ini (semua project, Claude Code/Codex/OpenCode) → draf → kirim setelah "ok" |
| `recap kemarin` / `recap tanggal 9` | Sama, untuk tanggal lain |
| `jurnal yang bolong` | Cari hari **hadir** yang belum ada jurnalnya, buatkan drafnya dari riwayat sesi |
| `status jurnal` | Tabel presensi vs jurnal minggu ini + streak |
| `revisi jurnal tanggal 9, tambahin X` | Ubah jurnal lama (draf ditampilkan dulu) |
| `pasang pengingat jurnal` | Notifikasi desktop jam 17:00 (Sen–Sab), **hanya** kalau jurnal hari itu belum diisi |

Recap lebih dari sekali di hari yang sama → isinya **ditambahkan** ke jurnal hari itu, tidak membuat entri dobel.

Agent juga otomatis:
- meniru gaya tulisan dari jurnal-jurnal terakhirmu,
- memilih Unit Kerja yang cocok,
- memberi tahu kalau draf terlalu pendek atau terlalu umum,
- **menyensor password, token, dan IP** dari riwayat sesi,
- mengabaikan kegiatan di luar PKL (game, tugas lain, dll.),
- **tidak mengarang**: kalau riwayatnya kosong, agent akan bertanya.

## Keamanan

- **Password diketik di terminal, bukan di chat agent**, jadi tidak tersimpan di riwayat percakapan AI.
- Password disimpan di **penyimpanan rahasia bawaan OS**: GNOME Keyring/KWallet (Linux), Keychain (macOS),
  atau DPAPI (Windows, terenkripsi dengan akun Windows-mu). Kalau tidak ada, disimpan di file
  `~/.config/pkl-recap/` yang hanya bisa dibaca akunmu.
- Agent **tidak pernah melihat password**. Agent hanya menjalankan skrip, dan skrip yang mengambil password sendiri.
- Password **hanya dikirim ke situs PKL** lewat HTTPS. Tidak ada server lain dan tidak ada analytics. Semua kodenya
  ada di [`skills/pkl-recap/scripts/pkl.mjs`](skills/pkl-recap/scripts/pkl.mjs), silakan dicek.
- Jurnal **tidak pernah dikirim tanpa persetujuanmu**, dan draf yang berisi data rahasia ditolak.
- **Presensi tidak diotomasi.** Presensi memakai GPS dan harus kamu lakukan sendiri.

> 🔑 **Masih pakai password default dari sekolah? Segera ganti.** Kalau semua akun memakai password yang sama,
> siapa pun yang tahu NIS-mu bisa masuk ke akunmu.

Hapus semua data dari laptop (password, sesi, pengingat): `npx pkl-recap logout`

## Perintah manual

```
npx pkl-recap              # dashboard (setup kalau belum)
npx pkl-recap setup        # setup ulang dari awal
npx pkl-recap login        # ganti akun / password
npx pkl-recap install      # pasang skill ke agent (pilih dari daftar)
npx pkl-recap update       # perbarui skill
npx pkl-recap check        # tes login
npx pkl-recap status       # presensi vs jurnal minggu ini
npx pkl-recap bolong       # hari hadir tanpa jurnal
npx pkl-recap remind install --jam 17:00
npx pkl-recap logout
npx pkl-recap --help
```

## Masalah umum

| Pesan | Solusi |
|---|---|
| `Belum setup` | Jalankan `npx pkl-recap` di terminal |
| `Login gagal` | Password berubah? Jalankan `npx pkl-recap login` |
| `Diblokir Cloudflare` | Jaringanmu ditolak situs PKL. Coba WiFi lain atau hotspot HP |
| `EPERM` / `EAI_AGAIN` / "diblokir SANDBOX agent" (Codex) | Sandbox agent memblokir internet, bukan jaringanmu. Setujui saat agent minta izin jaringan, atau tambahkan `[sandbox_workspace_write]` `network_access = true` di `~/.codex/config.toml` |
| Git Bash tidak bisa mengetik password | Pakai PowerShell/CMD, atau `winpty npx pkl-recap` |

## Pengembangan

```
node test/run.mjs     # tes end-to-end terhadap mock server (tidak menyentuh situs asli)
```

CI menjalankan tes di Linux, macOS, dan Windows (Node 20 & 22).

Lisensi MIT.
