import type { GeneratePaketPayload, GeneratePaketPrefill } from '@/lib/types'

/**
 * Pemetaan form generate paket addendum.
 *
 * Form menyimpan semua isian teks sebagai string (kosong = ''), mengikuti
 * kontrak backend: string kosong pada payload berarti kosongkan nilai itu
 * di berkas hasil, sedangkan field yang tidak dikirim memakai nilai sistem.
 * Override form tidak mengubah data addendum maupun penomoran.
 */

/** Model adendum 1-5, sama dengan turunan backend dari perubahan volume/nilai/waktu. */
export const GENERATE_PAKET_MODEL_OPTIONS = [
  { value: 1, label: 'Model 1 — Perubahan volume, nilai dan waktu tetap' },
  { value: 2, label: 'Model 2 — Perubahan volume dan nilai kontrak' },
  { value: 3, label: 'Model 3 — Perubahan volume, nilai kontrak, dan waktu' },
  { value: 4, label: 'Model 4 — Perubahan waktu saja' },
  { value: 5, label: 'Model 5 — Perubahan volume dan waktu, nilai tetap' },
] as const

export type GeneratePaketForm = {
  model: number
  /** Disimpan sebagai string agar dapat dikosongkan; kosong = nilai sistem. */
  addendum_ke: string
  alasan_perubahan: string
  dokumen: {
    permohonan: { nomor: string; tanggal: string }
    undangan: { nomor: string; tanggal: string }
    ba_negosiasi: { nomor: string; tanggal: string; tempat: string; dasar: string }
    risalah: { tanggal: string; jam: string; tempat: string }
    ba_penelitian: { nomor: string; tanggal: string }
    ba_cco: { nomor: string; tanggal: string }
    adendum: { nomor: string; tanggal: string }
    perintah: { nomor: string; tanggal: string }
  }
  pejabat: {
    nama_ppk: string
    nip_ppk: string
    jabatan_ppk: string
    alamat_ppk: string
    dasar_sk_ppk: string
    nama_pptk: string
    nama_pengawas: string
    ketua_tim: string
    anggota_tim_1: string
    anggota_tim_2: string
    anggota_tim_3: string
    sk_tim_peneliti: string
    dasar_sk_tim: string
  }
  penyedia: {
    nama: string
    alamat: string
    direktur: string
    pelaksana: string
    akta: string
  }
}

function teks(value: string | null | undefined): string {
  return value ?? ''
}

function dokumenNomor(doc: { nomor: string | null; tanggal: string | null }) {
  return { nomor: teks(doc.nomor), tanggal: teks(doc.tanggal) }
}

/** Model di luar 1-5 (data lama/rusak) ditampilkan sebagai model 1. */
export function normalisasiModelPaket(model: number | null | undefined): number {
  return model != null && Number.isInteger(model) && model >= 1 && model <= 5 ? model : 1
}

export function prefillToGeneratePaketForm(prefill: GeneratePaketPrefill): GeneratePaketForm {
  return {
    model: normalisasiModelPaket(prefill.model),
    addendum_ke: prefill.addendum_ke > 0 ? String(prefill.addendum_ke) : '',
    alasan_perubahan: teks(prefill.alasan_perubahan),
    dokumen: {
      permohonan: dokumenNomor(prefill.dokumen.permohonan),
      undangan: dokumenNomor(prefill.dokumen.undangan),
      ba_negosiasi: {
        ...dokumenNomor(prefill.dokumen.ba_negosiasi),
        tempat: teks(prefill.dokumen.ba_negosiasi.tempat),
        dasar: teks(prefill.dokumen.ba_negosiasi.dasar),
      },
      risalah: {
        tanggal: teks(prefill.dokumen.risalah.tanggal),
        jam: teks(prefill.dokumen.risalah.jam),
        tempat: teks(prefill.dokumen.risalah.tempat),
      },
      ba_penelitian: dokumenNomor(prefill.dokumen.ba_penelitian),
      ba_cco: dokumenNomor(prefill.dokumen.ba_cco),
      adendum: dokumenNomor(prefill.dokumen.adendum),
      perintah: dokumenNomor(prefill.dokumen.perintah),
    },
    pejabat: {
      nama_ppk: teks(prefill.pejabat.nama_ppk),
      nip_ppk: teks(prefill.pejabat.nip_ppk),
      jabatan_ppk: teks(prefill.pejabat.jabatan_ppk),
      alamat_ppk: teks(prefill.pejabat.alamat_ppk),
      dasar_sk_ppk: teks(prefill.pejabat.dasar_sk_ppk),
      nama_pptk: teks(prefill.pejabat.nama_pptk),
      nama_pengawas: teks(prefill.pejabat.nama_pengawas),
      ketua_tim: teks(prefill.pejabat.ketua_tim),
      anggota_tim_1: teks(prefill.pejabat.anggota_tim_1),
      anggota_tim_2: teks(prefill.pejabat.anggota_tim_2),
      anggota_tim_3: teks(prefill.pejabat.anggota_tim_3),
      sk_tim_peneliti: teks(prefill.pejabat.sk_tim_peneliti),
      dasar_sk_tim: teks(prefill.pejabat.dasar_sk_tim),
    },
    penyedia: {
      nama: teks(prefill.penyedia.nama),
      alamat: teks(prefill.penyedia.alamat),
      direktur: teks(prefill.penyedia.direktur),
      pelaksana: teks(prefill.penyedia.pelaksana),
      akta: teks(prefill.penyedia.akta),
    },
  }
}

function trimRecord<T extends Record<string, string>>(record: T): T {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, value.trim()]),
  ) as T
}

/**
 * Payload dari form: semua field teks dikirim (kosong tetap '' agar nilai
 * sistem dikosongkan di berkas), kecuali addendum_ke kosong/tidak valid
 * yang tidak dikirim sehingga backend memakai nilai sistem.
 */
export function generatePaketFormToPayload(form: GeneratePaketForm): GeneratePaketPayload {
  const addendumKe = Number.parseInt(form.addendum_ke.trim(), 10)

  return {
    model: normalisasiModelPaket(form.model),
    ...(Number.isInteger(addendumKe) && addendumKe >= 1 ? { addendum_ke: addendumKe } : {}),
    alasan_perubahan: form.alasan_perubahan.trim(),
    dokumen: {
      permohonan: trimRecord(form.dokumen.permohonan),
      undangan: trimRecord(form.dokumen.undangan),
      ba_negosiasi: trimRecord(form.dokumen.ba_negosiasi),
      risalah: trimRecord(form.dokumen.risalah),
      ba_penelitian: trimRecord(form.dokumen.ba_penelitian),
      ba_cco: trimRecord(form.dokumen.ba_cco),
      adendum: trimRecord(form.dokumen.adendum),
      perintah: trimRecord(form.dokumen.perintah),
    },
    pejabat: trimRecord(form.pejabat),
    penyedia: trimRecord(form.penyedia),
  }
}

/**
 * Nama berkas cadangan bila Content-Disposition tidak terbaca browser
 * (mis. header tidak diekspos CORS); nama resmi dari backend berbentuk
 * `Paket_Addendum_Ke-{ke}_{slug}.xlsx`.
 */
export function fallbackNamaBerkasPaket(addendumKe: string | number | null | undefined): string {
  const ke = Number.parseInt(String(addendumKe ?? '').trim(), 10)
  return `Paket_Addendum_Ke-${Number.isInteger(ke) && ke >= 1 ? ke : 1}.xlsx`
}
