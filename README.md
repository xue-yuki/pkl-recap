# PKL Recap

Isi **jurnal PKL** ([pkl.smktelkom-pwt.sch.id](https://pkl.smktelkom-pwt.sch.id)) langsung dari agent AI-mu.
Cukup bilang **"recap"**. Agent merangkum apa yang kamu kerjakan hari itu, menampilkan draf, dan mengirimnya setelah kamu bilang "ok".

Jalan di **Claude Code, Codex, OpenCode, Antigravity, Gemini CLI, Cursor, GitHub Copilot**, dan agent lain yang
mendukung [Agent Skills](https://skills.sh). Bisa dipakai di Linux, macOS, dan Windows.

> ⚠️ **Tool tidak resmi.** Tidak dibuat atau didukung sekolah. Isi jurnal tetap tanggung jawabmu: baca drafnya
> sebelum bilang "ok".

## Pasang

Butuh [Node.js](https://nodejs.org) 20 ke atas dan [Git](https://git-scm.com). Jalankan di terminal (di Windows pakai PowerShell atau Windows Terminal):

```
npx github:xue-yuki/pkl-recap
```

```
🎓 PKL Recap — setup akun
NIS      : 54124xxxx
Password : ••••••••
⏳ Mengecek login... ✅ Halo, NAMA KAMU
🔐 Password disimpan di: GNOME Keyring / macOS Keychain / Windows DPAPI
⏰ Mau pengingat jam 17:00 kalau jurnal belum diisi? [y/N]
🧩 Memasang skill ke agent-mu (pilih agent dari daftar)...
```

Setelah itu buka agent-mu dan bilang **"recap"**.

Sudah setup dan cuma mau memasang skill ke agent lain? `npx skills add xue-yuki/pkl-recap`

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

Hapus semua data dari laptop (password, sesi, pengingat): `npx github:xue-yuki/pkl-recap logout`

## Perintah manual

```
npx github:xue-yuki/pkl-recap login        # ganti akun / password
npx github:xue-yuki/pkl-recap check        # tes login
npx github:xue-yuki/pkl-recap status       # presensi vs jurnal minggu ini
npx github:xue-yuki/pkl-recap bolong       # hari hadir tanpa jurnal
npx github:xue-yuki/pkl-recap remind install --jam 17:00
npx github:xue-yuki/pkl-recap logout
npx github:xue-yuki/pkl-recap --help
```

## Masalah umum

| Pesan | Solusi |
|---|---|
| `Belum setup` | Jalankan `npx github:xue-yuki/pkl-recap` di terminal |
| `Login gagal` | Password berubah? Jalankan `npx github:xue-yuki/pkl-recap login` |
| `Diblokir Cloudflare` | Jaringanmu ditolak situs PKL. Coba WiFi lain atau hotspot HP |
| `EPERM` / `EAI_AGAIN` / "diblokir SANDBOX agent" (Codex) | Sandbox agent memblokir internet, bukan jaringanmu. Setujui saat agent minta izin jaringan, atau tambahkan `[sandbox_workspace_write]` `network_access = true` di `~/.codex/config.toml` |
| Git Bash tidak bisa mengetik password | Pakai PowerShell/CMD, atau `winpty npx github:xue-yuki/pkl-recap` |

## Pengembangan

```
node test/run.mjs     # tes end-to-end terhadap mock server (tidak menyentuh situs asli)
```

CI menjalankan tes di Linux, macOS, dan Windows (Node 20 & 22).

Lisensi MIT.
