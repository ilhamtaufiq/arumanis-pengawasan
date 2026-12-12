# Desain — keputusan yang tidak terbaca dari token CSS

Token warna/radius/shadow hidup di `src/styles/globals.css` (sumber kebenaran);
dokumen ini hanya keputusan judgment-nya.

- Neubrutalism pink-ungu dari logo Arumanis: border hitam 2px, hard shadow
  offset solid (bukan blur), latar `#FFF7FA` pola titik, kuning sparkle hanya
  aksen kecil. Tanpa glassmorphism/gradient dekoratif besar (kecuali panel art
  login & hero detail yang sudah ada).
- Teks/ikon di atas warna solid selalu hitam, bukan putih.
- Baris tabel/menu aktif: fill pink atau ungu penuh; badge status pastel.
- Interaksi klik menggeser elemen searah shadow.
- Sidebar 262px → rail 82px (chevron kuning, tooltip, state di localStorage).
- Pekerjaan = tabel (header ungu-soft, progress bergaris + penanda rencana);
  detail = hero pink-soft + tab pill ungu termasuk Addendum (n).
- Ponsel ≤980px: bottom-nav melayang tepat Dashboard, Pekerjaan, Profil.
- Font Plus Jakarta Sans; JetBrains Mono untuk angka.
