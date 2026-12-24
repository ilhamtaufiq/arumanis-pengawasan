<img src="public/arumanis.png" alt="arumanis" width="72" />

# arumanis Pengawasan

Panel pengawas lapangan untuk pekerjaan air minum dan sanitasi Kabupaten Cianjur. Aplikasi berjalan di domain sendiri, dengan login mandiri memakai akun APIAMIS dan SSO dari portal arumanis. Data dan otorisasi tetap di APIAMIS; panel hanya menampilkan pekerjaan yang ditugaskan ke akun pengawas yang masuk.

- Produksi: [pengawasan.arumanis.cianjur.space](https://pengawasan.arumanis.cianjur.space)
- Panduan pengguna: [USER_GUIDE.md](USER_GUIDE.md)
- Aplikasi mobile: [apps/mobile/README.md](apps/mobile/README.md)

## Fitur

- **Dashboard** — ringkasan pekerjaan yang diawasi akun yang masuk.
- **Pekerjaan** — daftar pekerjaan (tabel) dan halaman detail dengan tab Penerima, Foto, Berkas, Progress, Addendum, dan Tiket. Foto progres memakai slot 0% / 25% / 50% / 75% / 100% per output.
- **Tiket** — daftar dan pembuatan tiket per pekerjaan.
- **Notifikasi** — pemberitahuan untuk akun pengawas, termasuk pembaruan realtime bila konfigurasi Reverb diisi.
- **Panduan** — panduan penggunaan di dalam aplikasi (`/panduan`).
- **Profil** — data akun pengawas yang masuk.
- **Navigasi ponsel** — bottom-nav berisi Dashboard, Pekerjaan, dan Profil.
- **Mobile** — aplikasi Expo di `apps/mobile` yang memakai paket bersama yang sama (`packages/shared`, `packages/api-client`).

Rute web: `/` (dashboard), `/pekerjaan`, `/pekerjaan/:pekerjaanId`, `/tiket`, `/notifikasi`, `/panduan`, `/profile`, dan `/login`.

## Arsitektur

```text
Browser (SPA React)
  │  request langsung, credentials: include
  ▼
APIAMIS ── cookie sesi httpOnly, data, RBAC, aturan assignment

Cloudflare Worker (worker.ts + server/app.ts)
  ├── aset statis hasil build (binding ASSETS, fallback SPA)
  ├── GET /health
  └── GET /oauth-callback (redirect ke halaman login)
```

- Browser memanggil APIAMIS langsung lewat `VITE_APIAMIS_BASE_URL`; tidak ada proxy API/BFF di repo ini.
- Token sesi tidak disimpan di `localStorage` web. Cookie sesi diterbitkan APIAMIS.
- Login tersedia dua jalur: formulir email/kata sandi akun APIAMIS di panel ini, dan SSO dari portal arumanis.
- Untuk menjalankan server statis lokal tanpa Cloudflare, `server/index.ts` (Bun) melayani `dist/` dan endpoint yang sama.

## Stack

| Bagian | Teknologi |
| --- | --- |
| Runtime dan package manager | Bun (workspaces: `packages/*`, `apps/*`) |
| Web | React 18.3, TypeScript 5.5, Vite 5.4, React Router 6.26 |
| Data dan validasi | TanStack Query 5.59, Zod 3.23 |
| Peta dan grafik | Leaflet 1.9, Recharts 2.12 |
| Server/worker | Hono 4.5, Cloudflare Workers (Wrangler via `bunx`) |
| Mobile | Expo 52, React Native 0.76, Expo Router 4 |

Versi di atas mengikuti `package.json` (dan `apps/mobile/package.json` untuk mobile).

## Prasyarat

- Bun
- Git
- APIAMIS yang dapat diakses dari browser (lokal atau produksi), dengan CORS mengizinkan origin panel ini
- Akun APIAMIS dengan peran pengawas untuk masuk ke panel

## Menjalankan lokal

```bash
git clone https://github.com/ilhamtaufiq/arumanis-pengawasan.git
cd arumanis-pengawasan
bun install
cp .env.example .env
```

Isi `.env` (lihat bagian Variabel lingkungan). Untuk pengembangan di root domain lokal, set `APP_PUBLIC_BASE_PATH=/` dan arahkan `VITE_APIAMIS_BASE_URL` ke APIAMIS yang dipakai. Lalu:

```bash
bun run dev
```

`bun run dev` menjalankan Vite di `http://localhost:3000` dan server Bun pendamping di port 3001 (untuk `/health`, diproksi Vite).

Skrip lain di `package.json`:

| Perintah | Fungsi |
| --- | --- |
| `bun run dev:client` | Vite saja, port 3000 |
| `bun run dev:server` | Server Bun dengan watch |
| `bun run build` | Build produksi ke `dist/` |
| `bun run build:cf` | Build untuk Cloudflare (base `/`, URL produksi) |
| `bun run preview` | Pratinjau hasil build, port 3000 |
| `bun run start` | Jalankan server Bun (`server/index.ts`) |
| `bun run worker:dev` | Worker lokal via Wrangler |
| `bun run worker:deploy` | Build Cloudflare lalu `wrangler deploy` |
| `bun run typecheck` | Pemeriksaan TypeScript (`tsc --noEmit`) |
| `bun test` | Test unit Bun di `tests/` |
| `bun run mobile` | Expo dev untuk `apps/mobile` |
| `bun run mobile:web` | Aplikasi mobile di browser |
| `bun run mobile:typecheck` | Pemeriksaan TypeScript mobile |
| `bun run mobile:build-android` | Build Android (`scripts/build-android.sh`) |

## Variabel lingkungan

Nama variabel saja; nilai diisi per lingkungan. Contoh awal ada di `.env.example`.

| Variabel | Waktu | Keterangan |
| --- | --- | --- |
| `VITE_APIAMIS_BASE_URL` | build | Base URL APIAMIS yang dipanggil browser. Wajib. |
| `VITE_MAIN_APP_URL` | build | URL portal arumanis untuk tautan dan SSO. |
| `APP_PUBLIC_BASE_PATH` | build dan runtime | Base path publik aplikasi. Produksi memakai `/`. |
| `APIAMIS_BASE_URL` | runtime | Base URL APIAMIS untuk server/worker (antara lain `/health`). |
| `BUN_ENV` | runtime | Nama lingkungan server/worker. |
| `PORT` | runtime | Port server Bun lokal. |
| `VITE_REVERB_APP_KEY` | build | Realtime notifikasi (opsional). |
| `VITE_REVERB_HOST` | build | Host Reverb (opsional). |
| `VITE_REVERB_PORT` | build | Port Reverb (opsional). |
| `VITE_REVERB_SCHEME` | build | Skema Reverb (opsional). |
| `VITE_UMAMI_SCRIPT_URL` | build | Analitik Umami (opsional). |
| `VITE_UMAMI_WEBSITE_ID` | build | ID situs Umami (opsional). |
| `VITE_UMAMI_DOMAINS` | build | Domain yang dilacak Umami (opsional). |

Variabel berawalan `VITE_` tertanam ke bundle saat build; mengubahnya memerlukan build ulang.

## Struktur direktori

```text
src/
  pages/        Dashboard, Pekerjaan, detail pekerjaan, Tiket,
                Notifikasi, Panduan, Profil, Login
  components/   Layout, tab detail pekerjaan, komponen bersama
  hooks/        Hook data, notifikasi, antrean unggah foto
  lib/          Klien API, konfigurasi, helper foto/koordinat/format
  styles/       CSS global
server/
  app.ts        Aplikasi Hono: /health dan /oauth-callback
  index.ts      Server statis Bun untuk dist/
worker.ts       Entry Cloudflare Worker (aset statis + server/app.ts)
packages/
  shared/       Kontrak dan helper bersama web dan mobile
  api-client/   Klien HTTP bersama
apps/mobile/    Aplikasi Expo (lihat README di dalamnya)
scripts/        Skrip dev dan build Android
tests/          Test unit Bun
public/         Aset statis (logo, materi tutorial)
docs/           Kontrak field API
```

## Pengujian

Verifikasi dilakukan lokal sebelum merge:

```bash
bun run typecheck
bun test
bun run build
```

Untuk perubahan mobile, tambahkan `bun run mobile:typecheck`.

## Deployment

Produksi berjalan sebagai Cloudflare Worker `pengawas-bff` di domain `pengawasan.arumanis.cianjur.space`. Konfigurasi ada di `wrangler.toml`: entry `worker.ts`, aset dari `dist/` dengan fallback SPA, dan variabel runtime termasuk `APP_PUBLIC_BASE_PATH=/`.

Deploy dilakukan manual dari mesin yang sudah login Wrangler:

```bash
bun run worker:deploy
```

Perintah itu menjalankan `bun run build:cf` (build dengan base `/` dan URL produksi portal serta APIAMIS) lalu `bunx wrangler deploy`. Setelah deploy, periksa `GET /health` dan halaman login di domain produksi.

## Kontribusi

Baca [CONTRIBUTING.md](CONTRIBUTING.md) untuk alur branch, verifikasi lokal, dan cara membuka pull request. Judul dan isi PR dapat di-generate otomatis dari commit dan file yang berubah dengan `node scripts/git-pr.mjs --dry-run`; keterangan merge di-generate dengan `node scripts/git-merge.mjs <nomor-pr>`.

## Repo terkait

| Repo | Peran | Produksi |
| --- | --- | --- |
| [arumanis](https://github.com/ilhamtaufiq/arumanis) | Portal utama dan dashboard arumanis+ | arumanis.cianjur.space |
| [apiamis](https://github.com/ilhamtaufiq/apiamis) | Backend API dan sumber kebenaran data | apiamis.cianjur.space |
| [arumanis-pengawasan](https://github.com/ilhamtaufiq/arumanis-pengawasan) | Panel pengawas lapangan | pengawasan.arumanis.cianjur.space |
| [arsgis](https://github.com/ilhamtaufiq/arsgis) | WebGIS perpipaan SPAM | arsgis.cianjur.space |

## Lisensi

[MIT](LICENSE) — Copyright (c) 2025 arumanis. Dependensi dan data pihak ketiga tetap tunduk pada lisensi masing-masing.
