import { describe, expect, test } from 'bun:test'
import {
  buildKontrakAddendumPayload,
  getAddendumMissingAttachmentLabels,
  getMissingAttachmentLabels,
  isAddendumIncomplete,
} from '../src/lib/kontrak-addendum'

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
    expect(missing).not.toContain('Surat Permohonan Pembahasan Adendum (Penyedia)')
    expect(missing).not.toContain('CCO')
    expect(missing.length).toBe(7)
  })

  test('getAddendumMissingAttachmentLabels detects missing uploaded documents on draft addendum', () => {
    const missing = getAddendumMissingAttachmentLabels({
      id: 1,
      kontrak_id: 1,
      addendum_ke: 1,
      nomor_addendum: null,
      tanggal_addendum: '2026-06-27',
      jenis_addendum: 'waktu',
      alasan: null,
      deskripsi_perubahan: null,
      nilai_kontrak_sebelum: null,
      nilai_kontrak_sesudah: null,
      tgl_selesai_sebelum: null,
      tgl_selesai_sesudah: null,
      status: 'draft',
      attachments: [
        {
          id: 10,
          name: 'surat.pdf',
          url: 'https://example.com/surat.pdf',
          type: 'application/pdf',
          document_type: 'surat_permohonan',
          label: 'Surat Permohonan',
          size: 100,
        },
      ],
    })

    expect(missing).toContain('Surat Undangan Pembahasan (PPK)')
    expect(missing).not.toContain('Surat Permohonan')
    expect(isAddendumIncomplete({
      id: 1,
      kontrak_id: 1,
      addendum_ke: 1,
      nomor_addendum: null,
      tanggal_addendum: '2026-06-27',
      jenis_addendum: 'waktu',
      alasan: null,
      deskripsi_perubahan: null,
      nilai_kontrak_sebelum: null,
      nilai_kontrak_sesudah: null,
      tgl_selesai_sebelum: null,
      tgl_selesai_sesudah: null,
      status: 'disetujui',
      attachments: [],
    })).toBe(false)
  })
})