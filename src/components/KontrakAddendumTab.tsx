import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronDown, ExternalLink, FileSpreadsheet, FileText, Send, Trash2, Upload, Wand2 } from 'lucide-react'
import { GeneratePaketAddendumDialog } from '@/components/GeneratePaketAddendumDialog'
import {
  cancelAddendumNumberReservations,
  createKontrakAddendum,
  formatApiError,
  generateAddendumNumbers,
  getDocumentRegistersByAddendum,
  getKontrakAddendumRegisterGaps,
  getKontrakDetail,
  submitKontrakAddendum,
  deleteKontrakAddendum,
  updateKontrakAddendum,
  uploadKontrakAddendum,
} from '@/lib/api'
import {
  AddendumAttachmentInput,
  buildKontrakAddendumEditPayload,
  buildKontrakAddendumPayload,
  ADDENDUM_REGISTER_GAP_HEADLINE,
  ADDENDUM_STATUS_TONES,
  canEditAddendum,
  canSubmitAddendum,
  defaultJenisNomorAddendum,
  getAddendumChecklist,
  getAddendumMissingAttachmentLabels,
  getAddendumStatusLabel,
  getAddendumSubmitBlockers,
  getExpectedNilaiSebelum,
  getHariDelta,
  getNilaiDelta,
  getRegisterGapStatusLines,
  getUploadedAttachmentTypes,
  isAddendumIncomplete,
  isAddendumReadyToSubmit,
  KONTRAK_ADDENDUM_ATTACHMENT_TYPES,
  KONTRAK_ADDENDUM_JENIS_NOMOR_OPTIONS,
  KONTRAK_ADDENDUM_JENIS_OPTIONS,
  validateAddendumForm,
  type KodeJenisNomorAddendum,
} from '@/lib/kontrak-addendum'
import { formatCurrency, formatDate, formatNumber } from '@/lib/format'
import type {
  KontrakAddendum,
  KontrakAddendumAttachmentType,
  KontrakAddendumJenis,
  KontrakAddendumPayload,
  KontrakAddendumRegisterGap,
  KontrakVersion,
} from '@/lib/types'
import {
  Badge,
  Button,
  DetailRow,
  EmptyState,
  FieldGroup,
  Input,
  Label,
  LoadingRow,
  StatusChip,
  Surface,
  Textarea,
} from '@/components/ui'

type KontrakAddendumTabProps = {
  pekerjaanId: number
  kontrakId?: number | null
}

function formatRupiah(value: number | null | undefined) {
  return value ? formatNumber(value) : ''
}

function parseRupiah(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, '')
  return digits ? Number(digits) : null
}

/** Nilai kosong tampil —, bukan Rp0. */
function formatNilai(value: number | null | undefined) {
  return value == null ? '—' : formatCurrency(value)
}

function formatTanggal(value: string | null | undefined) {
  return value ? formatDate(value) : '—'
}

function formatDeltaNilai(sebelum: number | null | undefined, sesudah: number | null | undefined) {
  const delta = getNilaiDelta(sebelum, sesudah)
  if (delta == null) return null
  if (delta === 0) return 'Nilai tidak berubah'
  return `${delta > 0 ? '+' : '−'}${formatCurrency(Math.abs(delta))}`
}

function formatDeltaHari(sebelum: string | null | undefined, sesudah: string | null | undefined) {
  const delta = getHariDelta(sebelum, sesudah)
  if (delta == null) return null
  if (delta === 0) return 'Jadwal tidak berubah'
  return `${delta > 0 ? '+' : '−'}${Math.abs(delta)} hari`
}

function buildDefaultForm(kontrak: {
  nilai_kontrak?: number | null
  nilai_kontrak_berjalan?: number | null
  tgl_selesai?: string | null
  tgl_selesai_berjalan?: string | null
  addendums?: KontrakAddendum[]
}): KontrakAddendumPayload {
  const addendums = kontrak.addendums ?? []
  const latestApproved = [...addendums]
    .filter((item) => item.status === 'disetujui')
    .sort((a, b) => b.addendum_ke - a.addendum_ke)[0]

  const nextAddendumKe = (addendums.reduce((max, item) => Math.max(max, item.addendum_ke), 0) || 0) + 1
  // Nilai default dari nilai berjalan/kontrak, bukan 0; kosong tetap kosong.
  const defaultNilai = latestApproved?.nilai_kontrak_sesudah ?? kontrak.nilai_kontrak_berjalan ?? kontrak.nilai_kontrak ?? null
  const defaultTglSelesai = latestApproved?.tgl_selesai_sesudah ?? kontrak.tgl_selesai_berjalan ?? kontrak.tgl_selesai ?? ''

  return {
    addendum_ke: nextAddendumKe,
    tanggal_addendum: new Date().toISOString().slice(0, 10),
    jenis_addendum: 'lainnya',
    alasan: 'Penambahan dan/atau pengurangan volume pekerjaan',
    deskripsi_perubahan:
      'Berdasarkan hasil perhitungan ulang volume pekerjaan di lapangan (Mutual Check/MC-0), ditemukan beberapa kondisi yang mengharuskan dilakukannya perubahan beberapa volume pekerjaan.',
    nilai_kontrak_sebelum: defaultNilai,
    nilai_kontrak_sesudah: defaultNilai,
    tgl_selesai_sebelum: defaultTglSelesai,
    tgl_selesai_sesudah: defaultTglSelesai,
  }
}

function buildVersions(kontrak: {
  spk?: string | null
  kode_paket?: string | null
  tgl_spk?: string | null
  nilai_kontrak?: number | null
  tgl_selesai?: string | null
  contract_versions?: KontrakVersion[]
  addendums?: KontrakAddendum[]
}) {
  if (kontrak.contract_versions?.length) {
    return kontrak.contract_versions
  }

  const addendums = kontrak.addendums ?? []

  return [
    {
      type: 'utama' as const,
      label: 'Kontrak Utama',
      nomor: kontrak.spk || kontrak.kode_paket,
      tanggal: kontrak.tgl_spk,
      nilai_kontrak: kontrak.nilai_kontrak,
      tgl_selesai: kontrak.tgl_selesai,
      status: 'utama',
    },
    ...addendums.map((item) => ({
      type: 'addendum' as const,
      id: item.id,
      label: `Addendum ke-${item.addendum_ke}`,
      addendum_ke: item.addendum_ke,
      nomor: item.nomor_addendum,
      tanggal: item.tanggal_addendum,
      nilai_kontrak: item.nilai_kontrak_sesudah,
      tgl_selesai: item.tgl_selesai_sesudah,
      status: item.status,
    })),
  ]
}

const emptyAttachments = (): Partial<Record<KontrakAddendumAttachmentType, AddendumAttachmentInput>> => ({
  cco: { file: null, nomor: '', tanggal: '' },
  dokumen_nego_addendum: { file: null, nomor: '', tanggal: '' },
  surat_permohonan_pembahasan: { file: null, nomor: '', tanggal: '' },
  surat_undangan_pembahasan: { file: null, nomor: '', tanggal: '' },
  berita_acara_negosiasi_harga: { file: null, nomor: '', tanggal: '' },
  risalah_rapat_pembahasan: { file: null, nomor: '', tanggal: '' },
  berita_acara_penelitian: { file: null, nomor: '', tanggal: '' },
  ba_cco_addendum: { file: null, nomor: '', tanggal: '' },
  surat_perintah_pelaksanaan: { file: null, nomor: '', tanggal: '' },
})

export function KontrakAddendumTab({ pekerjaanId, kontrakId }: KontrakAddendumTabProps) {
  const queryClient = useQueryClient()
  const [formOpen, setFormOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [form, setForm] = useState<KontrakAddendumPayload | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [attachments, setAttachments] = useState(emptyAttachments())
  // Jenis nomor addendum; default mengikuti kontrak induk saat form dibuka,
  // pilihan pengawas menjadi penentu akhir yang dikirim ke backend.
  const [jenisNomor, setJenisNomor] = useState<KodeJenisNomorAddendum>('Add')
  const [generatedNumbers, setGeneratedNumbers] = useState<string[]>([])
  const [generatedLedgerIds, setGeneratedLedgerIds] = useState<number[]>([])
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [expandedNumbersId, setExpandedNumbersId] = useState<string | null>(null)
  const [uploadTargetId, setUploadTargetId] = useState<number | null>(null)
  // Addendum yang dialog generate paketnya sedang dibuka (null = tertutup).
  const [paketAddendum, setPaketAddendum] = useState<{ id: number; ke: number } | null>(null)
  const [uploadMeta, setUploadMeta] = useState<Record<string, { nomor?: string; tanggal?: string }>>({})

  const kontrakQuery = useQuery({
    queryKey: ['kontrak', 'detail', kontrakId],
    queryFn: () => getKontrakDetail(kontrakId as number),
    enabled: Number.isFinite(kontrakId) && (kontrakId ?? 0) > 0,
  })

  const registerGapsQuery = useQuery({
    queryKey: ['kontrak', 'addendum-register-gaps', kontrakId],
    queryFn: () => getKontrakAddendumRegisterGaps(kontrakId as number),
    enabled: Number.isFinite(kontrakId) && (kontrakId ?? 0) > 0,
  })

  const kontrak = kontrakQuery.data
  const registerGaps = registerGapsQuery.data?.items ?? []
  const addendums = kontrak?.addendums ?? []
  const versions = useMemo(() => (kontrak ? buildVersions(kontrak) : []), [kontrak])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['kontrak', 'detail', kontrakId] })
    queryClient.invalidateQueries({ queryKey: ['kontrak', 'addendum-register-gaps', kontrakId] })
    queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!kontrak || !form) {
        throw new Error('Data kontrak belum siap.')
      }

      // Lampiran boleh belum lengkap — simpan draft dulu, lengkapi bertahap.
      // Wajib penuh baru saat submit. Backend store menerima JSON, jadi
      // draft dibuat dulu lalu berkas lampiran yang dipilih diunggah satu
      // per satu lewat endpoint upload.
      const draft = await createKontrakAddendum(
        kontrak.id,
        buildKontrakAddendumPayload(form, attachments),
      )
      const gagal: string[] = []
      for (const [type, input] of Object.entries(attachments) as Array<
        [KontrakAddendumAttachmentType, AddendumAttachmentInput]
      >) {
        if (!input?.file) continue
        try {
          await uploadKontrakAddendum(draft.id, type, input.file, {
            nomor: input.nomor || undefined,
            tanggal: input.tanggal || undefined,
          })
        } catch (error) {
          gagal.push(
            `${KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}: ${formatApiError(error, 'gagal diunggah')}`,
          )
        }
      }
      return { draft, gagal }
    },
    onSuccess: ({ gagal }) => {
      setActionMessage(
        gagal.length
          ? `Draft tersimpan, tetapi lampiran berikut gagal diunggah — ${gagal.join('; ')}. Unggah ulang dari daftar addendum.`
          : 'Pengajuan addendum berhasil disimpan sebagai draft.',
      )
      setFormError(null)
      setFormOpen(false)
      setGeneratedNumbers([])
      setGeneratedLedgerIds([])
      setAttachments(emptyAttachments())
      if (kontrak) setForm(buildDefaultForm(kontrak))
      invalidate()
    },
    onError: (error) => setFormError(formatApiError(error, 'Gagal menyimpan pengajuan addendum.')),
  })

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!form || !editingId) {
        throw new Error('Data addendum belum siap.')
      }

      const editing = addendums.find((item) => item.id === editingId)
      // Kirim kembali nomor lampiran tersimpan (digabung isian form) supaya
      // edit tidak menghapus attachment_nomors; berkas baru diunggah terpisah.
      const updated = await updateKontrakAddendum(
        editingId,
        buildKontrakAddendumEditPayload(form, attachments, editing?.attachment_nomors),
      )
      const gagal: string[] = []
      for (const [type, input] of Object.entries(attachments) as Array<
        [KontrakAddendumAttachmentType, AddendumAttachmentInput]
      >) {
        if (!input?.file) continue
        try {
          await uploadKontrakAddendum(editingId, type, input.file, {
            nomor: input.nomor || undefined,
            tanggal: input.tanggal || undefined,
          })
        } catch (error) {
          gagal.push(
            `${KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}: ${formatApiError(error, 'gagal diunggah')}`,
          )
        }
      }
      return { updated, gagal, wasRejected: editing?.status === 'ditolak' }
    },
    onSuccess: ({ gagal, wasRejected }) => {
      setActionMessage(
        gagal.length
          ? `Perbaikan tersimpan, tetapi lampiran berikut gagal diunggah — ${gagal.join('; ')}. Unggah ulang dari daftar addendum.`
          : wasRejected
            ? 'Perbaikan tersimpan dan addendum kembali menjadi draft. Lengkapi checklist lalu ajukan kembali.'
            : 'Perbaikan addendum berhasil disimpan.',
      )
      setFormError(null)
      setFormOpen(false)
      setEditingId(null)
      setGeneratedNumbers([])
      setGeneratedLedgerIds([])
      setAttachments(emptyAttachments())
      if (kontrak) setForm(buildDefaultForm(kontrak))
      invalidate()
    },
    onError: (error) => setFormError(formatApiError(error, 'Gagal menyimpan perbaikan addendum.')),
  })

  const submitMutation = useMutation({
    mutationFn: (addendumId: number) => submitKontrakAddendum(addendumId),
    onSuccess: () => {
      setActionMessage('Addendum berhasil diajukan ke admin.')
      setFormError(null)
      invalidate()
    },
    onError: (error) => setFormError(formatApiError(error, 'Gagal mengajukan addendum.')),
  })

  const deleteMutation = useMutation({
    mutationFn: (addendumId: number) => deleteKontrakAddendum(addendumId),
    onSuccess: () => {
      setActionMessage('Addendum berhasil dihapus.')
      setFormError(null)
      invalidate()
    },
    onError: (error) => setFormError(formatApiError(error, 'Gagal menghapus addendum.')),
  })

  const processedAddendum = addendums.find((item) => item.status === 'diproses')

  const registersQuery = useQuery({
    queryKey: ['kontrak', 'addendum-registers', processedAddendum?.id],
    queryFn: () => getDocumentRegistersByAddendum(processedAddendum!.id),
    enabled: Boolean(processedAddendum?.id),
  })
  const docRegisters = registersQuery.data ?? []

  const uploadMutation = useMutation({
    mutationFn: ({ addendumId, type, file, nomor, tanggal }: { addendumId: number; type: string; file: File; nomor?: string | undefined; tanggal?: string | undefined }) =>
      uploadKontrakAddendum(addendumId, type, file, { nomor, tanggal }),
    onSuccess: () => {
      setActionMessage('Dokumen berhasil diunggah.')
      invalidate()
      registersQuery.refetch()
    },
    onError: (error) => setFormError(formatApiError(error, 'Gagal mengunggah dokumen.')),
  })

  // Reservasi nomor generate yang belum tertaut draft harus dibatalkan saat
  // form dibatalkan/ditutup atau generate diulang, supaya nomor tidak terbakar.
  const cancelGeneratedReservation = async () => {
    if (!kontrak || (generatedLedgerIds.length === 0 && generatedNumbers.length === 0)) return
    try {
      await cancelAddendumNumberReservations(kontrak.id, {
        ledger_ids: generatedLedgerIds,
        numbers: generatedNumbers,
      })
    } catch {
      // Best effort: draft belum tersimpan, kegagalan batal tidak memblokir UI.
    }
    setGeneratedNumbers([])
    setGeneratedLedgerIds([])
  }

  const closeForm = () => {
    void cancelGeneratedReservation()
    setFormOpen(false)
    setEditingId(null)
  }

  // Jumlah nomor = 1 nomor addendum + 9 lampiran wajib.
  const generateMutation = useMutation({
    mutationFn: async () => {
      if (!kontrak) throw new Error('Data kontrak belum siap.')
      await cancelGeneratedReservation()
      const tanggal = form?.tanggal_addendum || new Date().toISOString().slice(0, 10)
      return generateAddendumNumbers(kontrak.id, {
        tanggal,
        count: 1 + Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES).length,
        jenis_kode: jenisNomor,
      })
    },
    onSuccess: (result) => {
      setGeneratedNumbers(result.numbers)
      setGeneratedLedgerIds(result.ledger_ids ?? [])
      setGenerateError(null)
      setActionMessage('Nomor berhasil dibuat. Lengkapi berkas lalu simpan draft.')
    },
    onError: (error) => setGenerateError(formatApiError(error, 'Gagal membuat nomor.')),
  })

  // Isi otomatis nomor_addendum + field nomor tiap lampiran dari hasil generate.
  useEffect(() => {
    const nomorAddendum = generatedNumbers[0]
    if (!nomorAddendum) return
    setForm((current) =>
      current ? { ...current, nomor_addendum: nomorAddendum } : current,
    )
    const types = Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[]
    setAttachments((current) => {
      const next = { ...current }
      types.forEach((type, i) => {
        const num = generatedNumbers[i + 1]
        if (num) next[type] = { ...next[type]!, nomor: num }
      })
      return next
    })
  }, [generatedNumbers])

  const openForm = (gap?: KontrakAddendumRegisterGap) => {
    if (!kontrak) return
    void cancelGeneratedReservation()
    setJenisNomor(defaultJenisNomorAddendum(kontrak))
    const baseForm = buildDefaultForm(kontrak)

    setForm(
      gap
        ? {
            ...baseForm,
            nomor_addendum: gap.nomor_register,
            tanggal_addendum: gap.tanggal_register || baseForm.tanggal_addendum,
            // Prefill nilai dari register bila ada; sebelum dari nilai berjalan.
            nilai_kontrak_sebelum: baseForm.nilai_kontrak_sebelum ?? null,
            nilai_kontrak_sesudah: gap.nilai ?? baseForm.nilai_kontrak_sesudah ?? null,
            alasan: gap.description
              ? `${gap.description} — Pelengkapan data addendum untuk register nomor ${gap.nomor_register}.`
              : `Pelengkapan data addendum untuk register nomor ${gap.nomor_register}.`,
            deskripsi_perubahan: `Nomor addendum ${gap.nomor_register} sudah terdaftar di Register Dokumen, namun belum tercatat di sistem. Mohon lengkapi pengajuan addendum dengan nomor yang sama.`,
          }
        : baseForm,
    )
    setAttachments(emptyAttachments())
    setGeneratedNumbers([])
    setGeneratedLedgerIds([])
    setEditingId(null)
    setGenerateError(null)
    setFormError(null)
    setFormOpen(true)
  }

  const openEdit = (addendum: KontrakAddendum) => {
    void cancelGeneratedReservation()
    if (kontrak) setJenisNomor(defaultJenisNomorAddendum(kontrak))
    setEditingId(addendum.id)
    setForm({
      addendum_ke: addendum.addendum_ke,
      nomor_addendum: addendum.nomor_addendum ?? '',
      tanggal_addendum: addendum.tanggal_addendum,
      jenis_addendum: addendum.jenis_addendum,
      alasan: addendum.alasan ?? '',
      deskripsi_perubahan: addendum.deskripsi_perubahan ?? '',
      nilai_kontrak_sebelum: addendum.nilai_kontrak_sebelum ?? null,
      nilai_kontrak_sesudah: addendum.nilai_kontrak_sesudah ?? null,
      tgl_selesai_sebelum: addendum.tgl_selesai_sebelum ?? '',
      tgl_selesai_sesudah: addendum.tgl_selesai_sesudah ?? '',
    })
    // Nomor/tanggal lampiran tersimpan ditampilkan kembali di form edit.
    const prefilled = emptyAttachments()
    for (const type of Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[]) {
      const existing = addendum.attachment_nomors?.[type]
      if (existing) {
        prefilled[type] = { file: null, nomor: existing.nomor ?? '', tanggal: existing.tanggal ?? '' }
      }
    }
    setAttachments(prefilled)
    setGeneratedNumbers([])
    setGeneratedLedgerIds([])
    setGenerateError(null)
    setFormError(null)
    setFormOpen(true)
  }

  const handleFormSubmit = () => {
    if (!form || !kontrak) return
    const errors = validateAddendumForm(form, {
      existingAddendums: addendums,
      editingId,
      expectedNilaiSebelum: getExpectedNilaiSebelum(kontrak, form.addendum_ke, editingId),
    })
    if (errors.length > 0) {
      setFormError(errors.join('\n'))
      return
    }
    setFormError(null)
    if (editingId) {
      updateMutation.mutate()
    } else {
      createMutation.mutate()
    }
  }

  if (!kontrakId) {
    return (
      <EmptyState
        title="Belum ada kontrak"
        description="Pekerjaan ini belum memiliki data kontrak. Hubungi admin untuk mendaftarkan kontrak terlebih dahulu."
      />
    )
  }

  if (kontrakQuery.isLoading) {
    return <LoadingRow>Memuat data kontrak dan addendum...</LoadingRow>
  }

  if (kontrakQuery.isError || !kontrak) {
    return (
      <EmptyState
        title="Gagal memuat kontrak"
        description={formatApiError(kontrakQuery.error, 'Data kontrak tidak dapat diambil.')}
      />
    )
  }

  const draftCount = addendums.filter((item) => item.status === 'draft').length
  const submittedCount = addendums.filter((item) => item.status === 'diajukan').length
  const processedCount = addendums.filter((item) => item.status === 'diproses').length
  const rejectedCount = addendums.filter((item) => item.status === 'ditolak').length
  const editingAddendum = editingId ? addendums.find((item) => item.id === editingId) : undefined
  const editingUploadedTypes = editingAddendum ? getUploadedAttachmentTypes(editingAddendum) : null
  const formPending = createMutation.isPending || updateMutation.isPending
  const incompleteAddendums = addendums.filter(isAddendumIncomplete)
  const hasIncompleteItems =
    registerGaps.length > 0 || incompleteAddendums.length > 0 || Boolean(processedAddendum)

  return (
    <div className="stack stack--compact">
      <div className="detail-status-bar">
        <StatusChip>
          Versi: <strong>{formatDate(kontrak.tgl_spk)}</strong>
        </StatusChip>
        <StatusChip>
          Nilai berjalan: <strong>{formatNilai(kontrak.nilai_kontrak_berjalan ?? kontrak.nilai_kontrak)}</strong>
        </StatusChip>
        <StatusChip>
          Draft: <strong>{draftCount}</strong>
        </StatusChip>
        <StatusChip>
          Diajukan: <strong>{submittedCount}</strong>
        </StatusChip>
        <StatusChip>
          Diproses: <strong>{processedCount}</strong>
        </StatusChip>
        <StatusChip>
          Ditolak: <strong>{rejectedCount}</strong>
        </StatusChip>
      </div>

      {actionMessage ? (
        <p className="hint-text" role="status">
          {actionMessage}
        </p>
      ) : null}

      {formError ? (
        <div className="form-error" role="alert" style={{ whiteSpace: 'pre-line' }}>
          {formError}
        </div>
      ) : null}

      {hasIncompleteItems ? (
        <Surface tone="warning" className="detail-section-full">
          <div className="detail-tab-header">
            <div className="detail-tab-header-left">
              <h2>
                <AlertTriangle size={16} /> Addendum perlu dilengkapi
              </h2>
              <p>
                Nomor register addendum sudah dibuat, tetapi detail pengajuan belum ada dan belum disetujui.
                Lengkapi data di bawah ini, atau selesaikan draft yang masih kurang lampiran.
              </p>
            </div>
          </div>

          <div className="stack stack--compact">
            {registerGaps.map((gap) => (
              <div key={gap.register_id} className="detail-output-card">
                <div className="detail-output-card-head">
                  <div>
                    <div className="output-title">Register sudah ada — {gap.nomor_register}</div>
                    <div className="output-meta">
                      {ADDENDUM_REGISTER_GAP_HEADLINE}
                    </div>
                  </div>
                  <Badge tone="warning">Belum disetujui</Badge>
                </div>
                <ul className="stack stack--compact hint-text">
                  {getRegisterGapStatusLines(gap).map((item) => (
                    <li key={item.label}>
                      <strong>{item.label}:</strong> {item.value}
                      {item.done ? ' ✓' : ''}
                    </li>
                  ))}
                </ul>
                <p className="hint-text">
                  Register: {formatDate(gap.tanggal_register)}
                  {gap.type_name ? ` · ${gap.type_name}` : ''}
                </p>
                {gap.description ? (
                  <p className="hint-text">Keterangan: {gap.description}</p>
                ) : null}
                {gap.nilai != null ? (
                  <p className="hint-text">Nilai register: {formatCurrency(gap.nilai)}</p>
                ) : null}
                <div className="neo-form-actions">
                  <Button type="button" size="sm" onClick={() => openForm(gap)}>
                    Lengkapi detail addendum
                  </Button>
                </div>
              </div>
            ))}

            {incompleteAddendums.map((addendum) => {
              const missingLabels = getAddendumMissingAttachmentLabels(addendum)

              return (
                <div key={addendum.id} className="detail-output-card">
                  <div className="detail-output-card-head">
                    <div>
                      <div className="output-title">
                        Addendum ke-{addendum.addendum_ke}
                        {addendum.nomor_addendum ? ` — ${addendum.nomor_addendum}` : ''}
                      </div>
                      <div className="output-meta">
                        Status {getAddendumStatusLabel(addendum.status)} · {formatDate(addendum.tanggal_addendum)}
                      </div>
                    </div>
                    <Badge tone="warning">Lampiran belum lengkap</Badge>
                  </div>
                  <p className="hint-text">Dokumen yang masih kurang: {missingLabels.join(', ')}</p>
                </div>
              )
            })}

            {processedAddendum && (
              <div className="detail-output-card">
                <div className="detail-output-card-head">
                  <div>
                    <div className="output-title">
                      Addendum ke-{processedAddendum.addendum_ke}
                      {processedAddendum.nomor_addendum ? ` — ${processedAddendum.nomor_addendum}` : ''}
                    </div>
                    <div className="output-meta">
                      Sedang diproses admin. Data dan lampiran terkunci selama diproses.
                    </div>
                  </div>
                  <Badge tone="warning">{getAddendumStatusLabel(processedAddendum.status)}</Badge>
                </div>
                <div className="stack stack--compact">
                  {docRegisters.length === 0 ? (
                    <p className="hint-text">Belum ada nomor dokumen dari admin.</p>
                  ) : (
                    docRegisters.map((register) => (
                      <div key={register.id} className="detail-inline-controls">
                        <div>
                          <div className="output-title">{register.description || register.type?.name || 'Dokumen'}</div>
                          <div className="output-meta">
                            Nomor: {register.nomor} · {formatDate(register.tanggal)}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </Surface>
      ) : null}

      <div className="detail-section-full">
        <div className="detail-tab-header">
          <div className="detail-tab-header-left">
            <h2>Ringkasan kontrak</h2>
            <p>Nilai awal kontrak dan nilai berjalan setelah addendum disetujui</p>
          </div>
        </div>

        <div className="detail-grid detail-grid--auto">
          <DetailRow label="SPK / Paket" value={kontrak.spk || kontrak.kode_paket || '-'} />
          <DetailRow label="Penyedia" value={kontrak.penyedia?.nama || '-'} />
          <DetailRow label="Nilai kontrak awal" value={formatNilai(kontrak.nilai_kontrak)} />
          <DetailRow
            label="Nilai kontrak berjalan"
            value={formatNilai(kontrak.nilai_kontrak_berjalan ?? kontrak.nilai_kontrak)}
          />
          <DetailRow label="Tgl. selesai awal" value={formatTanggal(kontrak.tgl_selesai)} />
          <DetailRow
            label="Tgl. selesai berjalan"
            value={formatTanggal(kontrak.tgl_selesai_berjalan ?? kontrak.tgl_selesai)}
          />
        </div>
      </div>

      <div className="detail-section-full">
        <div className="detail-tab-header">
          <div className="detail-tab-header-left">
            <h2>Versi kontrak & addendum</h2>
            <p>Histori kontrak utama dan seluruh pengajuan addendum</p>
          </div>
        </div>

        <table className="neo-table">
            <thead>
              <tr>
                <th>Versi</th>
                <th>Nomor</th>
                <th>Tanggal</th>
                <th>Nilai</th>
                <th>Tgl. selesai</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((version) => {
                const addendum =
                  version.type === 'addendum' && version.id
                    ? addendums.find((item) => item.id === version.id)
                    : undefined

                const versionKey =
                  version.type === 'addendum' && 'id' in version && version.id
                    ? `addendum-${version.id}`
                    : 'utama'

                // Nomor lampiran: dari media terupload, fallback ke attachment_nomors
                // (generate nomor tanpa file — file menyusul).
                const numberedAttachments: Array<{ key: string; label: string; nomor: string; tanggal: string | null | undefined }> = [
                  ...(addendum?.attachments ?? [])
                    .filter((attachment) => attachment.nomor)
                    .map((attachment) => ({
                      key: `media-${attachment.id}`,
                      label:
                        attachment.label ||
                        (attachment.document_type
                          ? KONTRAK_ADDENDUM_ATTACHMENT_TYPES[attachment.document_type as KontrakAddendumAttachmentType]
                          : null) ||
                        attachment.name,
                      nomor: attachment.nomor as string,
                      tanggal: attachment.tanggal,
                    })),
                  ...Object.entries(addendum?.attachment_nomors ?? {})
                    .filter(([type, entry]) => entry?.nomor && !(addendum?.attachments ?? []).some((a) => a.document_type === type && a.nomor))
                    .map(([type, entry]) => ({
                      key: `nomors-${type}`,
                      label: KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type as KontrakAddendumAttachmentType] ?? type,
                      nomor: entry!.nomor,
                      tanggal: entry!.tanggal,
                    })),
                ]

                // Dokumen wajib yang belum diupload (file fisik).
                const missingTypes = (Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[])
                  .filter((type) => !(addendum?.attachments ?? []).some((a) => a.document_type === type))

                const submitBlockers = addendum ? getAddendumSubmitBlockers(addendum) : []
                const readyToSubmit = addendum ? isAddendumReadyToSubmit(addendum) : false
                const deltaNilai = addendum
                  ? formatDeltaNilai(addendum.nilai_kontrak_sebelum, addendum.nilai_kontrak_sesudah)
                  : null
                const deltaHari = addendum
                  ? formatDeltaHari(addendum.tgl_selesai_sebelum, addendum.tgl_selesai_sesudah)
                  : null

                return (
                  <>
                    <tr key={versionKey}>
                    <td>{version.label}</td>
                    <td>{version.nomor || '—'}</td>
                    <td>{formatTanggal(version.tanggal)}</td>
                    <td>
                      {formatNilai(version.nilai_kontrak)}
                      {deltaNilai ? <div className="hint-text">{deltaNilai}</div> : null}
                    </td>
                    <td>
                      {formatTanggal(version.tgl_selesai)}
                      {deltaHari ? <div className="hint-text">{deltaHari}</div> : null}
                    </td>
                    <td>
                      <Badge tone={ADDENDUM_STATUS_TONES[version.status] || 'neutral'}>
                        {version.status === 'utama' ? 'Kontrak Utama' : getAddendumStatusLabel(version.status)}
                      </Badge>
                    </td>
                    <td>
                      <div className="detail-inline-controls">
                        {numberedAttachments.length > 0 && (
                          <button
                            type="button"
                            className="neo-chip"
                            aria-expanded={expandedNumbersId === versionKey}
                            aria-label={`Lihat nomor dokumen ${version.label}`}
                            title="Lihat nomor dokumen"
                            onClick={() =>
                              setExpandedNumbersId((current) => (current === versionKey ? null : versionKey))
                            }
                          >
                            <ChevronDown
                              size={12}
                              style={{
                                transform: expandedNumbersId === versionKey ? 'rotate(180deg)' : undefined,
                              }}
                            />
                            <span>{numberedAttachments.length} nomor</span>
                          </button>
                        )}
                        {addendum && canSubmitAddendum(addendum) ? (
                          <Button
                            type="button"
                            variant="neutral"
                            size="sm"
                            disabled={!readyToSubmit || submitMutation.isPending}
                            title={
                              readyToSubmit
                                ? 'Ajukan addendum ke admin'
                                : `Belum dapat diajukan: ${submitBlockers.join('; ')}`
                            }
                            aria-label={`Ajukan ${version.label}`}
                            isLoading={submitMutation.isPending && submitMutation.variables === addendum.id}
                            onClick={() => submitMutation.mutate(addendum.id)}
                          >
                            <Send size={14} />
                            Ajukan
                          </Button>
                        ) : addendum?.attachments?.length ? (
                          <span className="hint-text">{addendum.attachments.length} lampiran</span>
                        ) : (
                          <span className="hint-text">—</span>
                        )}
                        {addendum && (
                          <Button
                            type="button"
                            variant="neutral"
                            size="sm"
                            aria-label={`Generate Paket Addendum ke-${addendum.addendum_ke}`}
                            onClick={() =>
                              setPaketAddendum({ id: addendum.id, ke: addendum.addendum_ke })
                            }
                          >
                            <FileSpreadsheet size={14} />
                            Generate Paket Addendum
                          </Button>
                        )}
                        {addendum && canEditAddendum(addendum) && (
                          <Button
                            type="button"
                            variant="neutral"
                            size="sm"
                            disabled={updateMutation.isPending || deleteMutation.isPending}
                            aria-label={`${addendum.status === 'ditolak' ? 'Perbaiki' : 'Edit'} ${version.label}`}
                            onClick={() => openEdit(addendum)}
                          >
                            <FileText size={14} />
                            {addendum.status === 'ditolak' ? 'Perbaiki' : 'Edit'}
                          </Button>
                        )}
                        {addendum && canEditAddendum(addendum) && missingTypes.length > 0 && (
                          <Button
                            type="button"
                            variant="neutral"
                            size="sm"
                            aria-expanded={uploadTargetId === addendum.id}
                            aria-label={`Lengkapi dokumen ${version.label}`}
                            onClick={() =>
                              setUploadTargetId((current) => (current === addendum.id ? null : addendum.id))
                            }
                          >
                            <Upload size={14} />
                            Lengkapi dokumen ({missingTypes.length})
                          </Button>
                        )}
                        {addendum && canEditAddendum(addendum) && (
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={deleteMutation.isPending}
                            aria-label={`Hapus ${version.label}`}
                            isLoading={deleteMutation.isPending && deleteMutation.variables === addendum.id}
                            onClick={() => {
                              if (window.confirm(`Yakin ingin menghapus draft Addendum ke-${addendum.addendum_ke}? Data lampiran dan draft akan hilang.`)) {
                                deleteMutation.mutate(addendum.id)
                              }
                            }}
                          >
                            <Trash2 size={14} />
                            Hapus
                          </Button>
                        )}
                      </div>
                      {addendum && canSubmitAddendum(addendum) && submitBlockers.length > 0 ? (
                        <p className="hint-text">
                          Belum dapat diajukan: {submitBlockers.join('; ')}.
                        </p>
                      ) : null}
                    </td>
                  </tr>
                  {expandedNumbersId === versionKey && numberedAttachments.length > 0 && (
                    <tr key={`${versionKey}-numbers`}>
                      <td colSpan={7}>
                        <ul className="stack stack--compact hint-text">
                          {numberedAttachments.map((attachment) => (
                            <li key={attachment.key}>
                              <strong>{attachment.label}:</strong> {attachment.nomor}
                              {attachment.tanggal ? ` · ${formatDate(attachment.tanggal)}` : ''}
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  )}
                  {addendum && canEditAddendum(addendum) && uploadTargetId === addendum.id && missingTypes.length > 0 && (
                    <tr key={`${versionKey}-uploads`}>
                      <td colSpan={7}>
                        <div className="stack stack--compact">
                          <p className="hint-text">
                            Unggah berkas dokumen yang belum ada. Nomor saja belum dihitung lengkap;
                            kesembilan berkas wajib terunggah sebelum addendum diajukan.
                          </p>
                          {missingTypes.map((type) => (
                            <div key={type} className="attach-row">
                              <div className="attach-row-head">
                                <Label className="field-group-label">{KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}</Label>
                                {type === 'cco' ? <span className="hint-text">PDF, XLS, atau XLSX</span> : <span className="hint-text">PDF</span>}
                              </div>
                              <div className="attach-row-fields">
                                <Input
                                  type="file"
                                  accept={type === 'cco' ? '.pdf,.xls,.xlsx' : '.pdf'}
                                  className="attach-file"
                                  aria-label={`Unggah berkas ${KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}`}
                                  disabled={uploadMutation.isPending}
                                  onChange={(event) => {
                                    const file = event.target.files?.[0]
                                    if (file) {
                                      const nomorVal = uploadMeta[`${addendum!.id}:${type}`]?.nomor ?? addendum?.attachment_nomors?.[type]?.nomor
                                      const tanggalVal = uploadMeta[`${addendum!.id}:${type}`]?.tanggal ?? addendum?.attachment_nomors?.[type]?.tanggal
                                      uploadMutation.mutate({
                                        addendumId: addendum!.id,
                                        type,
                                        file,
                                        nomor: nomorVal || undefined,
                                        tanggal: tanggalVal || undefined,
                                      })
                                      event.target.value = ''
                                    }
                                  }}
                                />
                                <Input
                                  placeholder="Nomor dokumen"
                                  aria-label={`Nomor dokumen ${KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}`}
                                  disabled={uploadMutation.isPending}
                                  value={uploadMeta[`${addendum!.id}:${type}`]?.nomor ?? addendum?.attachment_nomors?.[type]?.nomor ?? ''}
                                  onChange={(event) =>
                                    setUploadMeta((current) => ({
                                      ...current,
                                      [`${addendum!.id}:${type}`]: {
                                        ...current[`${addendum!.id}:${type}`],
                                        nomor: event.target.value,
                                      },
                                    }))
                                  }
                                />
                                <Input
                                  type="date"
                                  aria-label={`Tanggal dokumen ${KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}`}
                                  disabled={uploadMutation.isPending}
                                  value={uploadMeta[`${addendum!.id}:${type}`]?.tanggal ?? addendum?.attachment_nomors?.[type]?.tanggal ?? ''}
                                  onChange={(event) =>
                                    setUploadMeta((current) => ({
                                      ...current,
                                      [`${addendum!.id}:${type}`]: {
                                        ...current[`${addendum!.id}:${type}`],
                                        tanggal: event.target.value,
                                      },
                                    }))
                                  }
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                  </>
                )
              })}
            </tbody>
          </table>
      </div>

      {addendums.length ? (
        <div className="detail-section-full">
          <div className="detail-tab-header">
            <div className="detail-tab-header-left">
              <h2>Detail pengajuan</h2>
              <p>Ringkasan alasan, perubahan nilai, dan lampiran dokumen</p>
            </div>
          </div>

          <div className="stack stack--compact">
            {addendums.map((addendum) => {
              const deltaNilai = formatDeltaNilai(
                addendum.nilai_kontrak_sebelum,
                addendum.nilai_kontrak_sesudah,
              )
              const deltaHari = formatDeltaHari(
                addendum.tgl_selesai_sebelum,
                addendum.tgl_selesai_sesudah,
              )
              const submitBlockers = getAddendumSubmitBlockers(addendum)
              const showChecklist = canSubmitAddendum(addendum)

              return (
              <div key={addendum.id} className="detail-output-card">
                <div className="detail-output-card-head">
                  <div>
                    <div className="output-title">
                      Addendum ke-{addendum.addendum_ke}
                      {addendum.nomor_addendum ? ` — ${addendum.nomor_addendum}` : ''}
                    </div>
                    <div className="output-meta">
                      {KONTRAK_ADDENDUM_JENIS_OPTIONS.find((item) => item.value === addendum.jenis_addendum)?.label || addendum.jenis_addendum}
                      {' · '}
                      {formatDate(addendum.tanggal_addendum)}
                    </div>
                  </div>
                  <Badge tone={ADDENDUM_STATUS_TONES[addendum.status] || 'neutral'}>
                    {getAddendumStatusLabel(addendum.status)}
                  </Badge>
                </div>

                {addendum.status === 'ditolak' ? (
                  <div className="form-error" role="alert">
                    Ditolak admin
                    {addendum.alasan_penolakan ? `: ${addendum.alasan_penolakan}` : '.'}
                    {' '}Perbaiki data lalu ajukan kembali.
                  </div>
                ) : null}
                {addendum.status === 'diajukan' ? (
                  <p className="hint-text">Menunggu admin memproses pengajuan ini. Data terkunci selama diajukan.</p>
                ) : null}
                {addendum.status === 'diproses' ? (
                  <p className="hint-text">Sedang diproses admin. Data dan lampiran terkunci selama diproses.</p>
                ) : null}

                {addendum.alasan ? <p className="hint-text">{addendum.alasan}</p> : null}
                {addendum.deskripsi_perubahan ? <p className="hint-text">{addendum.deskripsi_perubahan}</p> : null}

                <div className="badge-row-inline">
                  <Badge tone="neutral">
                    Nilai: {formatNilai(addendum.nilai_kontrak_sebelum)} → {formatNilai(addendum.nilai_kontrak_sesudah)}
                    {deltaNilai ? ` (${deltaNilai})` : ''}
                  </Badge>
                  <Badge tone="neutral">
                    Selesai: {formatTanggal(addendum.tgl_selesai_sebelum)} → {formatTanggal(addendum.tgl_selesai_sesudah)}
                    {deltaHari ? ` (${deltaHari})` : ''}
                  </Badge>
                </div>

                {showChecklist ? (
                  <div className="stack stack--compact">
                    <p className="hint-text">
                      <strong>Checklist kelengkapan sebelum diajukan</strong>
                      {addendum.kelengkapan_override
                        ? ' — override kelengkapan aktif dari admin.'
                        : ' — nomor dan kesembilan berkas wajib lengkap.'}
                    </p>
                    <ul className="stack stack--compact hint-text">
                      {getAddendumChecklist(addendum).map((item) => (
                        <li key={item.key}>
                          {item.done ? '✓' : '✗'} <strong>{item.label}</strong>
                          {item.hint ? ` — ${item.hint}` : ''}
                        </li>
                      ))}
                    </ul>
                    {submitBlockers.length > 0 ? (
                      <p className="hint-text">Belum dapat diajukan: {submitBlockers.join('; ')}.</p>
                    ) : (
                      <p className="hint-text">Kelengkapan terpenuhi, addendum siap diajukan.</p>
                    )}
                    <div className="neo-form-actions">
                      <Button
                        type="button"
                        size="sm"
                        disabled={submitBlockers.length > 0 || submitMutation.isPending}
                        aria-label={`Ajukan Addendum ke-${addendum.addendum_ke}`}
                        isLoading={submitMutation.isPending && submitMutation.variables === addendum.id}
                        onClick={() => submitMutation.mutate(addendum.id)}
                      >
                        <Send size={14} />
                        Ajukan
                      </Button>
                      {canEditAddendum(addendum) ? (
                        <Button
                          type="button"
                          variant="neutral"
                          size="sm"
                          disabled={updateMutation.isPending || deleteMutation.isPending}
                          aria-label={`${addendum.status === 'ditolak' ? 'Perbaiki' : 'Edit'} Addendum ke-${addendum.addendum_ke}`}
                          onClick={() => openEdit(addendum)}
                        >
                          <FileText size={14} />
                          {addendum.status === 'ditolak' ? 'Perbaiki' : 'Edit'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {addendum.attachments?.length ? (
                  <div className="badge-row-inline">
                    {addendum.attachments.map((attachment) => (
                      <a
                        key={attachment.id}
                        href={attachment.url}
                        target="_blank"
                        rel="noreferrer"
                        className="neo-chip"
                        aria-label={`Buka lampiran ${attachment.label || attachment.name}`}
                      >
                        <ExternalLink size={12} />
                        <span>{attachment.label || attachment.name}</span>
                      </a>
                    ))}
                  </div>
                ) : null}
              </div>
              )
            })}
          </div>
        </div>
      ) : null}

      <div className="detail-section-full">
        <div className="detail-tab-header">
          <div className="detail-tab-header-left">
            <h2>{editingId ? 'Perbaiki addendum' : 'Pengajuan addendum baru'}</h2>
            <p>
              {editingId
                ? 'Perbaiki data addendum, simpan sebagai draft, lalu ajukan kembali ke admin'
                : 'Simpan draft terlebih dahulu; lampiran dapat dilengkapi bertahap dan wajib lengkap sebelum diajukan'}
            </p>
          </div>
          <div className="detail-inline-controls">
            <button
              type="button"
              className="detail-penerima-form-toggle"
              aria-expanded={formOpen}
              aria-label={formOpen ? 'Tutup form addendum' : 'Buka form addendum'}
              onClick={() => (formOpen ? closeForm() : openForm(undefined))}
            >
              <ChevronDown size={16} />
              <span>{formOpen ? 'Tutup form' : 'Buka form'}</span>
            </button>
          </div>
        </div>

        {formOpen && form ? (
          <form
            className="neo-form"
            onSubmit={(event) => {
              event.preventDefault()
              handleFormSubmit()
            }}
          >
            <div className="neo-form-grid">
              <FieldGroup label="Addendum ke">
                <Input
                  type="number"
                  min={1}
                  value={form.addendum_ke}
                  onChange={(event) =>
                    setForm((current) =>
                      current ? { ...current, addendum_ke: Number(event.target.value) } : current,
                    )
                  }
                />
              </FieldGroup>
              <FieldGroup label="Nomor addendum">
                <Input
                  value={form.nomor_addendum ?? ''}
                  placeholder="Boleh kosong saat draft, wajib sebelum diajukan"
                  aria-label="Nomor addendum"
                  onChange={(event) =>
                    setForm((current) =>
                      current ? { ...current, nomor_addendum: event.target.value } : current,
                    )
                  }
                />
              </FieldGroup>
              <FieldGroup label="Tanggal addendum">
                <Input
                  type="date"
                  value={form.tanggal_addendum}
                  onChange={(event) =>
                    setForm((current) =>
                      current ? { ...current, tanggal_addendum: event.target.value } : current,
                    )
                  }
                  required
                />
              </FieldGroup>
              <FieldGroup label="Jenis addendum">
                <select
                  className="neo-input"
                  value={form.jenis_addendum}
                  onChange={(event) =>
                    setForm((current) =>
                      current
                        ? { ...current, jenis_addendum: event.target.value as KontrakAddendumJenis }
                        : current,
                    )
                  }
                >
                  {KONTRAK_ADDENDUM_JENIS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </FieldGroup>
              <FieldGroup label="Nilai sebelum">
                <Input
                  inputMode="numeric"
                  value={formatRupiah(form.nilai_kontrak_sebelum)}
                  onChange={(event) =>
                    setForm((current) =>
                      current
                        ? { ...current, nilai_kontrak_sebelum: parseRupiah(event.target.value) }
                        : current,
                    )
                  }
                />
              </FieldGroup>
              <FieldGroup label="Nilai sesudah">
                <Input
                  inputMode="numeric"
                  value={formatRupiah(form.nilai_kontrak_sesudah)}
                  onChange={(event) =>
                    setForm((current) =>
                      current
                        ? { ...current, nilai_kontrak_sesudah: parseRupiah(event.target.value) }
                        : current,
                    )
                  }
                />
              </FieldGroup>
              <FieldGroup label="Tgl. selesai sebelum">
                <Input
                  type="date"
                  value={form.tgl_selesai_sebelum || ''}
                  onChange={(event) =>
                    setForm((current) =>
                      current ? { ...current, tgl_selesai_sebelum: event.target.value } : current,
                    )
                  }
                />
              </FieldGroup>
              <FieldGroup label="Tgl. selesai sesudah">
                <Input
                  type="date"
                  value={form.tgl_selesai_sesudah || ''}
                  onChange={(event) =>
                    setForm((current) =>
                      current ? { ...current, tgl_selesai_sesudah: event.target.value } : current,
                    )
                  }
                />
              </FieldGroup>
            </div>

            <FieldGroup label="Alasan (wajib)">
              <Textarea
                rows={3}
                required
                value={form.alasan || ''}
                onChange={(event) =>
                  setForm((current) => (current ? { ...current, alasan: event.target.value } : current))
                }
                placeholder="Jelaskan alasan pengajuan addendum"
              />
            </FieldGroup>

            {formatDeltaNilai(form.nilai_kontrak_sebelum, form.nilai_kontrak_sesudah) ||
            formatDeltaHari(form.tgl_selesai_sebelum, form.tgl_selesai_sesudah) ? (
              <p className="hint-text">
                Perubahan: nilai {formatNilai(form.nilai_kontrak_sebelum)} →{' '}
                {formatNilai(form.nilai_kontrak_sesudah)}
                {formatDeltaNilai(form.nilai_kontrak_sebelum, form.nilai_kontrak_sesudah)
                  ? ` (${formatDeltaNilai(form.nilai_kontrak_sebelum, form.nilai_kontrak_sesudah)})`
                  : ''}
                {' · '}selesai {formatTanggal(form.tgl_selesai_sebelum)} →{' '}
                {formatTanggal(form.tgl_selesai_sesudah)}
                {formatDeltaHari(form.tgl_selesai_sebelum, form.tgl_selesai_sesudah)
                  ? ` (${formatDeltaHari(form.tgl_selesai_sebelum, form.tgl_selesai_sesudah)})`
                  : ''}
              </p>
            ) : null}

            <FieldGroup label="Deskripsi perubahan">
              <Textarea
                rows={3}
                value={form.deskripsi_perubahan || ''}
                onChange={(event) =>
                  setForm((current) =>
                    current ? { ...current, deskripsi_perubahan: event.target.value } : current,
                  )
                }
                placeholder="Rincikan perubahan teknis, biaya, atau waktu"
              />
            </FieldGroup>

            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>
                  <Wand2 size={16} /> Buat nomor otomatis
                </h2>
                <p>
                  Nomor addendum dan lampiran dibuat dari urutan register dokumen. Nomor yang
                  dibuat tetapi form dibatalkan akan dibatalkan reservasinya.
                </p>
              </div>
            </div>

            <div className="neo-form-grid">
              <FieldGroup label="Jenis Nomor Addendum">
                <select
                  className="neo-input"
                  aria-label="Jenis Nomor Addendum"
                  value={jenisNomor}
                  disabled={generateMutation.isPending || formPending}
                  onChange={(event) =>
                    setJenisNomor(event.target.value as KodeJenisNomorAddendum)
                  }
                >
                  {KONTRAK_ADDENDUM_JENIS_NOMOR_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </FieldGroup>
            </div>
            <p className="hint-text">
              Default mengikuti kontrak induk: nomor berawalan 000.3.3/ berarti tender/seleksi
              (Add-T), selain itu pengadaan langsung (Add). Ubah bila jenis kontrak induk tidak
              terbaca dari nomornya.
            </p>

            <div className="neo-form-actions">
              <Button
                type="button"
                size="sm"
                isLoading={generateMutation.isPending}
                disabled={!form?.tanggal_addendum || generateMutation.isPending || formPending}
                aria-label="Buat nomor addendum dan lampiran otomatis"
                onClick={() => generateMutation.mutate()}
              >
                <Wand2 size={14} />
                <span>Buat {1 + Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES).length} nomor</span>
              </Button>
              {!form?.tanggal_addendum && (
                <span className="hint-text">Isi tanggal addendum terlebih dahulu</span>
              )}
            </div>

            {generateError ? (
              <div className="form-error" role="alert">
                {generateError}
              </div>
            ) : null}

            {generatedNumbers.length > 0 ? (
              <ul className="stack stack--compact">
                <li className="hint-text">
                  <strong>Nomor addendum:</strong> {generatedNumbers[0]}
                </li>
                {(Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[]).map((type, i) => (
                  <li key={type} className="hint-text">
                    <strong>{KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}:</strong> {generatedNumbers[i + 1]}
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>
                  <FileText size={16} /> Lampiran wajib
                </h2>
                <p>
                  Draft dapat disimpan tanpa berkas dan dilengkapi bertahap. Kesembilan berkas
                  wajib terunggah sebelum addendum diajukan; nomor saja belum dihitung lengkap.
                </p>
              </div>
            </div>

            <div className="stack stack--compact">
              {(Object.keys(KONTRAK_ADDENDUM_ATTACHMENT_TYPES) as KontrakAddendumAttachmentType[]).map((type) => (
                <div key={type} className="attach-row">
                  <div className="attach-row-head">
                    <Label className="field-group-label">{KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}</Label>
                    <span className="hint-text">
                      {editingUploadedTypes?.has(type)
                        ? 'Berkas sudah terunggah — pilih berkas baru untuk mengganti'
                        : type === 'cco'
                          ? 'PDF, XLS, atau XLSX'
                          : 'PDF'}
                    </span>
                  </div>
                  <div className="attach-row-fields">
                    <Input
                      type="file"
                      accept={type === 'cco' ? '.pdf,.xls,.xlsx' : '.pdf'}
                      className="attach-file"
                      aria-label={`Pilih berkas ${KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}`}
                      disabled={formPending}
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null
                        setAttachments((current) => ({
                          ...current,
                          [type]: {
                            file,
                            nomor: current[type]?.nomor ?? '',
                            tanggal: current[type]?.tanggal ?? '',
                          },
                        }))
                      }}
                    />
                    <Input
                      placeholder="Nomor dokumen"
                      aria-label={`Nomor dokumen ${KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}`}
                      disabled={formPending}
                      value={attachments[type]?.nomor ?? ''}
                      onChange={(event) =>
                        setAttachments((current) => ({
                          ...current,
                          [type]: {
                            file: current[type]?.file ?? null,
                            nomor: event.target.value,
                            tanggal: current[type]?.tanggal ?? '',
                          },
                        }))
                      }
                    />
                    <Input
                      type="date"
                      aria-label={`Tanggal dokumen ${KONTRAK_ADDENDUM_ATTACHMENT_TYPES[type]}`}
                      disabled={formPending}
                      value={attachments[type]?.tanggal ?? ''}
                      onChange={(event) =>
                        setAttachments((current) => ({
                          ...current,
                          [type]: {
                            file: current[type]?.file ?? null,
                            nomor: current[type]?.nomor ?? '',
                            tanggal: event.target.value,
                          },
                        }))
                      }
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="neo-form-actions">
              <Button
                type="submit"
                disabled={formPending}
                isLoading={editingId ? updateMutation.isPending : createMutation.isPending}
              >
                {editingId ? 'Simpan perbaikan' : 'Simpan draft addendum'}
              </Button>
              <Button type="button" variant="neutral" disabled={formPending} onClick={closeForm}>
                Batal
              </Button>
            </div>
          </form>
        ) : (
          <p className="hint-text">
            Buka form untuk membuat pengajuan addendum baru. Setelah draft tersimpan, gunakan tombol Ajukan pada tabel versi.
          </p>
        )}
      </div>

      {paketAddendum ? (
        <GeneratePaketAddendumDialog
          key={paketAddendum.id}
          addendumId={paketAddendum.id}
          addendumKe={paketAddendum.ke}
          onClose={() => setPaketAddendum(null)}
        />
      ) : null}
    </div>
  )
}