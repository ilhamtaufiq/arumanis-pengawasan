import type {
  KontrakAddendum,
  KontrakAddendumAttachmentNomor,
  KontrakAddendumAttachmentType,
  KontrakAddendumPayload,
  KontrakAddendumRegisterGap,
  KontrakAddendumStatus,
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

/** Satu kamus label status addendum untuk seluruh panel pengawas. */
export const ADDENDUM_STATUS_LABELS: Record<KontrakAddendumStatus, string> = {
  draft: 'Draft',
  diajukan: 'Diajukan',
  diproses: 'Diproses',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
}

export function getAddendumStatusLabel(status: string) {
  return ADDENDUM_STATUS_LABELS[status as KontrakAddendumStatus] ?? status
}

export const ADDENDUM_STATUS_TONES: Record<
  string,
  'neutral' | 'info' | 'success' | 'danger' | 'warning'
> = {
  utama: 'neutral',
  draft: 'neutral',
  diajukan: 'info',
  diproses: 'warning',
  disetujui: 'success',
  ditolak: 'danger',
}

export const KONTRAK_ADDENDUM_ATTACHMENT_TYPES: Record<KontrakAddendumAttachmentType, string> = {
  cco: 'CCO',
  dokumen_nego_addendum: 'Dokumen Nego Addendum',
  surat_permohonan_pembahasan: 'Surat Permohonan Pembahasan Addendum (Penyedia)',
  surat_undangan_pembahasan: 'Surat Undangan Pembahasan (PPK)',
  berita_acara_negosiasi_harga: 'Berita Acara Negosiasi Harga Item Pekerjaan Baru',
  risalah_rapat_pembahasan: 'Risalah Rapat Pembahasan Addendum',
  berita_acara_penelitian: 'Berita Acara Penelitian',
  ba_cco_addendum: 'BA CCO & Addendum Kontrak',
  surat_perintah_pelaksanaan: 'Surat Perintah Pelaksanaan (PPK)',
}

/**
 * Kode jenis nomor addendum (penomoran satu pintu), sama dengan arumanis:
 * Add untuk pengadaan langsung, Add-T untuk tender/seleksi. Dikirim sebagai
 * jenis_kode ke backend dan menjadi penentu akhir; tanpa itu backend
 * menurunkan jenisnya dari kontrak induk.
 */
export type KodeJenisNomorAddendum = 'Add' | 'Add-T'

export const KONTRAK_ADDENDUM_JENIS_NOMOR_OPTIONS: Array<{
  value: KodeJenisNomorAddendum
  label: string
}> = [
  { value: 'Add', label: 'Add — Pengadaan Langsung' },
  { value: 'Add-T', label: 'Add-T — Tender/Seleksi' },
]

/**
 * Default jenis nomor addendum mengikuti kontrak induk, meniru aturan
 * arumanis: nomor induk berawalan klasifikasi 000.3.3/ adalah
 * tender/seleksi, selain itu pengadaan langsung. Tipe kontrak pengawasan
 * saat ini hanya membawa nomor spk; sppbj/spmk diterima bila kelak tersedia.
 */
export function defaultJenisNomorAddendum(kontrak: {
  spk?: string | null
  sppbj?: string | null
  spmk?: string | null
}): KodeJenisNomorAddendum {
  const tender = [kontrak.spk, kontrak.sppbj, kontrak.spmk].some((nomor) =>
    nomor?.trim().startsWith('000.3.3/'),
  )
  return tender ? 'Add-T' : 'Add'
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
 * Draft boleh belum lengkap; kelengkapan wajib baru saat diajukan.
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

/**
 * Payload edit (PUT/PATCH /kontrak-addendums/{id}). Nomor lampiran yang sudah
 * tersimpan (attachment_nomors) digabung dengan isian form lalu dikirim
 * kembali sebagai attachment_nomor/attachment_tanggal, supaya sekali edit
 * tidak menghapus 9 nomor lampiran. Bila hasil gabungan kosong, field tidak
 * dikirim sama sekali karena backend mempertahankan attachment_nomors lama
 * bila attachment_nomor tidak ada (mengirim objek kosong justru mengosongkan).
 */
export function buildKontrakAddendumEditPayload(
  payload: KontrakAddendumPayload,
  attachments: Partial<Record<KontrakAddendumAttachmentType, AddendumAttachmentInput>>,
  existingNomors?: Partial<Record<KontrakAddendumAttachmentType, KontrakAddendumAttachmentNomor>> | null,
) {
  const merged: Partial<Record<KontrakAddendumAttachmentType, AddendumAttachmentInput>> = {}
  for (const type of Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[]) {
    const existing = existingNomors?.[type]
    const input = attachments[type]
    merged[type] = {
      file: input?.file ?? null,
      nomor: input?.nomor || existing?.nomor || '',
      tanggal: input?.tanggal || existing?.tanggal || '',
    }
  }
  return buildKontrakAddendumPayload(payload, merged)
}

export function getMissingAttachmentLabels(
  attachments: Partial<Record<KontrakAddendumAttachmentType, File | null | undefined>>,
) {
  return (Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[])
    .filter((type) => !attachments[type])
    .map((type) => KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type])
}

/** Tipe lampiran yang berkasnya sudah terunggah. Nomor saja tidak dihitung. */
export function getUploadedAttachmentTypes(addendum: KontrakAddendum) {
  return new Set(
    (addendum.attachments ?? [])
      .map((attachment) => attachment.document_type)
      .filter((type): type is KontrakAddendumAttachmentType =>
        Boolean(type) && type! in KONTRAK_ADDENDUM_ATTACHMENT_TYPES,
      ),
  )
}

export function getAddendumMissingAttachmentLabels(addendum: KontrakAddendum) {
  const uploadedTypes = getUploadedAttachmentTypes(addendum)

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

/** Aksi mengikuti can_* dari server; fallback status hanya untuk respons lama. */
export function canEditAddendum(addendum: KontrakAddendum) {
  return addendum.can_edit ?? ['draft', 'ditolak'].includes(addendum.status)
}

export function canSubmitAddendum(addendum: KontrakAddendum) {
  return addendum.can_submit ?? ['draft', 'ditolak'].includes(addendum.status)
}

export type AddendumChecklistItem = {
  key: string
  label: string
  done: boolean
  hint?: string
}

/**
 * Checklist kelengkapan sebelum diajukan: nomor addendum terisi dan kesembilan
 * berkas lampiran wajib sudah terunggah (nomor lampiran saja tidak cukup).
 * Override kelengkapan hanya dari admin; pengawas tidak dapat mengaktifkannya.
 */
export function getAddendumChecklist(addendum: KontrakAddendum): AddendumChecklistItem[] {
  const uploadedTypes = getUploadedAttachmentTypes(addendum)
  const override = Boolean(addendum.kelengkapan_override)
  return [
    {
      key: 'nomor_addendum',
      label: 'Nomor addendum',
      done: Boolean(addendum.nomor_addendum?.trim()),
      hint: addendum.nomor_addendum?.trim() ? addendum.nomor_addendum : 'Belum diisi',
    },
    ...(Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[]).map(
      (type) => {
        const uploaded = uploadedTypes.has(type)
        const nomor = addendum.attachment_nomors?.[type]?.nomor
        return {
          key: type,
          label: KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type],
          done: uploaded || override,
          hint: uploaded
            ? 'Berkas terunggah'
            : override
              ? 'Dilewati lewat override admin'
              : nomor
                ? `Nomor ${nomor} tercatat, berkas belum diunggah`
                : 'Berkas belum diunggah',
        }
      },
    ),
  ]
}

/** Alasan tombol Ajukan belum dapat dipakai; kosong berarti siap diajukan. */
export function getAddendumSubmitBlockers(addendum: KontrakAddendum): string[] {
  const blockers: string[] = []
  if (!addendum.nomor_addendum?.trim()) {
    blockers.push('Nomor addendum belum diisi')
  }
  if (!addendum.kelengkapan_override) {
    for (const label of getAddendumMissingAttachmentLabels(addendum)) {
      blockers.push(`Berkas ${label} belum diunggah`)
    }
  }
  return blockers
}

export function isAddendumReadyToSubmit(addendum: KontrakAddendum) {
  return canSubmitAddendum(addendum) && getAddendumSubmitBlockers(addendum).length === 0
}

/** Selisih nilai sesudah − sebelum; null bila salah satu nilai kosong. */
export function getNilaiDelta(
  sebelum: number | null | undefined,
  sesudah: number | null | undefined,
): number | null {
  if (sebelum == null || sesudah == null) return null
  return sesudah - sebelum
}

/** Selisih hari tanggal selesai sesudah − sebelum; null bila tanggal kosong. */
export function getHariDelta(
  sebelum: string | null | undefined,
  sesudah: string | null | undefined,
): number | null {
  if (!sebelum || !sesudah) return null
  const awal = Date.parse(`${sebelum.slice(0, 10)}T00:00:00Z`)
  const akhir = Date.parse(`${sesudah.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(awal) || Number.isNaN(akhir)) return null
  return Math.round((akhir - awal) / 86_400_000)
}

/**
 * Nilai sebelum yang diharapkan rantai backend: addendum ke-1 memakai nilai
 * kontrak utama; ke berikutnya memakai nilai sesudah non-null terakhir yang
 * disetujui (jatuh ke nilai utama), dan hanya ditegakkan bila sudah ada
 * addendum disetujui sebelumnya. Null berarti rantai tidak ditegakkan.
 */
export function getExpectedNilaiSebelum(
  kontrak: { nilai_kontrak?: number | null; addendums?: KontrakAddendum[] },
  addendumKe: number,
  editingId?: number | null,
): number | null {
  if (addendumKe <= 1) {
    return kontrak.nilai_kontrak ?? null
  }
  const approved = (kontrak.addendums ?? [])
    .filter((item) => item.status === 'disetujui' && item.id !== editingId && item.addendum_ke < addendumKe)
    .sort((a, b) => b.addendum_ke - a.addendum_ke)
  if (approved.length === 0) return null
  const latestWithNilai = approved.find((item) => item.nilai_kontrak_sesudah != null)
  return latestWithNilai?.nilai_kontrak_sesudah ?? kontrak.nilai_kontrak ?? null
}

/**
 * Validasi form yang sama dengan backend, supaya pesan muncul sebelum kirim.
 * Draft tanpa berkas tetap boleh disimpan; kelengkapan berkas tidak dicek di
 * sini, hanya saat diajukan.
 */
export function validateAddendumForm(
  form: KontrakAddendumPayload,
  options: {
    existingAddendums?: KontrakAddendum[]
    editingId?: number | null
    expectedNilaiSebelum?: number | null
  } = {},
): string[] {
  const errors: string[] = []

  if (!Number.isInteger(form.addendum_ke) || form.addendum_ke < 1) {
    errors.push('Addendum ke wajib bilangan bulat minimal 1.')
  } else if (
    (options.existingAddendums ?? []).some(
      (item) => item.addendum_ke === form.addendum_ke && item.id !== options.editingId,
    )
  ) {
    errors.push('Addendum ke tersebut sudah ada untuk kontrak ini.')
  }

  if (!form.tanggal_addendum) {
    errors.push('Tanggal addendum wajib diisi.')
  }

  if (!form.alasan?.trim()) {
    errors.push('Alasan addendum wajib diisi.')
  }

  const sebelum = form.nilai_kontrak_sebelum ?? null
  const sesudah = form.nilai_kontrak_sesudah ?? null
  if ((sebelum != null && sebelum < 0) || (sesudah != null && sesudah < 0)) {
    errors.push('Nilai kontrak tidak boleh negatif.')
  }

  if (form.jenis_addendum === 'biaya' || form.jenis_addendum === 'teknis_biaya') {
    if (sebelum == null || sesudah == null) {
      errors.push('Jenis addendum biaya wajib mengisi nilai kontrak sebelum dan sesudah.')
    } else if (Math.abs(sesudah - sebelum) <= 0.5) {
      errors.push(
        'Jenis addendum biaya wajib mengubah nilai kontrak (nilai sesudah harus berbeda dari nilai sebelum).',
      )
    }
  }

  if (
    sebelum != null &&
    options.expectedNilaiSebelum != null &&
    Math.abs(sebelum - options.expectedNilaiSebelum) > 0.5
  ) {
    errors.push(
      'Nilai kontrak sebelum harus sama dengan nilai berjalan sebelum addendum ini.',
    )
  }

  const tglSebelum = form.tgl_selesai_sebelum || null
  const tglSesudah = form.tgl_selesai_sesudah || null
  if (tglSebelum && tglSesudah && tglSesudah < tglSebelum) {
    errors.push('Tanggal selesai sesudah tidak boleh lebih awal dari tanggal selesai sebelum.')
  }
  if (form.tanggal_addendum && tglSesudah && tglSesudah < form.tanggal_addendum) {
    errors.push('Tanggal selesai sesudah tidak boleh lebih awal dari tanggal addendum.')
  }

  return errors
}
