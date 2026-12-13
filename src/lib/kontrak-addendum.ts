import type {
  KontrakAddendum,
  KontrakAddendumAttachmentType,
  KontrakAddendumPayload,
  KontrakAddendumRegisterGap,
} from '@/lib/types'

export const ADDENDUM_REGISTER_GAP_HEADLINE =
  'Nomor register addendum sudah dibuat, tetapi detail pengajuan belum ada dan belum disetujui.'

export function getRegisterGapStatusLines(gap: KontrakAddendumRegisterGap) {
  return [
    { label: 'Nomor register', value: gap.nomor_register, done: true },
    { label: 'Detail addendum', value: 'Belum ada — data pengajuan, lampiran, dan nilai belum diisi', done: false },
    { label: 'Persetujuan', value: 'Belum disetujui — pengajuan addendum belum tercatat/disetujui', done: false },
  ]
}

export const KONTRAK_ADDENDUM_ATTACHMENT_TYPES: Record<KontrakAddendumAttachmentType, string> = {
  cco: 'CCO',
  dokumen_nego_addendum: 'Dokumen Nego Addendum',
  surat_permohonan_pembahasan: 'Surat Permohonan Pembahasan Adendum (Penyedia)',
  surat_undangan_pembahasan: 'Surat Undangan Pembahasan (PPK)',
  berita_acara_negosiasi_harga: 'Berita Acara Negosiasi Harga Item Pekerjaan Baru',
  risalah_rapat_pembahasan: 'Risalah Rapat Pembahasan Adendum',
  berita_acara_penelitian: 'Berita Acara Penelitian',
  ba_cco_addendum: 'BA CCO & Adendum Kontrak',
  surat_perintah_pelaksanaan: 'Surat Perintah Pelaksanaan (PPK)',
}

export const KONTRAK_ADDENDUM_JENIS_OPTIONS = [
  { value: 'teknis', label: 'Teknis' },
  { value: 'biaya', label: 'Biaya' },
  { value: 'waktu', label: 'Waktu' },
  { value: 'teknis_biaya', label: 'Teknis & Biaya' },
  { value: 'lainnya', label: 'Lainnya' },
] as const

export type AddendumAttachmentInput = {
  file: File | null
  nomor: string
  tanggal: string
}

/**
 * Payload JSON untuk POST /kontrak/{id}/addendums. Backend menerima JSON
 * (bukan multipart): nomor/tanggal lampiran dikirim sebagai objek
 * attachment_nomor/attachment_tanggal, sedangkan berkas lampiran diunggah
 * terpisah lewat POST /kontrak-addendums/{id}/upload setelah draft dibuat.
 */
export function buildKontrakAddendumPayload(
  payload: KontrakAddendumPayload,
  attachments: Partial<Record<KontrakAddendumAttachmentType, AddendumAttachmentInput>>,
) {
  const attachment_nomor: Record<string, string> = {}
  const attachment_tanggal: Record<string, string> = {}
  for (const [type, input] of Object.entries(attachments) as Array<
    [KontrakAddendumAttachmentType, AddendumAttachmentInput]
  >) {
    // Kirim nomor dan tanggal berkas walaupun filenya belum diunggah, agar backend tahu sequence nomornya
    if (input?.nomor) attachment_nomor[type] = input.nomor
    if (input?.tanggal) attachment_tanggal[type] = input.tanggal
  }
  return {
    ...payload,
    ...(Object.keys(attachment_nomor).length ? { attachment_nomor } : {}),
    ...(Object.keys(attachment_tanggal).length ? { attachment_tanggal } : {}),
  }
}
export function getMissingAttachmentLabels(
  attachments: Partial<Record<KontrakAddendumAttachmentType, File | null | undefined>>,
) {
  return (Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[])
    .filter((type) => !attachments[type])
    .map((type) => KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type])
}

export function getAddendumMissingAttachmentLabels(addendum: KontrakAddendum) {
  const uploadedTypes = new Set(
    (addendum.attachments ?? [])
      .map((attachment) => attachment.document_type)
      .filter((type): type is KontrakAddendumAttachmentType => Boolean(type)),
  )

  return (Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[])
    .filter((type) => !uploadedTypes.has(type))
    .map((type) => KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type])
}

export function isAddendumIncomplete(addendum: KontrakAddendum) {
  if (!['draft', 'ditolak'].includes(addendum.status)) {
    return false
  }

  return getAddendumMissingAttachmentLabels(addendum).length > 0
}