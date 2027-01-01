import { describe, expect, test } from 'bun:test'
import { parseContentDispositionFilename } from '../packages/api-client/src/core'
import {
  fallbackNamaBerkasPaket,
  generatePaketFormToPayload,
  GENERATE_PAKET_MODEL_OPTIONS,
  normalisasiModelPaket,
  prefillToGeneratePaketForm,
} from '../src/lib/generate-paket-addendum'
import type { GeneratePaketPrefill } from '../src/lib/types'

function makePrefill(overrides: Partial<GeneratePaketPrefill> = {}): GeneratePaketPrefill {
  return {
    addendum_id: 7,
    kontrak_id: 3,
    model: 2,
    model_terdeteksi: true,
    catatan_model: 'Model diturunkan dari data addendum: volume item berubah, nilai kontrak berubah.',
    addendum_ke: 2,
    alasan_perubahan: 'Penambahan volume pekerjaan',
    kontrak: {
      kegiatan: 'Kegiatan contoh',
      sub_kegiatan: 'Sub kegiatan contoh',
      pekerjaan: 'Pekerjaan contoh',
      lokasi: 'Desa Contoh, Kecamatan Contoh',
      tahun_anggaran: 2027,
      bidang: 'AMS',
      nomor_kontrak_awal: '000.3.3/001/2027',
      tanggal_kontrak_awal: '2027-01-10',
      waktu_awal: '90 hari kalender',
      tanggal_selesai_awal: '2027-04-10',
      nilai_awal: 100_000_000,
      nilai_awal_terbilang: 'Seratus juta rupiah',
      nilai_akhir: 108_600_000,
      nilai_akhir_terbilang: 'Seratus delapan juta enam ratus ribu rupiah',
      tanggal_selesai_baru: '2027-04-10',
      waktu_baru: '90 hari kalender',
    },
    dokumen: {
      permohonan: { nomor: null, tanggal: null },
      undangan: { nomor: '000.3.3/010/2027', tanggal: '2027-02-01' },
      ba_negosiasi: { nomor: '000.3.3/011/2027', tanggal: '2027-02-03', tempat: null, dasar: null },
      risalah: { tanggal: '2027-02-02', jam: null, tempat: null },
      ba_penelitian: { nomor: null, tanggal: null },
      ba_cco: { nomor: '000.3.3/012/2027', tanggal: '2027-02-04' },
      adendum: { nomor: '000.3.3/013/2027', tanggal: '2027-02-05' },
      perintah: { nomor: null, tanggal: null },
    },
    pejabat: {
      nama_ppk: 'Nama PPK',
      nip_ppk: '198001012010011001',
      jabatan_ppk: 'Pejabat Pembuat Komitmen',
      alamat_ppk: null,
      dasar_sk_ppk: null,
      nama_pptk: 'Nama PPTK',
      nama_pengawas: 'Nama Pengawas',
      ketua_tim: null,
      anggota_tim_1: null,
      anggota_tim_2: null,
      anggota_tim_3: null,
      sk_tim_peneliti: null,
      dasar_sk_tim: null,
    },
    penyedia: {
      nama: 'CV Contoh',
      alamat: 'Jl. Contoh No. 1',
      direktur: 'Direktur Contoh',
      pelaksana: null,
      akta: 'Nomor 12 tanggal 4 Agustus 2026 di hadapan Notaris Contoh',
    },
    ringkasan_cco: {
      nilai_awal: 100_000_000,
      total_tambah: 11_600_000,
      total_kurang: 3_000_000,
      nilai_akhir: 108_600_000,
      jumlah_item: 4,
    },
    ...overrides,
  }
}

describe('generate paket addendum form helpers', () => {
  test('opsi model berlabel 1 sampai 5', () => {
    expect(GENERATE_PAKET_MODEL_OPTIONS.map((option) => option.value)).toEqual([1, 2, 3, 4, 5])
    for (const option of GENERATE_PAKET_MODEL_OPTIONS) {
      expect(option.label).toContain(`Model ${option.value}`)
    }
  })

  test('normalisasiModelPaket hanya menerima 1-5', () => {
    expect(normalisasiModelPaket(1)).toBe(1)
    expect(normalisasiModelPaket(5)).toBe(5)
    expect(normalisasiModelPaket(0)).toBe(1)
    expect(normalisasiModelPaket(6)).toBe(1)
    expect(normalisasiModelPaket(null)).toBe(1)
    expect(normalisasiModelPaket(undefined)).toBe(1)
  })

  test('prefillToGeneratePaketForm mengubah null menjadi string kosong', () => {
    const form = prefillToGeneratePaketForm(makePrefill())

    expect(form.model).toBe(2)
    expect(form.addendum_ke).toBe('2')
    expect(form.alasan_perubahan).toBe('Penambahan volume pekerjaan')
    expect(form.dokumen.permohonan).toEqual({ nomor: '', tanggal: '' })
    expect(form.dokumen.undangan).toEqual({ nomor: '000.3.3/010/2027', tanggal: '2027-02-01' })
    expect(form.dokumen.ba_negosiasi.tempat).toBe('')
    expect(form.dokumen.risalah).toEqual({ tanggal: '2027-02-02', jam: '', tempat: '' })
    expect(form.pejabat.nama_ppk).toBe('Nama PPK')
    expect(form.pejabat.ketua_tim).toBe('')
    expect(form.penyedia.pelaksana).toBe('')
    expect(form.penyedia.direktur).toBe('Direktur Contoh')
  })

  test('prefill model tidak valid dan addendum_ke kosong dinormalisasi', () => {
    const form = prefillToGeneratePaketForm(makePrefill({ model: 9, addendum_ke: 0 }))
    expect(form.model).toBe(1)
    expect(form.addendum_ke).toBe('')
  })

  test('generatePaketFormToPayload mengirim kosong sebagai string kosong dan memangkas spasi', () => {
    const form = prefillToGeneratePaketForm(makePrefill())
    form.dokumen.undangan.nomor = '  000.3.3/099/2027  '
    form.pejabat.nama_ppk = ''
    form.penyedia.pelaksana = ' Pelaksana Lapangan '

    const payload = generatePaketFormToPayload(form)

    expect(payload.model).toBe(2)
    expect(payload.addendum_ke).toBe(2)
    expect(payload.dokumen?.undangan?.nomor).toBe('000.3.3/099/2027')
    expect(payload.dokumen?.permohonan).toEqual({ nomor: '', tanggal: '' })
    expect(payload.pejabat?.nama_ppk).toBe('')
    expect(payload.penyedia?.pelaksana).toBe('Pelaksana Lapangan')
    // Semua kelompok field ikut terkirim agar pengosongan di form dihormati backend.
    expect(Object.keys(payload.dokumen ?? {})).toHaveLength(8)
    expect(Object.keys(payload.pejabat ?? {})).toHaveLength(13)
    expect(Object.keys(payload.penyedia ?? {})).toHaveLength(5)
  })

  test('addendum_ke kosong atau tidak valid tidak dikirim (nilai sistem)', () => {
    const form = prefillToGeneratePaketForm(makePrefill())

    form.addendum_ke = ''
    expect(generatePaketFormToPayload(form)).not.toHaveProperty('addendum_ke')

    form.addendum_ke = 'abc'
    expect(generatePaketFormToPayload(form)).not.toHaveProperty('addendum_ke')

    form.addendum_ke = '0'
    expect(generatePaketFormToPayload(form)).not.toHaveProperty('addendum_ke')

    form.addendum_ke = ' 3 '
    expect(generatePaketFormToPayload(form).addendum_ke).toBe(3)
  })

  test('fallbackNamaBerkasPaket mengikuti pola nama backend', () => {
    expect(fallbackNamaBerkasPaket(2)).toBe('Paket_Addendum_Ke-2.xlsx')
    expect(fallbackNamaBerkasPaket('3')).toBe('Paket_Addendum_Ke-3.xlsx')
    expect(fallbackNamaBerkasPaket('')).toBe('Paket_Addendum_Ke-1.xlsx')
    expect(fallbackNamaBerkasPaket(null)).toBe('Paket_Addendum_Ke-1.xlsx')
  })
})

describe('parseContentDispositionFilename', () => {
  test('membaca filename berkutip dan tidak berkutip', () => {
    expect(
      parseContentDispositionFilename(
        'attachment; filename="Paket_Addendum_Ke-2_pekerjaan-contoh.xlsx"',
      ),
    ).toBe('Paket_Addendum_Ke-2_pekerjaan-contoh.xlsx')
    expect(parseContentDispositionFilename('attachment; filename=Paket_Addendum_Ke-1.xlsx')).toBe(
      'Paket_Addendum_Ke-1.xlsx',
    )
  })

  test('filename* RFC 5987 didahulukan dan didekode', () => {
    expect(
      parseContentDispositionFilename(
        "attachment; filename=\"cadangan.xlsx\"; filename*=UTF-8''Paket%20Addendum.xlsx",
      ),
    ).toBe('Paket Addendum.xlsx')
  })

  test('header kosong atau tanpa filename menghasilkan null', () => {
    expect(parseContentDispositionFilename(null)).toBeNull()
    expect(parseContentDispositionFilename(undefined)).toBeNull()
    expect(parseContentDispositionFilename('attachment')).toBeNull()
  })
})
