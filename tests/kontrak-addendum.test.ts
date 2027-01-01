import { describe, expect, test } from 'bun:test'
import {
  buildKontrakAddendumEditPayload,
  buildKontrakAddendumPayload,
  canEditAddendum,
  defaultJenisNomorAddendum,
  getAddendumChecklist,
  getAddendumMissingAttachmentLabels,
  getAddendumStatusLabel,
  getAddendumSubmitBlockers,
  getExpectedNilaiSebelum,
  getHariDelta,
  getMissingAttachmentLabels,
  getNilaiDelta,
  isAddendumIncomplete,
  isAddendumReadyToSubmit,
  validateAddendumForm,
} from '../src/lib/kontrak-addendum'
import type { KontrakAddendum } from '../src/lib/types'

function makeAddendum(overrides: Partial<KontrakAddendum> = {}): KontrakAddendum {
  return {
    id: 1,
    kontrak_id: 1,
    addendum_ke: 1,
    nomor_addendum: null,
    tanggal_addendum: '2026-06-27',
    jenis_addendum: 'waktu',
    alasan: 'Perpanjangan waktu',
    deskripsi_perubahan: null,
    nilai_kontrak_sebelum: null,
    nilai_kontrak_sesudah: null,
    tgl_selesai_sebelum: null,
    tgl_selesai_sesudah: null,
    status: 'draft',
    attachments: [],
    ...overrides,
  }
}

describe('kontrak addendum helpers', () => {
  test('buildKontrakAddendumPayload builds JSON payload with attachment numbers', () => {
    const file = new File(['pdf'], 'surat.pdf', { type: 'application/pdf' })
    const payload = buildKontrakAddendumPayload(
      {
        addendum_ke: 2,
        tanggal_addendum: '2026-06-27',
        jenis_addendum: 'waktu',
        alasan: 'Perpanjangan waktu',
        nilai_kontrak_sebelum: 1000000,
        nilai_kontrak_sesudah: 1000000,
        tgl_selesai_sebelum: '2026-12-31',
        tgl_selesai_sesudah: '2027-03-31',
      },
      {
        surat_permohonan_pembahasan: { file, nomor: '001', tanggal: '2026-06-27' },
      },
    )

    expect(payload.addendum_ke).toBe(2)
    expect(payload.jenis_addendum).toBe('waktu')
    // Berkas tidak ikut payload JSON; diunggah terpisah setelah draft dibuat.
    expect(payload.attachment_nomor).toEqual({ surat_permohonan_pembahasan: '001' })
    expect(payload.attachment_tanggal).toEqual({ surat_permohonan_pembahasan: '2026-06-27' })
  })

  test('getMissingAttachmentLabels lists required documents that are not uploaded', () => {
    const missing = getMissingAttachmentLabels({
      surat_permohonan_pembahasan: new File(['a'], 'a.pdf'),
      cco: new File(['b'], 'b.xlsx'),
    })

    expect(missing).toContain('Surat Undangan Pembahasan (PPK)')
    expect(missing).not.toContain('Surat Permohonan Pembahasan Addendum (Penyedia)')
    expect(missing).not.toContain('CCO')
    expect(missing.length).toBe(7)
  })

  test('getAddendumMissingAttachmentLabels detects missing uploaded documents on draft addendum', () => {
    const missing = getAddendumMissingAttachmentLabels(
      makeAddendum({
        attachments: [
          {
            id: 10,
            name: 'surat.pdf',
            url: 'https://example.com/surat.pdf',
            type: 'application/pdf',
            document_type: 'surat_permohonan_pembahasan',
            label: 'Surat Permohonan',
            size: 100,
          },
        ],
      }),
    )

    expect(missing).toContain('Surat Undangan Pembahasan (PPK)')
    expect(missing).not.toContain('Surat Permohonan Pembahasan Addendum (Penyedia)')
    expect(missing.length).toBe(8)
    expect(isAddendumIncomplete(makeAddendum({ status: 'disetujui' }))).toBe(false)
    expect(isAddendumIncomplete(makeAddendum())).toBe(true)
  })

  test('status labels use one dictionary', () => {
    expect(getAddendumStatusLabel('draft')).toBe('Draft')
    expect(getAddendumStatusLabel('diajukan')).toBe('Diajukan')
    expect(getAddendumStatusLabel('diproses')).toBe('Diproses')
    expect(getAddendumStatusLabel('disetujui')).toBe('Disetujui')
    expect(getAddendumStatusLabel('ditolak')).toBe('Ditolak')
  })

  test('checklist requires nomor and uploaded files, nomor alone is not complete', () => {
    const addendum = makeAddendum({
      attachment_nomors: { cco: { nomor: '001/CCO', tanggal: '2026-06-27' } },
    })
    const checklist = getAddendumChecklist(addendum)
    expect(checklist).toHaveLength(10)
    expect(checklist[0]).toMatchObject({ key: 'nomor_addendum', done: false })
    expect(checklist.find((item) => item.key === 'cco')?.done).toBe(false)
    expect(checklist.find((item) => item.key === 'cco')?.hint).toContain('berkas belum diunggah')

    const blockers = getAddendumSubmitBlockers(addendum)
    expect(blockers).toContain('Nomor addendum belum diisi')
    expect(blockers).toContain('Berkas CCO belum diunggah')
    expect(isAddendumReadyToSubmit(addendum)).toBe(false)
  })

  test('override admin melewati lampiran tetapi nomor tetap wajib', () => {
    const addendum = makeAddendum({
      nomor_addendum: '001/ADD',
      kelengkapan_override: true,
      can_submit: true,
    })
    expect(getAddendumSubmitBlockers(addendum)).toEqual([])
    expect(isAddendumReadyToSubmit(addendum)).toBe(true)
    expect(getAddendumSubmitBlockers(makeAddendum({ kelengkapan_override: true }))).toEqual([
      'Nomor addendum belum diisi',
    ])
  })

  test('can_edit mengikuti server dan mengunci status berjalan', () => {
    expect(canEditAddendum(makeAddendum({ status: 'diajukan', can_edit: false }))).toBe(false)
    expect(canEditAddendum(makeAddendum({ status: 'diproses', can_edit: false }))).toBe(false)
    expect(canEditAddendum(makeAddendum({ status: 'ditolak', can_edit: true }))).toBe(true)
    expect(canEditAddendum(makeAddendum({ status: 'disetujui' }))).toBe(false)
  })

  test('edit payload mempertahankan attachment_nomors dan menggabung isian form', () => {
    const payload = buildKontrakAddendumEditPayload(
      {
        addendum_ke: 1,
        tanggal_addendum: '2026-06-27',
        jenis_addendum: 'waktu',
        alasan: 'Perpanjangan waktu',
      },
      {
        cco: { file: null, nomor: '002/CCO', tanggal: '' },
      },
      {
        cco: { nomor: '001/CCO', tanggal: '2026-06-20' },
        ba_cco_addendum: { nomor: '003/BA', tanggal: '2026-06-21' },
      },
    )
    expect(payload.attachment_nomor).toEqual({ cco: '002/CCO', ba_cco_addendum: '003/BA' })
    expect(payload.attachment_tanggal).toEqual({
      cco: '2026-06-20',
      ba_cco_addendum: '2026-06-21',
    })
  })

  test('edit payload tanpa nomor lampiran tidak mengirim attachment_nomor kosong', () => {
    const payload = buildKontrakAddendumEditPayload(
      {
        addendum_ke: 1,
        tanggal_addendum: '2026-06-27',
        jenis_addendum: 'waktu',
        alasan: 'Perpanjangan waktu',
      },
      {},
      null,
    )
    expect('attachment_nomor' in payload).toBe(false)
    expect('attachment_tanggal' in payload).toBe(false)
  })

  test('delta nilai dan hari', () => {
    expect(getNilaiDelta(1000, 1250)).toBe(250)
    expect(getNilaiDelta(1000, 900)).toBe(-100)
    expect(getNilaiDelta(null, 900)).toBeNull()
    expect(getNilaiDelta(1000, null)).toBeNull()
    expect(getHariDelta('2026-12-31', '2027-01-30')).toBe(30)
    expect(getHariDelta('2027-01-30', '2026-12-31')).toBe(-30)
    expect(getHariDelta(null, '2026-12-31')).toBeNull()
  })

  test('expected nilai sebelum mengikuti rantai backend', () => {
    const kontrak = {
      nilai_kontrak: 1000,
      addendums: [
        makeAddendum({ id: 1, addendum_ke: 1, status: 'disetujui', nilai_kontrak_sesudah: 1200 }),
        makeAddendum({ id: 2, addendum_ke: 2, status: 'draft', nilai_kontrak_sesudah: 1500 }),
      ],
    }
    expect(getExpectedNilaiSebelum(kontrak, 1)).toBe(1000)
    expect(getExpectedNilaiSebelum(kontrak, 2, 2)).toBe(1200)
    expect(getExpectedNilaiSebelum({ nilai_kontrak: 1000, addendums: [] }, 2)).toBeNull()
  })

  test('validateAddendumForm mirrors backend rules', () => {
    const base = {
      addendum_ke: 1,
      tanggal_addendum: '2026-06-27',
      jenis_addendum: 'waktu' as const,
      alasan: 'Perpanjangan waktu',
      nilai_kontrak_sebelum: 1000,
      nilai_kontrak_sesudah: 1000,
      tgl_selesai_sebelum: '2026-12-31',
      tgl_selesai_sesudah: '2027-03-31',
    }
    expect(validateAddendumForm(base)).toEqual([])
    expect(validateAddendumForm({ ...base, addendum_ke: 0 })).toContain(
      'Addendum ke wajib bilangan bulat minimal 1.',
    )
    expect(
      validateAddendumForm(base, { existingAddendums: [makeAddendum({ id: 9 })] }),
    ).toContain('Addendum ke tersebut sudah ada untuk kontrak ini.')
    expect(
      validateAddendumForm(base, { existingAddendums: [makeAddendum({ id: 9 })], editingId: 9 }),
    ).toEqual([])
    expect(validateAddendumForm({ ...base, alasan: '  ' })).toContain(
      'Alasan addendum wajib diisi.',
    )
    expect(validateAddendumForm({ ...base, jenis_addendum: 'biaya' })).toContain(
      'Jenis addendum biaya wajib mengubah nilai kontrak (nilai sesudah harus berbeda dari nilai sebelum).',
    )
    expect(
      validateAddendumForm({ ...base, jenis_addendum: 'teknis_biaya', nilai_kontrak_sesudah: null }),
    ).toContain('Jenis addendum biaya wajib mengisi nilai kontrak sebelum dan sesudah.')
    expect(
      validateAddendumForm({ ...base, tgl_selesai_sesudah: '2026-12-30' }),
    ).toContain('Tanggal selesai sesudah tidak boleh lebih awal dari tanggal selesai sebelum.')
    expect(
      validateAddendumForm({ ...base, tanggal_addendum: '2027-04-01' }),
    ).toContain('Tanggal selesai sesudah tidak boleh lebih awal dari tanggal addendum.')
    expect(validateAddendumForm(base, { expectedNilaiSebelum: 2000 })).toContain(
      'Nilai kontrak sebelum harus sama dengan nilai berjalan sebelum addendum ini.',
    )
    expect(validateAddendumForm({ ...base, nilai_kontrak_sesudah: -1 })).toContain(
      'Nilai kontrak tidak boleh negatif.',
    )
  })

  test('defaultJenisNomorAddendum mengikuti awalan klasifikasi nomor kontrak induk', () => {
    // Tender/seleksi: klasifikasi 000.3.3/ pada nomor induk mana pun.
    expect(defaultJenisNomorAddendum({ spk: '000.3.3/12/DISPERKIM-AMS/2027' })).toBe('Add-T')
    expect(defaultJenisNomorAddendum({ spk: ' 000.3.3/12/DISPERKIM-AMS/2027' })).toBe('Add-T')
    expect(
      defaultJenisNomorAddendum({ spk: '000.3.2/12/DISPERKIM-AMS/2027', spmk: '000.3.3/9/2027' }),
    ).toBe('Add-T')
    // Pengadaan langsung dan kontrak tanpa sinyal nomor tetap Add.
    expect(defaultJenisNomorAddendum({ spk: '000.3.2/12/DISPERKIM-AMS/2027' })).toBe('Add')
    expect(defaultJenisNomorAddendum({ spk: null })).toBe('Add')
    expect(defaultJenisNomorAddendum({})).toBe('Add')
  })
})
