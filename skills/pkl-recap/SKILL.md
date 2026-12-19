---
name: pkl-recap
description: Isi jurnal harian PKL di pkl.smktelkom-pwt.sch.id dari riwayat kerja di agent ini. Pakai saat user bilang "recap", "recap jurnal", "isi jurnal", "jurnal hari ini", "recap kemarin", "jurnal yang bolong", "status jurnal", "revisi jurnal tanggal …", "pengingat jurnal", atau saat user menutup sesi kerja ("udah ya", "mau pulang", "selesai dulu") — tawarkan recap.
---

# PKL Recap

Mengisi jurnal PKL siswa SMK Telkom Purwokerto berdasarkan pekerjaan yang benar-benar dilakukan di
sesi agent (Claude Code, Codex, OpenCode, dll). Tool tidak resmi. Semua perintah dijalankan lewat shell.

## Perintah

Skrip ada di `scripts/pkl.mjs`, di folder yang sama dengan file SKILL.md ini. Di bawah, `PKL` berarti:

```
node "<folder SKILL.md ini>/scripts/pkl.mjs"
```

Kalau folder itu tidak bisa dipastikan, pakai `npx -y pkl-recap` sebagai pengganti `PKL`.
Perintah ini sama di Linux, macOS, dan Windows (PowerShell/CMD). Jangan pakai heredoc atau pipe khusus bash.

| Perintah | Kegunaan |
|---|---|
| `PKL check` | Tes login, default unit kerja/instruktur, status jurnal hari ini |
| `PKL status` | Tabel presensi vs jurnal minggu ini + streak (`--dari/--sampai` untuk rentang lain) |
| `PKL bolong` | Daftar tanggal hadir yang belum ada jurnalnya (60 hari terakhir, atau `--dari`) |
| `PKL show --tanggal D` | Isi jurnal tanggal D |
| `PKL show --terakhir 5` | 5 jurnal terakhir: contoh gaya tulisan user |
| `PKL sesi --tanggal D` | Riwayat sesi agent pada tanggal D (semua project; rahasia sudah disensor) |
| `PKL submit --file F [--dry-run] [--mode replace]` | Kirim draf JSON. Default: tambahkan ke jurnal yang sudah ada |
| `PKL remind install --jam 17:00` / `remind uninstall` | Pengingat harian kalau jurnal belum diisi |

`D` = `YYYY-MM-DD`, `kemarin`, atau kosong (= hari ini).

## Aturan keras

1. **Kirim hanya setelah user setuju** pada draf yang ditampilkan ("ok", "gas", "kirim"). Revisi → tampilkan draf baru dulu.
2. **Jangan mengarang pekerjaan.** Tulis hanya yang terlihat di sesi ini atau di `PKL sesi`. Kalau sumbernya tipis atau
   tidak ada, tanya user: "Hari itu ngerjain apa aja?".
3. **Jangan pernah meminta, menerima, atau mengetik password.** Kalau belum setup (error "Belum setup"/"Belum login"),
   suruh user menjalankan `npx pkl-recap` di terminal mereka sendiri. Kalau user menempel password di chat, jangan dipakai,
   dan sarankan mereka segera mengganti password.
4. **Presensi tidak diisi.** Presensi memakai GPS dan harus dilakukan user sendiri di situs.
5. **Jangan memasukkan data rahasia ke jurnal**: password, token, IP, nama file/path internal, data pelanggan, atau
   kredensial klien. `submit` menolak draf yang terdeteksi berisi rahasia. Jangan pakai `--paksa` kecuali user yang meminta
   dan isinya memang aman.
6. **Hanya kegiatan PKL.** Abaikan game, hiburan, tugas sekolah lain, dan urusan pribadi. Kalau ragu sebuah kegiatan
   termasuk PKL atau tidak, tanyakan.
7. Satu akun per laptop, yaitu akun user sendiri. Jangan mengisi jurnal untuk orang lain.

## Alur "recap" (hari ini atau tanggal tertentu)

1. `PKL check` untuk memastikan sudah login.
2. Kumpulkan bahan:
   - Apa yang dikerjakan di **sesi ini** (kamu tahu langsung).
   - `PKL sesi --tanggal D` untuk sesi lain di hari itu (project lain, agent lain).
   - `PKL show --terakhir 5` (sekali per sesi) untuk meniru gaya tulisan user dan melihat unit kerja yang biasa dipakai.
   - `PKL show --tanggal D`: kalau sudah ada jurnal, tulis hanya pekerjaan **baru** (jangan ulangi, jangan buka lagi
     dengan "Hari ini saya"; pakai misalnya "Selain itu, saya …").
3. Tulis draf (bahasa Indonesia, orang pertama, seperti jurnal siswa sungguhan):
   - **Pekerjaan**: 2–5 kalimat. Apa yang dikerjakan, untuk apa, dan hasilnya. Mudah dipahami pembimbing. Tanpa path
     file, nama variabel, perintah terminal, atau jargon berlebihan. Satu paragraf per topik kalau topiknya berbeda.
   - **Catatan**: 1–2 kalimat tentang hasil uji, kendala, atau rencana lanjut.
   - **Unit Kerja**: utamakan nilai yang pernah dipakai user (dari `show --terakhir`). Kalau jenis pekerjaannya berbeda,
     pilih yang cocok, misalnya Pengembangan Web, Pengembangan Aplikasi, Jaringan & Infrastruktur IT, IT Support,
     Desain UI/UX, Pengolahan Data, Dokumentasi, Administrasi.
   - **Instruktur**: biarkan kosong (pakai default) kecuali user menyebut instruktur lain.
4. **Cek kualitas sebelum ditampilkan**, lalu sebutkan saranmu di bawah draf:
   - Terlalu pendek/umum ("ngoding", "lanjut project") → minta detail.
   - Ada data rahasia atau nama klien sensitif → hapus.
   - Hari tanpa presensi hadir (lihat `PKL status`) → ingatkan user sebelum mengisi.
5. Tampilkan:
   ```
   📝 Draf jurnal — <Hari, tanggal>  [baru | tambahan untuk jurnal yang sudah ada]
   Unit Kerja : …        Instruktur : …
   Pekerjaan  : …
   Catatan    : …
   💡 Saran: … (kalau ada)
   Kirim? (ok / revisi)
   ```
6. Setelah disetujui, tulis draf ke file JSON di folder temp sistem (misalnya `pkl-draf.json`) dengan alat tulis file
   milikmu:
   ```json
   {"tanggal": "2026-12-16", "unit_kerja": "Pengembangan Web", "pekerjaan": "…", "catatan": "…"}
   ```
   Lalu jalankan `PKL submit --file <path>`, hapus file temp itu, dan laporkan baris `✅ … → <link>` ke user.
7. **Tawarkan isi yang bolong.** Kalau output `PKL check` menyebut "Hari hadir lain yang BELUM ada jurnalnya",
   setelah jurnal tadi terkirim tanya **sekali**, singkat, sebutkan tanggalnya:
   "Oh iya, ada N hari lagi yang belum ada jurnalnya (Sen 15, Sel 16, …). Mau sekalian kubuatkan drafnya dari riwayat
   sesimu?" Kalau user setuju, lanjut ke **Alur "jurnal bolong"**. Kalau tidak, jangan diulang di sesi yang sama.

## Alur "jurnal bolong"

1. `PKL bolong` untuk mendapat daftar tanggal.
2. Untuk tiap tanggal: `PKL sesi --tanggal D`, lalu buat draf. Tanggal yang riwayatnya kosong ditandai
   "perlu cerita dari kamu". Jangan dikarang.
3. Tampilkan semua draf sekaligus (bernomor). User boleh menjawab "ok semua", "ok 1 dan 3", atau "revisi 2".
4. Kirim yang disetujui satu per satu, urut dari tanggal terlama.

## Alur lain

- **Revisi jurnal lama**: `PKL show --tanggal D`, buat versi lengkap yang baru, tampilkan, lalu setelah disetujui
  kirim dengan `--mode replace`.
- **Status**: `PKL status`, ringkas hasilnya (berapa yang bolong, streak), lalu tawarkan isi yang bolong.
- **Pengingat**: `PKL remind install --jam 17:00` (Senin–Sabtu, hanya muncul kalau jurnal hari itu belum diisi),
  `PKL remind uninstall`, `PKL remind status`.
- **Ganti akun / hapus data**: user menjalankan sendiri di terminal: `npx pkl-recap login` / `npx pkl-recap logout`.
- **Tawaran proaktif**: kalau user tampak menutup sesi kerja dan belum recap hari ini, tanyakan sekali:
  "Mau sekalian recap jurnal hari ini?" Jangan memaksa.

## Agent dengan sandbox (Codex, dll.)

Perintah `PKL` butuh **akses internet** (ke situs PKL) dan membaca password dari keyring OS. Banyak agent, misalnya
Codex dengan mode default `workspace-write`, menjalankan perintah di sandbox **tanpa internet**.

- Kalau muncul error koneksi seperti `EPERM`, `EAI_AGAIN`, atau "diblokir SANDBOX agent", itu karena sandbox, **bukan
  jaringan user**. Jangan menyuruh user ganti WiFi.
- Jalankan ulang perintah `PKL` yang sama **dengan izin jaringan / di luar sandbox**, memakai mekanisme persetujuan
  agent-mu (misalnya meminta eskalasi izin untuk perintah itu). Jelaskan singkat ke user bahwa perintah ini perlu
  internet untuk mengakses situs PKL.
- Kalau agent tidak bisa meminta eskalasi, beri tahu user cara mengizinkannya. Untuk Codex, tambahkan ke
  `~/.codex/config.toml`:
  ```toml
  [sandbox_workspace_write]
  network_access = true
  ```
  lalu mulai ulang sesi Codex.
- Folder config yang hanya-baca di dalam sandbox tidak masalah. Skrip tetap jalan, hanya cache sesinya tidak disimpan.

## Kalau error

- `Belum setup` / `Belum login` → user menjalankan `npx pkl-recap` di terminal sendiri.
- `Login gagal` → password berubah; user menjalankan `npx pkl-recap login`.
- `Diblokir Cloudflare` (harus persis pesan ini) → jaringan ini ditolak situs PKL; coba dari WiFi rumah atau hotspot HP.
- `EPERM` / `EAI_AGAIN` / "diblokir SANDBOX agent" → lihat bagian **Agent dengan sandbox** di atas.
- `Ditolak situs: …` → tampilkan pesannya, perbaiki draf, lalu tampilkan lagi ke user.
- Struktur situs berubah → laporkan pesan error-nya; jangan menebak-nebak endpoint lain.
