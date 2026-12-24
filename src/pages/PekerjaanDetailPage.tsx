import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { AlertTriangle, ArrowLeft, Camera, ChevronDown, Download, Edit3, FileSpreadsheet, FileText, FileUp, FolderOpen, History, Link2, Lock, LockOpen, MapPin, MessageSquareText, Printer, RefreshCcw, Shield, Trash2, Upload, X } from 'lucide-react'
import { PekerjaanBerkasTab } from '@/components/PekerjaanBerkasTab'
import { ImportPenerimaDialog } from '@/components/ImportPenerimaDialog'
import {
  createOutput,
  createPenerima,
  createTiket,
  deleteFoto,
  deleteOutput,
  deletePenerima,
  formatApiError,
  getAppSettings,
  getPenerimaByPekerjaan,
  getPekerjaanDetail,
  getPekerjaanProgressEstimasi,
  getTiketList,
  updateFoto,
  updateOutput,
  updatePenerima,
  validateKoordinat,
} from '@/lib/api'
import { formatCurrency, formatDate, formatDateTime, formatNumber, formatPercent } from '@/lib/format'
import { KoordinatMapPicker } from '@/components/KoordinatMapPicker'
import { KontrakAddendumTab } from '@/components/KontrakAddendumTab'
import { PekerjaanProgressEstimasiTab } from '@/components/PekerjaanProgressEstimasiTab'
import { extractCoordinates } from '@/lib/image-gps-utils'
import { formatKoordinatDisplay, hasParsableKoordinat } from '@/lib/koordinat-utils'
import { DISCLAIMER_LAPORAN } from '@/lib/disclaimer-laporan'
import { resolveFotoStatus, statusFotoText, statusFotoTone } from '@/lib/foto-status'
import {
  isFotoKoordinatInvalid,
  summarizeFotoKoordinatStatus,
} from '@/lib/foto-koordinat-status'
import { formatPekerjaanLokasi } from '@pengawas/shared/wilayah-fields'
import {
  AnchorButton,
  Badge,
  Button,
  cn,
  AlertModal,
  ConfirmModal,
  DetailProgressFill,
  DetailRow,
  EmptyState,
  FieldGroup,
  Input,
  LoadingRow,
  PhotoMatrix,
  Spinner,
  StatusChip,
  Textarea,
} from '@/components/ui'
import { trackPengawasEvent } from '@/lib/analytics/visitor-events'
import { enqueueFotoUpload } from '@/lib/foto-upload-queue'
import { exportPenerimaExcel, exportPenerimaPdf } from '@/lib/penerima-export'
import { shouldQueueAfterFailedUpload, uploadFotoWithRetry } from '@/lib/resilient-foto-upload'
import { fotoUploadQueueKey } from '@/hooks/useFotoUploadQueue'
import type { Foto, Output, PekerjaanDetail, Penerima, Tiket } from '@/lib/types'

type DetailTab = 'ringkasan' | 'output' | 'penerima' | 'foto' | 'berkas' | 'progress' | 'addendum' | 'tiket'

type PenerimaFormState = {
  nama: string
  jumlah_jiwa: string
  nik: string
  alamat: string
  is_komunal: boolean
}

const penerimaSchema = z.object({
  nama: z.string().min(1, "Nama wajib diisi"),
  jumlah_jiwa: z.string().optional(),
  nik: z.string().optional(),
  alamat: z.string().optional(),
  is_komunal: z.boolean(),
}).refine((data) => {
  if (!data.is_komunal) {
    return data.jumlah_jiwa && data.nik && data.jumlah_jiwa.trim() !== '' && data.nik.trim() !== ''
  }
  return true
}, {
  message: "Jumlah jiwa dan NIK wajib diisi untuk penerima individu",
  path: ["jumlah_jiwa"],
})

type UploadTarget = {
  output: Output
  slot: string
  penerima?: Penerima | undefined
  /** Ganti foto existing (update file), bukan create baru */
  replaceFotoId?: number
  existingUnitIndex?: number | null | undefined
}

type MetricTone = 'neutral' | 'warning' | 'danger' | 'success' | 'info'

const OUTPUT_KOMPONEN_OPTIONS = [
  'Sambungan Rumah',
  'MCK',
  'MCK Individu',
  'MCK Komunal',
  'Pipa',
  'Kran Umum',
  'Hidran Umum',
  'Broncaptering',
  'Reservoir',
  'Tangki Septik Individu',
  'Tangki Septik Komunal',
  'Sumur Bor',
  'Pompa',
] as const

const OUTPUT_SATUAN_OPTIONS = ['Unit', 'Meter', 'Meter Persegi', 'Meter Kubik'] as const

const DETAIL_TABS: Array<{ id: DetailTab; label: string; icon: ReactNode }> = [
  { id: 'ringkasan', label: 'Ringkasan', icon: <Shield size={14} /> },
  { id: 'output', label: 'Output', icon: <FileText size={14} /> },
  { id: 'penerima', label: 'Penerima', icon: <FileText size={14} /> },
  { id: 'foto', label: 'Foto', icon: <Camera size={14} /> },
  { id: 'berkas', label: 'Berkas', icon: <FolderOpen size={14} /> },
  { id: 'progress', label: 'Progress', icon: <RefreshCcw size={14} /> },
  { id: 'addendum', label: 'Addendum', icon: <History size={14} /> },
  { id: 'tiket', label: 'Tiket', icon: <MessageSquareText size={14} /> },
]

const FOTO_SLOTS = ['0%', '25%', '50%', '75%', '100%'] as const

const EMPTY_PENERIMA_FORM: PenerimaFormState = {
  nama: '',
  jumlah_jiwa: '',
  nik: '',
  alamat: '',
  is_komunal: false,
}

const TIKET_KATEGORI_OPTIONS = [
  { value: 'other', label: 'Umum' },
  { value: 'bug', label: 'Bug' },
  { value: 'request', label: 'Request' },
  { value: 'lapangan', label: 'Lapangan' },
  { value: 'document', label: 'Dokumen' },
] as const

const TIKET_PRIORITAS_OPTIONS = [
  { value: 'low', label: 'Rendah' },
  { value: 'medium', label: 'Sedang' },
  { value: 'high', label: 'Tinggi' },
] as const

const TIKET_KATEGORI_PRIORITAS: Record<(typeof TIKET_KATEGORI_OPTIONS)[number]['value'], (typeof TIKET_PRIORITAS_OPTIONS)[number]['value']> = {
  other: 'low',
  bug: 'high',
  request: 'medium',
  lapangan: 'high',
  document: 'medium',
}

const tiketSchema = z.object({
  subjek: z.string().min(1, 'Subjek wajib diisi'),
  deskripsi: z.string().min(1, 'Deskripsi wajib diisi'),
  kategori: z.enum(['bug', 'request', 'lapangan', 'document', 'other']),
  prioritas: z.enum(['low', 'medium', 'high']),
})

type TiketFormValues = z.infer<typeof tiketSchema>

const EMPTY_TIKET_FORM: TiketFormValues = {
  subjek: '',
  deskripsi: '',
  kategori: 'other',
  prioritas: 'low',
}

export function PekerjaanDetailPage() {
  const { pekerjaanId: rawPekerjaanId } = useParams()
  const pekerjaanId = Number(rawPekerjaanId)
  const queryClient = useQueryClient()
  const uploadInputRef = useRef<HTMLInputElement>(null)
  const tiketFileRef = useRef<HTMLInputElement>(null)

  const [activeTab, setActiveTab] = useState<DetailTab>('ringkasan')
  const [previewPhotos, setPreviewPhotos] = useState<Foto[]>([])
  const [previewIndex, setPreviewIndex] = useState(0)
  const currentPreviewFoto = previewPhotos[previewIndex] || null
  const [deleteFotoTarget, setDeleteFotoTarget] = useState<Foto | null>(null)
  const [deletePenerimaTarget, setDeletePenerimaTarget] = useState<Penerima | null>(null)
  const [selectedPenerimaIds, setSelectedPenerimaIds] = useState<number[]>([])
  const [selectedFotoIds, setSelectedFotoIds] = useState<number[]>([])
  const [bulkDeletePenerimaOpen, setBulkDeletePenerimaOpen] = useState(false)
  const [bulkDeleteFotoOpen, setBulkDeleteFotoOpen] = useState(false)
  const [fotoKoordinatFilter, setFotoKoordinatFilter] = useState<'all' | 'invalid'>('all')
  const [importPenerimaOpen, setImportPenerimaOpen] = useState(false)
  const [uploadTarget, setUploadTarget] = useState<UploadTarget | null>(null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [uploadKoordinat, setUploadKoordinat] = useState('')
  const [extractionStatus, setExtractionStatus] = useState<string | null>(null)
  const [koordinatValidation, setKoordinatValidation] = useState<{
    valid: boolean
    message: string
    loading: boolean
  } | null>(null)
  const [uploadErrorMessage, setUploadErrorMessage] = useState<string | null>(null)
  const [editingPenerimaId, setEditingPenerimaId] = useState<number | null>(null)
  const [penerimaFormOpen, setPenerimaFormOpen] = useState(false)
  const [tiketFormOpen, setTiketFormOpen] = useState(false)
  const [tiketAttachment, setTiketAttachment] = useState<File | null>(null)
  const [attachFotoTarget, setAttachFotoTarget] = useState<Foto | null>(null)
  const [attachKomponenId, setAttachKomponenId] = useState('')
  const [attachPenerimaId, setAttachPenerimaId] = useState('')
  const [attachErrorMessage, setAttachErrorMessage] = useState<string | null>(null)
  /** Edit koordinat foto existing (invalid GPS) — seperti www/bun, tanpa ganti file */
  const [editFotoTarget, setEditFotoTarget] = useState<Foto | null>(null)
  const [editKoordinat, setEditKoordinat] = useState('')
  const [editExtractionStatus, setEditExtractionStatus] = useState<string | null>(null)
  const [editKoordinatValidation, setEditKoordinatValidation] = useState<{
    valid: boolean
    message: string
    loading: boolean
  } | null>(null)
  const [editErrorMessage, setEditErrorMessage] = useState<string | null>(null)
  const [penerimaUnlocked, setPenerimaUnlocked] = useState(
    () => typeof sessionStorage !== 'undefined' && !!sessionStorage.getItem('penerima_session_pin'),
  )
  const [pinDialogOpen, setPinDialogOpen] = useState(false)
  const [pinInput, setPinInput] = useState('')
  const [pinError, setPinError] = useState(false)

  const [savedPin, setSavedPin] = useState(() => '123456')

  useEffect(() => {
    let cancelled = false
    getAppSettings()
      .then((settings) => {
        if (cancelled) return
        const pin = settings?.find((s) => s.key === 'penerima_pin')?.value ?? '123456'
        setSavedPin(pin)
      })
      .catch(() => {
        if (cancelled) return
        setSavedPin('123456')
      })
    return () => { cancelled = true }
  }, [])

  function handleTogglePenerimaUnlockRequest() {
    if (penerimaUnlocked) {
      sessionStorage.removeItem('penerima_session_pin')
      setPenerimaUnlocked(false)
      queryClient.invalidateQueries({ queryKey: ['penerima', 'detail', pekerjaanId] })
    } else {
      setPinError(false)
      setPinInput('')
      setPinDialogOpen(true)
    }
  }

  function handlePinSubmit() {
    if (pinInput === savedPin) {
      sessionStorage.setItem('penerima_session_pin', pinInput)
      setPenerimaUnlocked(true)
      setPinDialogOpen(false)
      setPinInput('')
      setPinError(false)
      // Fetch unmasked penerima data after unlock
      queryClient.invalidateQueries({ queryKey: ['penerima', 'detail', pekerjaanId] })
    } else {
      setPinError(true)
    }
  }

  const penerimaForm = useForm({
    resolver: zodResolver(penerimaSchema),
    defaultValues: EMPTY_PENERIMA_FORM,
  })

  const tiketForm = useForm({
    resolver: zodResolver(tiketSchema),
    defaultValues: EMPTY_TIKET_FORM,
  })

  const { register, handleSubmit, watch, reset: resetPenerimaFormHook, setValue, formState: { errors } } = penerimaForm
  const {
    register: registerTiket,
    handleSubmit: handleSubmitTiket,
    watch: watchTiket,
    reset: resetTiketFormHook,
    setValue: setTiketValue,
    formState: { errors: tiketErrors },
  } = tiketForm
  const isKomunal = watch('is_komunal') as boolean
  const tiketKategori = watchTiket('kategori')
  const showTiketAttachment = tiketKategori === 'lapangan' || tiketKategori === 'document'
  const [progressErrorMessage, setProgressErrorMessage] = useState<string | null>(null)
  const [editingOutputId, setEditingOutputId] = useState<number | null>(null)
  const [outputForm, setOutputForm] = useState({
    komponen: '',
    satuan: '',
    volume: '',
    penerima_is_optional: false,
  })
  const [deleteOutputTarget, setDeleteOutputTarget] = useState<Output | null>(null)

  function closePhotoPreview() {
    setPreviewPhotos([])
    setPreviewIndex(0)
  }

  function openPhotoPreview(photos: Foto[], startIndex: number = 0) {
    if (!photos.length) return
    setPreviewPhotos(photos)
    setPreviewIndex(Math.max(0, Math.min(startIndex, photos.length - 1)))
  }

  // Keyboard support for photo preview (ESC + arrows for next/prev when multiple photos in slot)
  useEffect(() => {
    if (!currentPreviewFoto) return

    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        closePhotoPreview()
      }
      if (previewPhotos.length > 1) {
        if (e.key === 'ArrowLeft') {
          setPreviewIndex((i) => (i - 1 + previewPhotos.length) % previewPhotos.length)
        }
        if (e.key === 'ArrowRight') {
          setPreviewIndex((i) => (i + 1) % previewPhotos.length)
        }
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [currentPreviewFoto, previewPhotos.length])

  // Auto extract coordinates when a file is selected for upload
  useEffect(() => {
    if (!uploadFile || !uploadTarget) return

    setExtractionStatus('Mencoba mengekstrak koordinat dari foto...')

    extractCoordinates(uploadFile)
      .then((coords) => {
        if (coords) {
          setUploadKoordinat(coords)
          setExtractionStatus('Koordinat berhasil diekstrak.')
        } else {
          setExtractionStatus('Tidak ada koordinat yang ditemukan pada foto.')
        }
      })
      .catch((err) => {
        console.error('Extraction error:', err)
        setExtractionStatus('Gagal mengekstrak koordinat.')
      })
  }, [uploadFile, uploadTarget])

  useEffect(() => {
    if (!uploadTarget || !uploadKoordinat.trim()) {
      setKoordinatValidation(null)
      return
    }

    let cancelled = false
    setKoordinatValidation({ valid: false, message: 'Memvalidasi koordinat...', loading: true })

    const timer = window.setTimeout(() => {
      validateKoordinat(pekerjaanId, uploadKoordinat)
        .then((result) => {
          if (cancelled) return
          setKoordinatValidation({
            valid: Boolean(result.validasi_koordinat),
            message: result.validasi_koordinat_message || 'Validasi selesai.',
            loading: false,
          })
        })
        .catch(() => {
          if (cancelled) return
          setKoordinatValidation({
            valid: false,
            message: 'Gagal memvalidasi koordinat.',
            loading: false,
          })
        })
    }, 400)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [uploadKoordinat, uploadTarget, pekerjaanId])

  useEffect(() => {
    if (!editFotoTarget || !editKoordinat.trim()) {
      setEditKoordinatValidation(null)
      return
    }

    let cancelled = false
    setEditKoordinatValidation({ valid: false, message: 'Memvalidasi koordinat...', loading: true })

    const timer = window.setTimeout(() => {
      validateKoordinat(pekerjaanId, editKoordinat)
        .then((result) => {
          if (cancelled) return
          setEditKoordinatValidation({
            valid: Boolean(result.validasi_koordinat),
            message: result.validasi_koordinat_message || 'Validasi selesai.',
            loading: false,
          })
        })
        .catch(() => {
          if (cancelled) return
          setEditKoordinatValidation({
            valid: false,
            message: 'Gagal memvalidasi koordinat.',
            loading: false,
          })
        })
    }, 400)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [editKoordinat, editFotoTarget, pekerjaanId])

  // Sama seperti mobile: koordinat di luar desa tetap boleh diunggah/disimpan,
  // status invalid hanya sebagai catatan (validasi_koordinat=false di server).
  const canSubmitFotoUpload = useMemo(
    () =>
      Boolean(uploadFile) &&
      hasParsableKoordinat(uploadKoordinat) &&
      Boolean(koordinatValidation) &&
      koordinatValidation?.loading === false,
    [uploadFile, uploadKoordinat, koordinatValidation],
  )

  const canSubmitEditKoordinat = useMemo(
    () =>
      Boolean(editFotoTarget) &&
      hasParsableKoordinat(editKoordinat) &&
      Boolean(editKoordinatValidation) &&
      editKoordinatValidation?.loading === false,
    [editFotoTarget, editKoordinat, editKoordinatValidation],
  )

  function openEditFotoKoordinat(foto: Foto) {
    setEditFotoTarget(foto)
    setEditKoordinat(foto.koordinat?.trim() || '')
    setEditExtractionStatus(null)
    setEditErrorMessage(null)
    setEditKoordinatValidation(null)
  }

  function closeEditFotoKoordinat() {
    setEditFotoTarget(null)
    setEditKoordinat('')
    setEditExtractionStatus(null)
    setEditErrorMessage(null)
    setEditKoordinatValidation(null)
  }

  useEffect(() => {
    if (!tiketKategori) return
    setTiketValue('prioritas', TIKET_KATEGORI_PRIORITAS[tiketKategori], { shouldDirty: true })
    if (tiketKategori !== 'lapangan' && tiketKategori !== 'document') {
      setTiketAttachment(null)
      if (tiketFileRef.current) {
        tiketFileRef.current.value = ''
      }
    }
  }, [tiketKategori, setTiketValue])

  const pekerjaanQuery = useQuery({
    queryKey: ['pekerjaan', 'detail', pekerjaanId],
    queryFn: () => getPekerjaanDetail(pekerjaanId),
    enabled: Number.isFinite(pekerjaanId),
    staleTime: 45_000,
    refetchOnWindowFocus: false,
  })

  const tiketQuery = useQuery({
    queryKey: ['tiket', 'list', { pekerjaanId }],
    queryFn: () => getTiketList({ pekerjaan_id: pekerjaanId, per_page: 15 }),
    // Hanya fetch saat tab tiket aktif
    enabled: Number.isFinite(pekerjaanId) && activeTab === 'tiket',
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  })

  const pekerjaan = pekerjaanQuery.data as PekerjaanDetail | undefined

  useEffect(() => {
    if (!pekerjaan || !Number.isFinite(pekerjaanId)) {
      return
    }

    void trackPengawasEvent('pekerjaan_view', {
      pekerjaan_id: pekerjaanId,
      nama: pekerjaan.nama_paket,
    })
  }, [pekerjaan, pekerjaanId])

  const fotoList = pekerjaan?.foto ?? []
  const outputList = pekerjaan?.output ?? []

  const { data: penerimaApiRes } = useQuery({
    queryKey: ['penerima', 'detail', pekerjaanId],
    queryFn: () => getPenerimaByPekerjaan(pekerjaanId, { per_page: -1 }),
    enabled: Number.isFinite(pekerjaanId),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  })

  const penerimaList = penerimaApiRes
    ? penerimaApiRes.data
    : (pekerjaan?.penerima ?? [])
  const tiketList = tiketQuery.data?.data ?? []
  const totalFoto = fotoList.length
  const fotoKoordinatSummary = useMemo(() => summarizeFotoKoordinatStatus(fotoList), [fotoList])
  const invalidFotos = useMemo(() => fotoList.filter((f) => isFotoKoordinatInvalid(f)), [fotoList])
  const totalPenerima = penerimaList.length
  const tahunAnggaran = useMemo(() => {
    const fromKegiatan = Number(pekerjaan?.kegiatan?.tahun_anggaran)
    return Number.isFinite(fromKegiatan) && fromKegiatan > 0 ? fromKegiatan : new Date().getFullYear()
  }, [pekerjaan?.kegiatan?.tahun_anggaran])

  const progressEstimasiQuery = useQuery({
    queryKey: ['pekerjaan', 'progress-estimasi', pekerjaanId, tahunAnggaran],
    queryFn: () => getPekerjaanProgressEstimasi(pekerjaanId, tahunAnggaran),
    enabled:
      Number.isFinite(pekerjaanId) &&
      Boolean(pekerjaan) &&
      (activeTab === 'ringkasan' || activeTab === 'progress'),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })

  const kontrakId = useMemo(() => {
    const kontrakList = pekerjaan?.kontrak
    if (!Array.isArray(kontrakList) || kontrakList.length === 0) return null

    const first = kontrakList[0] as { id?: number | string }
    const parsed = Number(first.id)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  }, [pekerjaan?.kontrak])

  const addendumCount = useMemo(() => {
    const kontrakList = pekerjaan?.kontrak
    if (!Array.isArray(kontrakList)) return null
    let total = 0
    let known = false
    for (const kontrak of kontrakList as Array<{ addendums?: unknown }>) {
      if (Array.isArray(kontrak?.addendums)) {
        known = true
        total += kontrak.addendums.length
      }
    }
    return known ? total : null
  }, [pekerjaan?.kontrak])

  const progressValue = Number(
    progressEstimasiQuery.data?.data?.fisik?.latest_realisasi ?? pekerjaan?.progress_total ?? 0,
  )
  const statusFoto = resolveFotoStatus(pekerjaan)

  const kegiatanLabel = pickFirstText([
    pekerjaan?.kegiatan?.nama_sub_kegiatan,
    pekerjaan?.kegiatan?.nama_kegiatan,
    recordText(pekerjaan?.kegiatan, 'nama_program'),
  ])
  const tahunLabel = pickFirstText([
    stringValue(pekerjaan?.kegiatan?.tahun_anggaran),
    recordText(pekerjaan?.kegiatan, 'tahun_anggaran'),
  ])
  const lokasiLabel = formatPekerjaanLokasi(pekerjaan, { empty: '' }) || undefined
  const pengawasLabel = pickFirstText([
    pekerjaan?.pengawas?.nama,
    recordText(pekerjaan, 'pengawas_nama'),
  ])
  const pendampingLabel = pickFirstText([
    pekerjaan?.pendamping?.nama,
    recordText(pekerjaan, 'pendamping_nama'),
  ])
  const sourceBadges = normalizeArray(pekerjaan?.assignment_sources)

  useEffect(() => {
    if (isKomunal) {
      setValue('jumlah_jiwa', '')
      setValue('nik', '')
    }
  }, [isKomunal, setValue])

  const outputPhotoMatrix = useMemo(() => {
    const matrix: { output: Output; slots: { slot: string; foto: Foto | undefined }[]; count: number; penerima?: Penerima | undefined }[] = []

    outputList.forEach((output) => {
      if (output.penerima_is_optional) {
        // Komunal
        const slots = FOTO_SLOTS.map((slot) => {
          const foto = fotoList.find(
            (item) =>
              item.komponen_id === output.id &&
              normalizeFotoProgress(item.keterangan) === slot &&
              !item.penerima_id,
          )
          return { slot, foto }
        })
        matrix.push({
          output,
          slots,
          count: fotoList.filter((item) => item.komponen_id === output.id && !item.penerima_id).length,
        })
      } else {
        // Individual
        if (penerimaList.length === 0) {
          const slots = FOTO_SLOTS.map((slot) => {
            const foto = fotoList.find(
              (item) =>
                item.komponen_id === output.id &&
                normalizeFotoProgress(item.keterangan) === slot &&
                !item.penerima_id,
            )
            return { slot, foto }
          })
          matrix.push({
            output,
            slots,
            count: fotoList.filter((item) => item.komponen_id === output.id && !item.penerima_id).length,
          })
        } else {
          penerimaList.forEach((penerima) => {
            const slots = FOTO_SLOTS.map((slot) => {
              const foto = fotoList.find(
                (item) =>
                  item.komponen_id === output.id &&
                  item.penerima_id === penerima.id &&
                  normalizeFotoProgress(item.keterangan) === slot,
              )
              return { slot, foto }
            })
            matrix.push({
              output,
              slots,
              penerima,
              count: fotoList.filter((item) => item.komponen_id === output.id && item.penerima_id === penerima.id).length,
            })
          })
        }
      }
    })

    return matrix
  }, [fotoList, outputList, penerimaList])

  const filteredOutputPhotoMatrix = useMemo(() => {
    if (fotoKoordinatFilter !== 'invalid') return outputPhotoMatrix
    return outputPhotoMatrix.filter((entry) =>
      entry.slots.some((slot) => slot.foto && isFotoKoordinatInvalid(slot.foto)),
    )
  }, [outputPhotoMatrix, fotoKoordinatFilter])

  const orphanFotos = useMemo(() => {
    const knownOutputIds = new Set(outputList.map((output) => output.id))
    return fotoList.filter((foto) => {
      const komponenId = Number(foto.komponen_id ?? 0)
      return !komponenId || !knownOutputIds.has(komponenId)
    })
  }, [fotoList, outputList])

  const attachTargetOutput = useMemo(
    () => outputList.find((output) => String(output.id) === attachKomponenId),
    [outputList, attachKomponenId],
  )
  const attachNeedsPenerima = Boolean(attachTargetOutput && !attachTargetOutput.penerima_is_optional)

  function openAttachFoto(foto: Foto) {
    if (outputList.length === 0) {
      setAttachErrorMessage('Belum ada komponen tersedia. Tambahkan output dulu di tab Output.')
      return
    }
    setAttachErrorMessage(null)
    setAttachFotoTarget(foto)
    setAttachKomponenId(String(outputList[0]?.id ?? ''))
    setAttachPenerimaId('')
  }

  function closeAttachFoto() {
    setAttachFotoTarget(null)
    setAttachKomponenId('')
    setAttachPenerimaId('')
    setAttachErrorMessage(null)
  }

  function resetPenerimaForm() {
    setEditingPenerimaId(null)
    resetPenerimaFormHook(EMPTY_PENERIMA_FORM)
  }

  function resetTiketForm() {
    resetTiketFormHook(EMPTY_TIKET_FORM)
    setTiketAttachment(null)
    if (tiketFileRef.current) {
      tiketFileRef.current.value = ''
    }
  }

  function handleTiketSubmit(values: TiketFormValues) {
    createTiketMutation.mutate({
      pekerjaan_id: pekerjaanId,
      subjek: values.subjek.trim(),
      deskripsi: values.deskripsi.trim(),
      kategori: values.kategori,
      prioritas: values.prioritas,
      attachment: tiketAttachment,
    })
  }

  function resetOutputForm() {
    setEditingOutputId(null)
    setOutputForm({
      komponen: '',
      satuan: '',
      volume: '',
      penerima_is_optional: false,
    })
  }

  function handleEditOutput(output: Output) {
    setEditingOutputId(output.id)
    setOutputForm({
      komponen: output.komponen || '',
      satuan: output.satuan || '',
      volume: String(output.volume || ''),
      penerima_is_optional: Boolean(output.penerima_is_optional),
    })
    setActiveTab('output')
  }

  function handleOutputSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const komponen = outputForm.komponen.trim()
    if (!komponen) return

    const payload: OutputPayload = {
      pekerjaan_id: pekerjaanId,
      komponen,
      penerima_is_optional: outputForm.penerima_is_optional,
    }

    const satuan = outputForm.satuan.trim()
    if (satuan) {
      payload.satuan = satuan
    }

    const volume = outputForm.volume.trim()
    if (volume) {
      payload.volume = volume
    }

    if (editingOutputId) {
      updateOutputMutation.mutate({ id: editingOutputId, input: payload })
    } else {
      createOutputMutation.mutate(payload)
    }
  }

  function handleEditPenerima(penerima: Penerima) {
    setEditingPenerimaId(penerima.id)
    resetPenerimaFormHook({
      nama: penerima.nama || '',
      jumlah_jiwa: stringValue(penerima.jumlah_jiwa),
      nik: penerima.nik || '',
      alamat: penerima.alamat || '',
      is_komunal: Boolean(penerima.is_komunal),
    })
    setPenerimaFormOpen(true)
    setActiveTab('penerima')
  }

  async function handleExportPenerima(format: 'excel' | 'pdf') {
    if (!penerimaList.length) {
      alert('Tidak ada data penerima untuk diekspor')
      return
    }

    try {
      const options = pekerjaan?.nama_paket
        ? { pekerjaanName: pekerjaan.nama_paket }
        : undefined
      if (format === 'excel') {
        await exportPenerimaExcel(penerimaList, options)
      } else {
        exportPenerimaPdf(penerimaList, options)
      }
    } catch (error) {
      console.error('Failed to export penerima:', error)
      alert(format === 'excel' ? 'Gagal mengekspor Excel' : 'Gagal mengekspor PDF')
    }
  }

  function openUploadTarget(output: Output, slot: string, penerima?: Penerima | undefined) {
    if (penerima !== undefined) {
      setUploadTarget({ output, slot, penerima })
    } else {
      setUploadTarget({ output, slot })
    }
    setUploadFile(null)
    setUploadKoordinat('')
    setExtractionStatus(null)
    setKoordinatValidation(null)
    if (uploadInputRef.current) {
      uploadInputRef.current.value = ''
    }
  }

  function handlePenerimaSubmit(data: any) {
    const typed: PenerimaFormState = data
    const nama = typed.nama.trim()
    if (!nama) return

    const payload: PenerimaPayload = {
      pekerjaan_id: pekerjaanId,
      nama,
      is_komunal: typed.is_komunal,
    }

    const alamat = typed.alamat.trim()
    if (alamat) {
      payload.alamat = alamat
    }

    if (!typed.is_komunal) {
      const jumlahJiwa = normalizeOptionalNumber(typed.jumlah_jiwa)
      if (jumlahJiwa !== undefined) {
        payload.jumlah_jiwa = jumlahJiwa
      }

      const nik = typed.nik.trim()
      if (nik) {
        payload.nik = nik
      }
    }

    if (editingPenerimaId) {
      updatePenerimaMutation.mutate({ id: editingPenerimaId, input: payload })
    } else {
      createPenerimaMutation.mutate(payload)
    }
  }

  const createPenerimaMutation = useMutation({
    mutationFn: (input: PenerimaPayload) => createPenerima(input),
    onSuccess: async () => {
      resetPenerimaForm()
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
  })

  const updatePenerimaMutation = useMutation({
    mutationFn: ({ id, input }: { id: number; input: PenerimaPayload }) => updatePenerima(id, input),
    onSuccess: async () => {
      resetPenerimaForm()
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
  })

  const deletePenerimaMutation = useMutation({
    mutationFn: (penerimaId: number) => deletePenerima(penerimaId),
    onSuccess: async () => {
      setDeletePenerimaTarget(null)
      setSelectedPenerimaIds((current) =>
        deletePenerimaTarget ? current.filter((id) => id !== deletePenerimaTarget.id) : current,
      )
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
  })

  const bulkDeletePenerimaMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      const results = await Promise.allSettled(ids.map((id) => deletePenerima(id)))
      const failed = results.filter((r) => r.status === 'rejected').length
      return { ok: results.length - failed, failed }
    },
    onSuccess: async () => {
      setBulkDeletePenerimaOpen(false)
      setSelectedPenerimaIds([])
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
  })

  const createOutputMutation = useMutation({
    mutationFn: (input: OutputPayload) => createOutput(input),
    onSuccess: async () => {
      resetOutputForm()
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
  })

  const updateOutputMutation = useMutation({
    mutationFn: ({ id, input }: { id: number; input: OutputPayload }) => updateOutput(id, input),
    onSuccess: async () => {
      resetOutputForm()
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
  })

  const deleteOutputMutation = useMutation({
    mutationFn: (outputId: number) => deleteOutput(outputId),
    onSuccess: async () => {
      setDeleteOutputTarget(null)
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
  })

  const createTiketMutation = useMutation({
    mutationFn: (input: {
      pekerjaan_id: number
      subjek: string
      deskripsi: string
      kategori: string
      prioritas: string
      attachment?: File | null | undefined
    }) => createTiket(input),
    onSuccess: async () => {
      resetTiketForm()
      setTiketFormOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['tiket', 'list', { pekerjaanId }] })
    },
  })

  const uploadFotoMutation = useMutation({
    mutationFn: async (input: {
      file: File
      output: Output
      slot: string
      penerima?: Penerima | undefined
      koordinat: string
      replaceFotoId?: number
      existingUnitIndex?: number | null
    }) => {
      const formData = new FormData()
      formData.append('pekerjaan_id', String(pekerjaanId))
      formData.append('komponen_id', String(input.output.id))
      formData.append('keterangan', normalizeFotoProgress(input.slot))
      formData.append('koordinat', input.koordinat.trim())
      if (input.penerima) {
        formData.append('penerima_id', String(input.penerima.id))
      }
      if (input.existingUnitIndex != null && Number(input.existingUnitIndex) > 0) {
        formData.append('unit_index', String(input.existingUnitIndex))
      }
      formData.append('file', input.file)
      if (input.replaceFotoId) {
        return updateFoto(input.replaceFotoId, formData)
      }
      return uploadFotoWithRetry(formData)
    },
    onSuccess: async (_data, variables) => {
      void trackPengawasEvent('foto_upload', {
        pekerjaan_id: pekerjaanId,
        komponen_id: variables.output.id,
        slot: variables.slot,
      })
      setUploadErrorMessage(null)
      setUploadTarget(null)
      setUploadFile(null)
      setFotoKoordinatFilter('all')
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
    onError: async (error, variables) => {
      if (shouldQueueAfterFailedUpload(error)) {
        try {
          const queueInput: Parameters<typeof enqueueFotoUpload>[0] = {
            pekerjaanId,
            komponenId: variables.output.id,
            komponenLabel: variables.output.komponen,
            slot: variables.slot,
            koordinat: variables.koordinat,
            file: variables.file,
          }
          if (variables.penerima?.id !== undefined) {
            queueInput.penerimaId = variables.penerima.id
          }
          await enqueueFotoUpload(queueInput)
          await queryClient.invalidateQueries({ queryKey: fotoUploadQueueKey })
          setUploadErrorMessage(
            'Koneksi tidak stabil. Foto disimpan di perangkat dan akan dikirim otomatis saat online.',
          )
          setUploadTarget(null)
          setUploadFile(null)
          return
        } catch (queueError) {
          setUploadErrorMessage(
            formatApiError(
              queueError,
              'Gagal mengunggah foto dan tidak dapat disimpan sementara. Coba lagi dengan koneksi yang lebih stabil.',
            ),
          )
          return
        }
      }

      setUploadErrorMessage(formatApiError(error, 'Gagal mengunggah foto. Periksa file, koordinat, dan koneksi internet.'))
    },
  })

  const deleteFotoMutation = useMutation({
    mutationFn: (fotoId: number) => deleteFoto(fotoId),
    onSuccess: async () => {
      setDeleteFotoTarget(null)
      setSelectedFotoIds((current) =>
        deleteFotoTarget ? current.filter((id) => id !== deleteFotoTarget.id) : current,
      )
      closePhotoPreview()
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
  })

  const bulkDeleteFotoMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      const results = await Promise.allSettled(ids.map((id) => deleteFoto(id)))
      const failed = results.filter((r) => r.status === 'rejected').length
      return { ok: results.length - failed, failed }
    },
    onSuccess: async () => {
      setBulkDeleteFotoOpen(false)
      setSelectedFotoIds([])
      closePhotoPreview()
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
  })

  function togglePenerimaSelection(id: number, checked: boolean) {
    setSelectedPenerimaIds((current) => {
      if (checked) return current.includes(id) ? current : [...current, id]
      return current.filter((x) => x !== id)
    })
  }

  function toggleAllPenerima(checked: boolean) {
    if (!checked) {
      setSelectedPenerimaIds([])
      return
    }
    setSelectedPenerimaIds(penerimaList.map((item) => item.id))
  }

  function toggleFotoSelection(id: number, checked: boolean) {
    setSelectedFotoIds((current) => {
      if (checked) return current.includes(id) ? current : [...current, id]
      return current.filter((x) => x !== id)
    })
  }

  function toggleAllFotos(checked: boolean) {
    if (!checked) {
      setSelectedFotoIds([])
      return
    }
    setSelectedFotoIds(fotoList.map((item) => item.id))
  }

  const attachFotoMutation = useMutation({
    mutationFn: async (payload: {
      foto: Foto
      komponenId: number
      penerimaId: number | null
    }) => {
      const formData = new FormData()
      formData.append('komponen_id', String(payload.komponenId))
      if (payload.penerimaId != null && payload.penerimaId > 0) {
        formData.append('penerima_id', String(payload.penerimaId))
      } else {
        formData.append('penerima_id', '')
      }
      // Selalu kirim keterangan non-kosong agar tidak di-null-kan backend
      formData.append('keterangan', normalizeFotoProgress(payload.foto.keterangan))
      if (payload.foto.koordinat) {
        formData.append('koordinat', payload.foto.koordinat)
      }
      if (payload.foto.unit_index != null && Number(payload.foto.unit_index) > 0) {
        formData.append('unit_index', String(payload.foto.unit_index))
      }
      return updateFoto(payload.foto.id, formData)
    },
    onSuccess: async () => {
      closeAttachFoto()
      closePhotoPreview()
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
    onError: (error) => {
      setAttachErrorMessage(formatApiError(error, 'Gagal melampirkan foto ke komponen.'))
    },
  })

  const editFotoKoordinatMutation = useMutation({
    mutationFn: async (payload: { foto: Foto; koordinat: string }) => {
      const formData = new FormData()
      formData.append('pekerjaan_id', String(payload.foto.pekerjaan_id || pekerjaanId))
      if (payload.foto.komponen_id != null) {
        formData.append('komponen_id', String(payload.foto.komponen_id))
      }
      formData.append('keterangan', normalizeFotoProgress(payload.foto.keterangan))
      formData.append('koordinat', payload.koordinat.trim())
      if (payload.foto.penerima_id != null && Number(payload.foto.penerima_id) > 0) {
        formData.append('penerima_id', String(payload.foto.penerima_id))
      }
      if (payload.foto.unit_index != null && Number(payload.foto.unit_index) > 0) {
        formData.append('unit_index', String(payload.foto.unit_index))
      }
      return updateFoto(payload.foto.id, formData)
    },
    onSuccess: async () => {
      setEditErrorMessage(null)
      closeEditFotoKoordinat()
      closePhotoPreview()
      // Setelah valid, keluar filter invalid agar foto tidak "menghilang"
      setFotoKoordinatFilter('all')
      await queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
    },
    onError: (error) => {
      setEditErrorMessage(formatApiError(error, 'Gagal memperbarui koordinat foto.'))
    },
  })

  function handleAttachFotoSubmit() {
    if (!attachFotoTarget) return
    if (!attachKomponenId) {
      setAttachErrorMessage('Pilih komponen tujuan.')
      return
    }
    const targetOutput = outputList.find((output) => String(output.id) === attachKomponenId)
    if (!targetOutput) {
      setAttachErrorMessage('Komponen tujuan tidak valid.')
      return
    }
    if (!targetOutput.penerima_is_optional) {
      if (penerimaList.length === 0) {
        setAttachErrorMessage('Komponen non-komunal memerlukan penerima. Tambahkan penerima dulu.')
        return
      }
      if (!attachPenerimaId) {
        setAttachErrorMessage('Pilih penerima untuk komponen ini.')
        return
      }
    }
    setAttachErrorMessage(null)
    attachFotoMutation.mutate({
      foto: attachFotoTarget,
      komponenId: targetOutput.id,
      penerimaId: targetOutput.penerima_is_optional ? null : Number(attachPenerimaId),
    })
  }

  function handlePrintPDF() {
    if (!fotoList.length) {
      alert('Tidak ada data untuk dicetak')
      return
    }

    const today = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })
    const totalPhotos = fotoList.length

    const allPhotos: { foto: Foto; koordinat: string; penerima: string; komponen: string; level: string }[] = []
    
    outputPhotoMatrix.forEach(({ output, slots }) => {
      slots.forEach(({ slot, foto }) => {
        if (foto) {
          allPhotos.push({
            foto,
            koordinat: formatKoordinatDisplay(foto.koordinat),
            penerima: output.penerima_is_optional ? 'Komunal' : 'Individual',
            komponen: output.komponen,
            level: slot,
          })
        }
      })
    })

    const matrixFotoIds = new Set(allPhotos.map((p) => p.foto.id))
    fotoList.forEach((foto) => {
      if (!matrixFotoIds.has(foto.id)) {
        allPhotos.push({
          foto,
          koordinat: formatKoordinatDisplay(foto.koordinat),
          penerima: '-',
          komponen: foto.komponen?.komponen || 'Lainnya',
          level: foto.keterangan || '-',
        })
      }
    })

    let printHTML = ''

    if (totalPhotos <= 10) {
      let photoPages = ''
      for (let i = 0; i < allPhotos.length; i += 2) {
        const photo1 = allPhotos[i]!
        const photo2 = allPhotos[i + 1]

        let pageContent = `
          <div class="photo-card">
            <img src="${photo1.foto.foto_url}" alt="Foto" onerror="this.style.display='none'" />
            <div class="photo-info">
              <span><strong>Komponen:</strong> ${photo1.komponen}</span>
              ${photo1.penerima ? `<span><strong>Penerima:</strong> ${photo1.penerima}</span>` : ''}
              <span><strong>Progress:</strong> ${photo1.level}</span>
              ${photo1.koordinat ? `<span class="koordinat"><strong>Koordinat:</strong> ${photo1.koordinat}</span>` : ''}
            </div>
          </div>
        `

        if (photo2) {
          pageContent += `
            <div class="photo-card">
              <img src="${photo2.foto.foto_url}" alt="Foto" onerror="this.style.display='none'" />
              <div class="photo-info">
                <span><strong>Komponen:</strong> ${photo2.komponen}</span>
                ${photo2.penerima ? `<span><strong>Penerima:</strong> ${photo2.penerima}</span>` : ''}
                <span><strong>Progress:</strong> ${photo2.level}</span>
                ${photo2.koordinat ? `<span class="koordinat"><strong>Koordinat:</strong> ${photo2.koordinat}</span>` : ''}
              </div>
            </div>
          `
        }
        photoPages += `<div class="page">${pageContent}</div>`
      }

      printHTML = `
        <!DOCTYPE html>
        <html>
        <head>
          <title>Dokumentasi Foto - ${pekerjaan?.nama_paket || 'Pekerjaan'}</title>
          <style>
            @page { size: A4 portrait; margin: 8mm; }
            @media print {
              body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              .page { page-break-after: always; }
              .page:last-child { page-break-after: avoid; }
            }
            * { box-sizing: border-box; }
            body { font-family: Arial, sans-serif; font-size: 11px; color: #000; margin: 0; padding: 0; }
            .header { text-align: center; padding: 8px; border-bottom: 2px solid #333; margin-bottom: 10px; }
            .header h2 { margin: 0; font-size: 14px; }
            .page { width: 194mm; padding: 3mm; }
            .photo-card { border: 1px solid #ccc; border-radius: 4px; padding: 8px; margin-bottom: 8px; background: #fafafa; }
            .photo-card img { width: 100%; height: 115mm; object-fit: cover; border-radius: 4px; border: 1px solid #ddd; display: block; }
            .photo-info { display: flex; flex-wrap: wrap; gap: 8px 20px; margin-top: 6px; padding-top: 6px; border-top: 1px solid #eee; font-size: 10px; }
            .koordinat { font-size: 9px; color: #666; }
            .footer { text-align: center; font-size: 8px; color: #666; margin-top: 5px; padding-top: 5px; border-top: 1px solid #ddd; }
          </style>
        </head>
        <body>
          <div class="header">
            <h2>Dokumentasi Foto - ${pekerjaan?.nama_paket || 'Pekerjaan'}</h2>
          </div>
          ${photoPages}
          <div class="footer">${DISCLAIMER_LAPORAN}<br/>Dicetak pada: ${today} | Total: ${totalPhotos} foto</div>
          <script>window.onload = function() { setTimeout(function() { window.print(); }, 500); };</script>
        </body>
        </html>
      `
    } else {
      let tableRows = ''
      outputPhotoMatrix.forEach(({ output, slots }, index) => {
        let photoCells = ''
        slots.forEach(({ foto }) => {
          if (foto) {
            photoCells += `
              <td style="border: 1px solid #000; padding: 4px; text-align: center; vertical-align: top;">
                <div style="margin-bottom: 4px; border-bottom: 1px solid #eee; padding-bottom: 4px;">
                  <img src="${foto.foto_url}" style="width: 70px; height: 70px; object-fit: cover;" onerror="this.style.display='none'" />
                  <div style="font-size: 7px; color: #666; margin-top: 2px; word-break: break-all; max-width: 80px;">${formatKoordinatDisplay(foto.koordinat)}</div>
                </div>
              </td>
            `
          } else {
            photoCells += `<td style="border: 1px solid #000; padding: 4px; text-align: center; color: #999;">-</td>`
          }
        })

        tableRows += `
          <tr>
            <td style="border: 1px solid #000; padding: 6px; text-align: center;">${index + 1}</td>
            <td style="border: 1px solid #000; padding: 6px; font-size: 10px;">${output.komponen}</td>
            ${photoCells}
          </tr>
        `
      })

      printHTML = `
        <!DOCTYPE html>
        <html>
        <head>
          <title>Dokumentasi Foto - ${pekerjaan?.nama_paket || 'Pekerjaan'}</title>
          <style>
            @page { size: A4 landscape; margin: 10mm; }
            @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
            body { font-family: Arial, sans-serif; font-size: 11px; color: #000; margin: 0; padding: 10px; }
            h2 { font-size: 14px; margin-bottom: 10px; }
            table { width: 100%; border-collapse: collapse; }
            th { background-color: #f0f0f0; border: 1px solid #000; padding: 6px; text-align: center; font-size: 10px; }
            .footer { margin-top: 15px; font-size: 9px; color: #666; }
          </style>
        </head>
        <body>
          <h2>Dokumentasi Foto - ${pekerjaan?.nama_paket || 'Pekerjaan'}</h2>
          <table>
            <thead>
              <tr>
                <th style="width: 30px;">No</th>
                <th style="min-width: 80px;">Komponen</th>
                <th style="width: 90px;">0%</th>
                <th style="width: 90px;">25%</th>
                <th style="width: 90px;">50%</th>
                <th style="width: 90px;">75%</th>
                <th style="width: 90px;">100%</th>
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
          <div class="footer">${DISCLAIMER_LAPORAN}<br/>Dicetak pada: ${today}</div>
          <script>window.onload = function() { setTimeout(function() { window.print(); }, 500); };</script>
        </body>
        </html>
      `
    }

    const printWindow = window.open('', '_blank')
    if (printWindow) {
      printWindow.document.write(printHTML)
      printWindow.document.close()
    } else {
      alert('Popup diblokir. Mohon izinkan popup untuk mencetak.')
    }
  }

  if (!Number.isFinite(pekerjaanId)) {
    return (
      <EmptyState
        title="Pekerjaan tidak valid"
        description="ID pekerjaan pada URL tidak bisa dibaca."
        action={<AnchorButton variant="neutral" to="/pekerjaan">Kembali ke daftar</AnchorButton>}
      />
    )
  }

  if (pekerjaanQuery.isPending) {
    return (
      <div className="auth-page">
        <div className="neo-surface auth-card auth-card--loading">
          <Spinner />
          <div>Memuat detail pekerjaan...</div>
        </div>
      </div>
    )
  }

  if (pekerjaanQuery.isError || !pekerjaan) {
    return (
      <EmptyState
        title="Gagal memuat data"
        description="Detail pekerjaan tidak tersedia atau terjadi kesalahan saat mengambil data dari server."
        action={<AnchorButton variant="neutral" to="/pekerjaan">Kembali ke daftar</AnchorButton>}
      />
    )
  }

  return (
    <div className="stack stack--page-detail">
      {/* ─── Compact Hero ─── */}
      <div className="detail-hero">
        <div className="detail-hero-top">
          <AnchorButton variant="neutral" to="/pekerjaan" className="neo-button--sm neo-shrink-0">
            <ArrowLeft size={16} />
            <span>Kembali</span>
          </AnchorButton>
          <h1>{pekerjaan.nama_paket}</h1>
          <div className="detail-hero-badges">
            <Badge tone={statusFotoTone(statusFoto)}>{statusFotoText(statusFoto)}</Badge>
            {addendumCount != null && addendumCount > 0 ? (
              <Badge tone="purple">{addendumCount} addendum</Badge>
            ) : null}
            {pekerjaan.assignment_sources?.map((source, idx) => (
              <Badge key={`${source}-${idx}`} tone="neutral">{source}</Badge>
            ))}
          </div>
        </div>

        <div className="detail-hero-meta">
          <span>{lokasiLabel}</span>
          <span className="detail-sep">•</span>
          <span>{kegiatanLabel}</span>
          <span className="detail-sep">•</span>
          <span>TA {tahunLabel}</span>
          <span className="detail-sep">•</span>
          <span>Pagu <strong>{formatCurrency(pekerjaan.pagu ?? 0)}</strong></span>
          <span className="detail-sep">•</span>
          <div className="detail-progress-inline">
            <span>Progress</span>
            <div className="detail-progress-track">
              <DetailProgressFill percent={progressValue} />
            </div>
            <strong>{formatPercent(progressValue)}</strong>
          </div>
        </div>

        <div className="detail-hero-personnel">
          <span>Pengawas: <strong>{pengawasLabel}</strong></span>
          <span className="detail-sep">•</span>
          <span>Pendamping: <strong>{pendampingLabel}</strong></span>
          <span className="detail-sep">•</span>
          <span>Dibuat {formatDate(pekerjaan.created_at ?? null)}</span>
        </div>
      </div>

      {/* ─── Sticky Tab Bar ─── */}
      <nav className="detail-tabs-sticky" role="tablist">
        {DETAIL_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className="detail-tab-pill"
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.icon}
            <span>{tab.id === 'addendum' && addendumCount != null ? `${tab.label} (${addendumCount})` : tab.label}</span>
          </button>
        ))}
      </nav>

      {/* ─── Tab: Ringkasan ─── */}
      {activeTab === 'ringkasan' ? (
        <div className="stack stack--compact">
          <div className="detail-section-full">
            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>Ringkasan pekerjaan</h2>
                <p>Informasi utama, kontrak, dan hubungan data</p>
              </div>
              <div className="detail-status-bar">
                <StatusChip>Foto: <strong>{formatNumber(totalFoto)}</strong></StatusChip>
                <StatusChip>Penerima: <strong>{formatNumber(totalPenerima)}</strong></StatusChip>
                <StatusChip>Output: <strong>{formatNumber(outputList.length)}</strong></StatusChip>
              </div>
            </div>

            <div className="detail-grid detail-grid--auto">
              <DetailRow label="Kegiatan" value={kegiatanLabel} />
              <DetailRow label="Tahun anggaran" value={tahunLabel} />
              <DetailRow label="Lokasi" value={lokasiLabel} />
              <DetailRow label="Pengawas" value={pengawasLabel} />
              <DetailRow label="Pendamping" value={pendampingLabel} />
              <DetailRow label="Nomor rekening" value={stringValue(pekerjaan.kode_rekening)} />
              <DetailRow label="Pagu" value={formatCurrency(pekerjaan.pagu ?? 0)} />
              <DetailRow label="Progress" value={formatPercent(progressValue)} />
              <DetailRow label="Foto wajib" value={stringValue(pekerjaan.foto_required_count)} />
              <DetailRow label="Dibuat" value={formatDate(pekerjaan.created_at ?? null)} />
              <DetailRow label="Diperbarui" value={formatDateTime(pekerjaan.updated_at ?? null)} />
            </div>
          </div>

          {outputList.length ? (
            <div className="detail-section-full">
              <div className="detail-tab-header">
                <div className="detail-tab-header-left">
                  <h2>Output pekerjaan</h2>
                  <p>Daftar output dan ringkasan foto per output</p>
                </div>
              </div>

              <div className="detail-output-grid">
                {outputList.map((output, idx) => {
                  const outputPhotos = fotoList.filter((item) => item.komponen_id === output.id)
                  return (
                    <div key={`output-${output.id}-${idx}`} className="detail-output-card">
                      <div className="detail-output-card-head">
                        <div>
                          <div className="output-title">{output.komponen}</div>
                          <div className="output-meta">
                            {stringValue(output.volume)} {output.satuan || ''}
                          </div>
                        </div>
                        {output.penerima_is_optional ? <Badge tone="info">Opsional</Badge> : <Badge tone="neutral">Wajib</Badge>}
                      </div>
                      <div className="badge-row-inline">
                        <Badge tone="neutral">{formatNumber(outputPhotos.length)} foto</Badge>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ─── Tab: Output ─── */}
      {activeTab === 'output' ? (
        <div className="stack stack--compact">
          <div className="detail-section-full">
            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>{editingOutputId ? 'Edit output' : 'Tambah output'}</h2>
                <p>Komponen pekerjaan menjadi dasar matriks foto dan progress</p>
              </div>
              <div className="detail-inline-controls">
                {editingOutputId ? (
                  <Button type="button" variant="neutral" size="sm" onClick={resetOutputForm}>
                    Reset form
                  </Button>
                ) : null}
              </div>
            </div>

            <form className="neo-form" onSubmit={handleOutputSubmit}>
              <div className="neo-form-grid">
                <FieldGroup label="Komponen">
                  <select
                    className="neo-input"
                    value={outputForm.komponen}
                    onChange={(event) => setOutputForm((current) => ({ ...current, komponen: event.target.value }))}
                    required
                  >
                    <option value="">Pilih komponen</option>
                    {OUTPUT_KOMPONEN_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </FieldGroup>
                <FieldGroup label="Satuan">
                  <select
                    className="neo-input"
                    value={outputForm.satuan}
                    onChange={(event) => setOutputForm((current) => ({ ...current, satuan: event.target.value }))}
                  >
                    <option value="">Pilih satuan</option>
                    {OUTPUT_SATUAN_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </FieldGroup>
                <FieldGroup label="Volume">
                  <Input
                    value={outputForm.volume}
                    onChange={(event) => setOutputForm((current) => ({ ...current, volume: event.target.value }))}
                    placeholder="Volume"
                  />
                </FieldGroup>
              </div>

              <div className="neo-form-row">
                <label className="neo-chip chip-toggle">
                  <input
                    type="checkbox"
                    checked={outputForm.penerima_is_optional}
                    onChange={(event) =>
                      setOutputForm((current) => ({
                        ...current,
                        penerima_is_optional: event.target.checked,
                      }))
                    }
                  />
                  <span>Komponen komunal</span>
                </label>
                <span className="hint-text">Aktifkan untuk output kelompok tanpa penerima individu.</span>
              </div>

              <div className="neo-form-actions">
                <Button type="submit" isLoading={createOutputMutation.isPending || updateOutputMutation.isPending}>
                  {editingOutputId ? 'Simpan perubahan' : 'Tambah output'}
                </Button>
                <Button type="button" variant="neutral" onClick={resetOutputForm}>
                  Batal
                </Button>
              </div>
            </form>
          </div>

          <div className="detail-section-full">
            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>Daftar output</h2>
                <p>{formatNumber(outputList.length)} output tersimpan</p>
              </div>
            </div>

            {outputList.length ? (
              <div className="table-wrap">
                <table className="neo-table">
                  <thead>
                    <tr>
                      <th>Komponen</th>
                      <th>Satuan</th>
                      <th>Volume</th>
                      <th>Tipe</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outputList.map((output, idx) => (
                      <tr key={`output-${output.id}-${idx}`}>
                        <td>
                          <div className="table-title">{output.komponen}</div>
                        </td>
                        <td>{output.satuan || '-'}</td>
                        <td>{stringValue(output.volume)}</td>
                        <td>
                          <Badge tone={output.penerima_is_optional ? 'info' : 'neutral'}>
                            {output.penerima_is_optional ? 'Komunal' : 'Individu'}
                          </Badge>
                        </td>
                        <td>
                          <div className="badge-row-inline">
                            <Button type="button" variant="neutral" size="sm" onClick={() => handleEditOutput(output)}>
                              <Edit3 size={14} />
                              <span>Edit</span>
                            </Button>
                            <Button type="button" variant="danger" size="sm" onClick={() => setDeleteOutputTarget(output)}>
                              <Trash2 size={14} />
                              <span>Hapus</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="Belum ada output" description="Tambahkan komponen output pertama sebelum mengisi penerima dan foto." />
            )}
          </div>
        </div>
      ) : null}

      {/* ─── Tab: Penerima ─── */}
      {activeTab === 'penerima' ? (
        <div className="stack stack--compact">
          <div className="detail-section-full">
            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>{editingPenerimaId ? 'Edit penerima manfaat' : 'Tambah penerima manfaat'}</h2>
                <p>Gunakan mode komunal untuk penerima kelompok</p>
              </div>
              <div className="detail-inline-controls">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {penerimaUnlocked ? (
                    <LockOpen size={14} className="text-green-600" />
                  ) : (
                    <Lock size={14} className="text-muted-foreground" />
                  )}
                  <Button
                    type="button"
                    variant={penerimaUnlocked ? 'neutral' : 'secondary'}
                    size="sm"
                    onClick={handleTogglePenerimaUnlockRequest}
                  >
                    <span>{penerimaUnlocked ? 'NIK Terbuka' : 'NIK Disembunyikan'}</span>
                  </Button>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setImportPenerimaOpen(true)}
                  disabled={outputList.length === 0}
                >
                  <FileUp size={14} />
                  <span>Impor Excel</span>
                </Button>
                {editingPenerimaId ? (
                  <Button type="button" variant="neutral" size="sm" onClick={resetPenerimaForm}>Reset form</Button>
                ) : null}
                <button
                  type="button"
                  className="detail-penerima-form-toggle"
                  aria-expanded={penerimaFormOpen || Boolean(editingPenerimaId)}
                  onClick={() => {
                    if (editingPenerimaId) return
                    setPenerimaFormOpen((v) => !v)
                  }}
                >
                  <ChevronDown size={16} />
                  <span>{penerimaFormOpen || editingPenerimaId ? 'Tutup form' : 'Buka form'}</span>
                </button>
              </div>
            </div>

            {(penerimaFormOpen || editingPenerimaId) ? (
              <form className="neo-form" onSubmit={handleSubmit(handlePenerimaSubmit)}>
                <div className="neo-form-grid">
                  <FieldGroup label="Nama" error={errors.nama?.message}>
                    <Input {...register('nama')} placeholder="Nama penerima" />
                  </FieldGroup>
                  <FieldGroup label="Jumlah jiwa">
                    <Input
                      type="number"
                      min="0"
                      {...register('jumlah_jiwa')}
                      disabled={isKomunal}
                      placeholder="0"
                    />
                  </FieldGroup>
                  <FieldGroup label="NIK">
                    <Input
                      {...register('nik')}
                      disabled={isKomunal}
                      placeholder="NIK atau nomor identitas"
                    />
                  </FieldGroup>
                </div>

                <div className="neo-form-row">
                  <label className="neo-chip chip-toggle">
                    <input type="checkbox" {...register('is_komunal')} />
                    <span>Komunal</span>
                  </label>
                  <span className="hint-text">Saat komunal aktif, jumlah jiwa dan NIK tidak perlu diisi.</span>
                  {errors.is_komunal ? <span className="field-error">{errors.is_komunal.message}</span> : null}
                </div>

                <FieldGroup label="Alamat">
                  <Textarea
                    rows={2}
                    {...register('alamat')}
                    placeholder="Alamat singkat atau catatan lokasi"
                  />
                </FieldGroup>

                <div className="neo-form-actions">
                  <Button type="submit" isLoading={createPenerimaMutation.isPending || updatePenerimaMutation.isPending}>
                    {editingPenerimaId ? 'Simpan perubahan' : 'Tambah penerima'}
                  </Button>
                  <Button type="button" variant="neutral" onClick={() => { resetPenerimaForm(); setPenerimaFormOpen(false) }}>
                    Batal
                  </Button>
                </div>
              </form>
            ) : null}
          </div>

          <div className="detail-section-full">
            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>Daftar penerima</h2>
                <p>{formatNumber(totalPenerima)} penerima tersimpan</p>
              </div>
              <div className="detail-inline-controls">
                {selectedPenerimaIds.length > 0 ? (
                  <>
                    <StatusChip>
                      <strong>{selectedPenerimaIds.length}</strong> terpilih
                    </StatusChip>
                    <Button type="button" variant="neutral" size="sm" onClick={() => setSelectedPenerimaIds([])}>
                      Batal
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => setBulkDeletePenerimaOpen(true)}
                      disabled={bulkDeletePenerimaMutation.isPending}
                    >
                      <Trash2 size={14} />
                      <span>Hapus terpilih</span>
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleExportPenerima('excel')}
                      disabled={penerimaList.length === 0}
                    >
                      <FileSpreadsheet size={14} />
                      <span>Excel</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleExportPenerima('pdf')}
                      disabled={penerimaList.length === 0}
                    >
                      <Download size={14} />
                      <span>PDF</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setImportPenerimaOpen(true)}
                      disabled={outputList.length === 0}
                    >
                      <FileUp size={14} />
                      <span>Impor Excel</span>
                    </Button>
                  </>
                )}
              </div>
            </div>

            {penerimaList.length ? (
              <div className="table-wrap">
                <table className="neo-table">
                  <thead>
                    <tr>
                      <th style={{ width: 40 }}>
                        <input
                          type="checkbox"
                          checked={
                            penerimaList.length > 0 &&
                            penerimaList.every((item) => selectedPenerimaIds.includes(item.id))
                          }
                          ref={(el) => {
                            if (!el) return
                            const some = penerimaList.some((item) => selectedPenerimaIds.includes(item.id))
                            const all =
                              penerimaList.length > 0 &&
                              penerimaList.every((item) => selectedPenerimaIds.includes(item.id))
                            el.indeterminate = some && !all
                          }}
                          onChange={(event) => toggleAllPenerima(event.target.checked)}
                          aria-label="Pilih semua penerima"
                        />
                      </th>
                      <th>Nama</th>
                      <th>Tipe</th>
                      <th>Identitas</th>
                      <th>Alamat</th>
                      <th>Dibuat</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {penerimaList.map((penerima, idx) => (
                      <tr key={`penerima-${penerima.id}-${idx}`}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedPenerimaIds.includes(penerima.id)}
                            onChange={(event) => togglePenerimaSelection(penerima.id, event.target.checked)}
                            aria-label={`Pilih ${penerima.nama}`}
                          />
                        </td>
                        <td>
                          <div className="table-title">{penerima.nama}</div>
                        </td>
                        <td>
                          <Badge tone={penerima.is_komunal ? 'info' : 'neutral'}>
                            {penerima.is_komunal ? 'Komunal' : 'Individu'}
                          </Badge>
                        </td>
                        <td>
                          <div className="table-subtitle">
                            Jiwa {stringValue(penerima.jumlah_jiwa)}
                            <br />
                            NIK {penerimaUnlocked ? stringValue(penerima.nik) : '••••••••••••••••'}
                          </div>
                        </td>
                        <td>{penerimaUnlocked ? (penerima.alamat || '-') : '••••••••'}</td>
                        <td>{formatDateTime(penerima.created_at)}</td>
                        <td>
                          <div className="badge-row-inline">
                            <Button type="button" variant="neutral" size="sm" onClick={() => handleEditPenerima(penerima)}>
                              <Edit3 size={14} />
                              <span>Edit</span>
                            </Button>
                            <Button type="button" variant="danger" size="sm" onClick={() => setDeletePenerimaTarget(penerima)}>
                              <Trash2 size={14} />
                              <span>Hapus</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="Belum ada penerima" description="Tambahkan penerima manfaat pertama untuk pekerjaan ini." />
            )}
          </div>
        </div>
      ) : null}

      {/* ─── Tab: Foto ─── */}
      {activeTab === 'foto' ? (
        <div className="stack stack--compact">
          <div className="detail-status-bar">
            <StatusChip>
              Status: <strong><Badge tone={statusFotoTone(statusFoto)}>{statusFotoText(statusFoto)}</Badge></strong>
            </StatusChip>
            <StatusChip>Total foto: <strong>{formatNumber(totalFoto)}</strong></StatusChip>
            <StatusChip>Output: <strong>{formatNumber(outputList.length)}</strong></StatusChip>
            <StatusChip>Foto wajib: <strong>{stringValue(pekerjaan.foto_required_count)}</strong></StatusChip>
            {fotoKoordinatSummary.invalid > 0 ? (
              <StatusChip>
                Koordinat invalid:{' '}
                <strong style={{ color: '#b91c1c' }}>{formatNumber(fotoKoordinatSummary.invalid)}</strong>
              </StatusChip>
            ) : null}
          </div>

          {fotoKoordinatSummary.invalid > 0 ? (
            <div
              className="neo-surface"
              style={{
                padding: 14,
                border: '1px solid #fecaca',
                background: '#fef2f2',
                display: 'flex',
                flexWrap: 'wrap',
                gap: 12,
                alignItems: 'flex-start',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', maxWidth: 640 }}>
                <MapPin size={18} color="#b91c1c" style={{ marginTop: 2, flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 800, color: '#7f1d1d' }}>
                    {fotoKoordinatSummary.invalid} foto koordinat invalid (di luar desa)
                  </div>
                  <div style={{ fontSize: 13, color: '#991b1b', marginTop: 4 }}>
                    Slot berlabel GPS! atau outline merah. Gunakan filter di bawah, buka preview, lalu unggah
                    ulang dengan koordinat valid.
                  </div>
                  <div style={{ fontSize: 12, color: '#9f1239', marginTop: 4 }}>
                    Valid: {fotoKoordinatSummary.valid} · Tanpa koordinat: {fotoKoordinatSummary.noCoords}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <Button
                  type="button"
                  variant={fotoKoordinatFilter === 'invalid' ? 'primary' : 'neutral'}
                  size="sm"
                  onClick={() =>
                    setFotoKoordinatFilter((prev) => (prev === 'invalid' ? 'all' : 'invalid'))
                  }
                >
                  <AlertTriangle size={14} />
                  <span>
                    {fotoKoordinatFilter === 'invalid' ? 'Tampilkan semua' : 'Filter hanya invalid'}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => openPhotoPreview(invalidFotos, 0)}
                  disabled={invalidFotos.length === 0}
                >
                  <Camera size={14} />
                  <span>Preview invalid</span>
                </Button>
              </div>
            </div>
          ) : null}

          <div className="detail-section-full">
            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>Matriks foto</h2>
                <p>
                  Setiap output memiliki slot 0% / 25% / 50% / 75% / 100%
                  {fotoKoordinatFilter === 'invalid'
                    ? ` · menampilkan ${filteredOutputPhotoMatrix.length} grup dengan GPS invalid`
                    : ''}
                </p>
              </div>
              <div className="detail-inline-controls">
                {selectedFotoIds.length > 0 ? (
                  <>
                    <StatusChip>
                      <strong>{selectedFotoIds.length}</strong> foto terpilih
                    </StatusChip>
                    <Button type="button" variant="neutral" size="sm" onClick={() => setSelectedFotoIds([])}>
                      Batal
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => setBulkDeleteFotoOpen(true)}
                      disabled={bulkDeleteFotoMutation.isPending}
                    >
                      <Trash2 size={14} />
                      <span>Hapus terpilih</span>
                    </Button>
                  </>
                ) : fotoList.length > 0 ? (
                  <Button type="button" variant="neutral" size="sm" onClick={() => toggleAllFotos(true)}>
                    Pilih semua
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setImportPenerimaOpen(true)}
                  disabled={outputList.length === 0}
                >
                  <FileUp size={14} />
                  <span>Impor Excel</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={handlePrintPDF} disabled={fotoList.length === 0}>
                  <Printer size={14} />
                  <span>Cetak Foto</span>
                </Button>
              </div>
            </div>

            {filteredOutputPhotoMatrix.length ? (
              <PhotoMatrix
                entries={filteredOutputPhotoMatrix.map((entry) => ({
                  ...entry,
                  showPenerimaWarning:
                    !entry.penerima && !entry.output.penerima_is_optional && penerimaList.length === 0,
                }))}
                selectedFotoIds={selectedFotoIds}
                onToggleFotoSelect={toggleFotoSelection}
                penerimaUnlocked={penerimaUnlocked}
                formatVolume={(volume, satuan) => (
                  <>
                    {formatNumber(volume)} {satuan}
                  </>
                )}
                onSlotClick={(output, slot, foto, penerima) => {
                  if (foto) {
                    const slotPhotos = fotoList.filter(
                      (f) =>
                        f.komponen_id === output.id &&
                        normalizeSlotLabel(f.keterangan) === slot &&
                        (penerima ? f.penerima_id === penerima.id : !f.penerima_id),
                    )
                    const startIdx = slotPhotos.findIndex((f) => f.id === foto.id)
                    openPhotoPreview(slotPhotos.length ? slotPhotos : [foto], Math.max(0, startIdx))
                  } else {
                    openUploadTarget(output, slot, penerima)
                  }
                }}
                onSlotUpload={(output, slot, penerima) => openUploadTarget(output, slot, penerima)}
              />
            ) : fotoKoordinatFilter === 'invalid' && invalidFotos.length === 0 ? (
              <EmptyState
                title="Tidak ada foto invalid"
                description="Semua foto dengan koordinat lolos validasi desa."
              />
            ) : fotoKoordinatFilter === 'invalid' && invalidFotos.length > 0 ? (
              <div className="foto-fallback-grid">
                {invalidFotos.map((foto, idx) => (
                  <div
                    key={`invalid-foto-${foto.id}-${idx}`}
                    className="neo-surface foto-card"
                    style={{ position: 'relative', outline: '2px solid #dc2626' }}
                  >
                    <button
                      type="button"
                      className="foto-card-media-btn"
                      style={{
                        display: 'block',
                        width: '100%',
                        padding: 0,
                        border: 0,
                        background: 'transparent',
                        cursor: 'pointer',
                      }}
                      onClick={() => openPhotoPreview(invalidFotos, idx)}
                    >
                      <img
                        src={foto.foto_thumb_url || foto.foto_url || ''}
                        alt={foto.keterangan || 'Foto invalid'}
                        className="foto-card-img"
                      />
                    </button>
                    <div className="foto-card-body">
                      <div className="foto-card-title">{foto.keterangan || 'Foto pekerjaan'}</div>
                      <div className="foto-card-meta">
                        {foto.komponen?.komponen || stringValue(foto.komponen_id) || 'Komponen'}
                      </div>
                      <div className="foto-card-meta" style={{ color: '#b91c1c', fontWeight: 700 }}>
                        {foto.validasi_koordinat_message || 'Koordinat di luar desa'}
                      </div>
                      <div className="detail-inline-controls" style={{ marginTop: 8, gap: 6 }}>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditFotoKoordinat(foto)}
                        >
                          <MapPin size={14} />
                          <span>Edit koordinat</span>
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : fotoList.length && orphanFotos.length === 0 ? (
              <div className="foto-fallback-grid">
                {(fotoKoordinatFilter === 'invalid' ? invalidFotos : fotoList).map((foto, idx) => (
                  <div
                    key={`foto-${foto.id}-${idx}`}
                    className="neo-surface foto-card"
                    style={{
                      position: 'relative',
                      outline: isFotoKoordinatInvalid(foto) ? '2px solid #dc2626' : undefined,
                    }}
                  >
                    <label
                      style={{ position: 'absolute', top: 8, left: 8, zIndex: 2 }}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={selectedFotoIds.includes(foto.id)}
                        onChange={(event) => toggleFotoSelection(foto.id, event.target.checked)}
                      />
                    </label>
                    <button
                      type="button"
                      className="foto-card-media-btn"
                      style={{ display: 'block', width: '100%', padding: 0, border: 0, background: 'transparent', cursor: 'pointer' }}
                      onClick={() => {
                        const slot = normalizeSlotLabel(foto.keterangan)
                        const matching = fotoList.filter(
                          (f) =>
                            f.komponen_id === foto.komponen_id &&
                            normalizeSlotLabel(f.keterangan) === slot &&
                            f.penerima_id === foto.penerima_id,
                        )
                        const matchIdx = matching.findIndex((f) => f.id === foto.id)
                        openPhotoPreview(matching.length ? matching : [foto], Math.max(0, matchIdx))
                      }}
                    >
                      <img
                        src={foto.foto_thumb_url || foto.foto_url || ''}
                        alt={foto.keterangan || 'Foto pekerjaan'}
                        className="foto-card-img"
                      />
                    </button>
                    <div className="foto-card-body">
                      <div className="foto-card-title">{foto.keterangan || 'Foto pekerjaan'}</div>
                      <div className="foto-card-meta">{formatDateTime(foto.created_at)}</div>
                      {isFotoKoordinatInvalid(foto) ? (
                        <>
                          <div className="foto-card-meta" style={{ color: '#b91c1c', fontWeight: 700 }}>
                            GPS invalid: {foto.validasi_koordinat_message || 'di luar desa'}
                          </div>
                          <div className="detail-inline-controls" style={{ marginTop: 8, gap: 6 }}>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => openEditFotoKoordinat(foto)}
                            >
                              <MapPin size={14} />
                              <span>Edit koordinat</span>
                            </Button>
                          </div>
                        </>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : !orphanFotos.length ? (
              <EmptyState title="Belum ada foto" description="Belum ada dokumentasi yang tersimpan untuk pekerjaan ini." />
            ) : null}

            {orphanFotos.length > 0 ? (
              <div className="detail-section-full" style={{ marginTop: 16 }}>
                <div className="detail-tab-header">
                  <div className="detail-tab-header-left">
                    <h2>Foto orphan ({orphanFotos.length})</h2>
                    <p>
                      Foto terikat ke komponen yang sudah dihapus/tidak tersedia. Lampirkan ke komponen yang masih
                      ada agar masuk matriks progress.
                    </p>
                  </div>
                </div>
                <div className="foto-fallback-grid">
                  {orphanFotos.map((foto, idx) => (
                    <div key={`orphan-foto-${foto.id}-${idx}`} className="neo-surface foto-card" style={{ position: 'relative' }}>
                      <label
                        style={{ position: 'absolute', top: 8, left: 8, zIndex: 2 }}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={selectedFotoIds.includes(foto.id)}
                          onChange={(event) => toggleFotoSelection(foto.id, event.target.checked)}
                        />
                      </label>
                      <button
                        type="button"
                        className="foto-card-media-btn"
                        onClick={() => openPhotoPreview([foto], 0)}
                        style={{ display: 'block', width: '100%', padding: 0, border: 0, background: 'transparent', cursor: 'pointer' }}
                      >
                        <img
                          src={foto.foto_thumb_url || foto.foto_url || ''}
                          alt={foto.keterangan || 'Foto orphan'}
                          className="foto-card-img"
                        />
                      </button>
                      <div className="foto-card-body">
                        <div className="foto-card-title">{foto.keterangan || 'Foto pekerjaan'}</div>
                        <div className="foto-card-meta">
                          Komponen: {foto.komponen?.komponen || stringValue(foto.komponen_id) || 'Tanpa komponen'}
                        </div>
                        <div className="foto-card-meta">{formatDateTime(foto.created_at)}</div>
                        <div style={{ marginTop: 8 }}>
                          <Button type="button" variant="secondary" size="sm" onClick={() => openAttachFoto(foto)}>
                            <Link2 size={14} />
                            <span>Lampirkan ke komponen</span>
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ─── Tab: Berkas (upload + lihat milik sendiri) ─── */}
      {activeTab === 'berkas' ? <PekerjaanBerkasTab pekerjaanId={pekerjaanId} /> : null}

      {/* ─── Tab: Progress ─── */}
      {activeTab === 'progress' ? (
        <PekerjaanProgressEstimasiTab
          pekerjaanId={pekerjaanId}
          tahunAnggaran={tahunAnggaran}
          onError={setProgressErrorMessage}
        />
      ) : null}

      {activeTab === 'addendum' ? (
        <KontrakAddendumTab pekerjaanId={pekerjaanId} kontrakId={kontrakId} />
      ) : null}

      {/* ─── Tab: Tiket ─── */}
      {activeTab === 'tiket' ? (
        <div className="stack stack--compact">
          <div className="detail-status-bar">
            <StatusChip>Jumlah: <strong>{formatNumber(tiketList.length)}</strong></StatusChip>
            <StatusChip>
              Terbuka: <strong>{formatNumber(tiketList.filter((item) => `${item.status || 'open'}` !== 'closed').length)}</strong>
            </StatusChip>
            <StatusChip>
              Tertutup: <strong>{formatNumber(tiketList.filter((item) => `${item.status || ''}` === 'closed').length)}</strong>
            </StatusChip>
            <AnchorButton variant="neutral" to="/tiket" className="neo-button--sm status-bar-end">
              Buka halaman tiket
            </AnchorButton>
          </div>

          <div className="detail-section-full">
            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>Tambah tiket</h2>
                <p>{tiketList.length > 0 ? 'Buat tiket baru untuk pekerjaan ini' : 'Mulai dengan menambahkan tiket pertama'}</p>
              </div>
              <div className="detail-inline-controls">
                <button
                  type="button"
                  className="detail-penerima-form-toggle"
                  aria-expanded={tiketFormOpen}
                  onClick={() => setTiketFormOpen((open) => !open)}
                >
                  <ChevronDown size={16} />
                  <span>{tiketFormOpen ? 'Tutup form' : 'Buka form'}</span>
                </button>
              </div>
            </div>

            {tiketFormOpen ? (
              <form className="neo-form" onSubmit={handleSubmitTiket(handleTiketSubmit)}>
                <div className="neo-form-grid">
                  <FieldGroup label="Subjek" error={tiketErrors.subjek?.message}>
                    <Input {...registerTiket('subjek')} placeholder="Masukkan subjek tiket" />
                  </FieldGroup>
                  <FieldGroup label="Kategori" error={tiketErrors.kategori?.message}>
                    <select className="neo-input" {...registerTiket('kategori')}>
                      {TIKET_KATEGORI_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </FieldGroup>
                  <FieldGroup
                    label="Prioritas"
                    error={tiketErrors.prioritas?.message}
                    hint={
                      tiketKategori === 'lapangan' || tiketKategori === 'bug'
                        ? 'Prioritas disarankan tinggi untuk isu lapangan/bug.'
                        : undefined
                    }
                  >
                    <select className="neo-input" {...registerTiket('prioritas')}>
                      {TIKET_PRIORITAS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </FieldGroup>
                </div>

                <FieldGroup label="Deskripsi" error={tiketErrors.deskripsi?.message}>
                  <Textarea
                    rows={3}
                    {...registerTiket('deskripsi')}
                    placeholder="Jelaskan isu, lokasi kejadian, atau tindakan yang dibutuhkan"
                  />
                </FieldGroup>

                {showTiketAttachment ? (
                  <FieldGroup
                    label={tiketKategori === 'document' ? 'Lampiran dokumen' : 'Foto lapangan'}
                    hint={
                      tiketKategori === 'document'
                        ? 'Unggah bukti dokumen terkait (opsional, maks. 2 MB).'
                        : 'Unggah foto kondisi lapangan (opsional, maks. 2 MB).'
                    }
                  >
                    <input
                      ref={tiketFileRef}
                      type="file"
                      accept="image/*"
                      className="neo-input neo-input--file"
                      onChange={(event) => setTiketAttachment(event.target.files?.[0] ?? null)}
                    />
                    {tiketAttachment ? (
                      <span className="hint-text">File dipilih: {tiketAttachment.name}</span>
                    ) : null}
                  </FieldGroup>
                ) : null}

                <div className="neo-form-actions">
                  <Button type="submit" isLoading={createTiketMutation.isPending}>
                    Buat tiket
                  </Button>
                  <Button
                    type="button"
                    variant="neutral"
                    onClick={() => {
                      resetTiketForm()
                      setTiketFormOpen(false)
                    }}
                  >
                    Batal
                  </Button>
                </div>
              </form>
            ) : null}
          </div>

          <div className="detail-section-full">
            <div className="detail-tab-header">
              <div className="detail-tab-header-left">
                <h2>Tiket pekerjaan</h2>
                <p>Daftar tiket yang terkait dengan pekerjaan ini</p>
              </div>
            </div>

            {tiketQuery.isPending ? (
              <LoadingRow>Memuat tiket...</LoadingRow>
            ) : tiketList.length ? (
              <div className="table-wrap">
                <table className="neo-table">
                  <thead>
                    <tr>
                      <th>Subjek</th>
                      <th>Kategori</th>
                      <th>Prioritas</th>
                      <th>Status</th>
                      <th>Dibuat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tiketList.map((tiket, idx) => (
                      <tr key={`tiket-${tiket.id}-${idx}`}>
                        <td>
                          <div className="table-title">{tiket.subjek}</div>
                          <div className="table-subtitle">{tiket.deskripsi || '-'}</div>
                        </td>
                        <td>{tiketKategoriLabel(tiket.kategori)}</td>
                        <td>
                          <Badge tone={tiketPrioritasTone(tiket.prioritas)}>
                            {tiketPrioritasLabel(tiket.prioritas)}
                          </Badge>
                        </td>
                        <td>
                          <Badge tone={tiket.status === 'closed' ? 'success' : 'warning'}>{tiket.status || 'open'}</Badge>
                        </td>
                        <td>{formatDateTime(tiket.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="Belum ada tiket" description="Tiket untuk pekerjaan ini belum dibuat." />
            )}
          </div>
        </div>
      ) : null}

      {/* ─── Modals ─── */}
      <AlertModal
        open={Boolean(uploadErrorMessage)}
        title="Upload foto gagal"
        description={uploadErrorMessage ?? undefined}
        onClose={() => setUploadErrorMessage(null)}
      />

      <AlertModal
        open={Boolean(progressErrorMessage)}
        title="Progress estimasi"
        description={progressErrorMessage ?? undefined}
        onClose={() => setProgressErrorMessage(null)}
      />

      <ConfirmModal
        open={Boolean(deleteOutputTarget)}
        title="Hapus output?"
        description={deleteOutputTarget ? `Output "${deleteOutputTarget.komponen}" akan dihapus dari pekerjaan ini.` : undefined}
        confirmLabel="Hapus"
        confirmTone="danger"
        isLoading={deleteOutputMutation.isPending}
        onCancel={() => setDeleteOutputTarget(null)}
        onConfirm={() => {
          if (deleteOutputTarget) {
            deleteOutputMutation.mutate(deleteOutputTarget.id)
          }
        }}
      />

      <ConfirmModal
        open={Boolean(deletePenerimaTarget)}
        title="Hapus penerima?"
        description={deletePenerimaTarget ? `Penerima "${deletePenerimaTarget.nama}" akan dihapus dari pekerjaan ini.` : undefined}
        confirmLabel="Hapus"
        confirmTone="danger"
        isLoading={deletePenerimaMutation.isPending}
        onCancel={() => setDeletePenerimaTarget(null)}
        onConfirm={() => {
          if (deletePenerimaTarget) {
            deletePenerimaMutation.mutate(deletePenerimaTarget.id)
          }
        }}
      />

      <ConfirmModal
        open={Boolean(deleteFotoTarget)}
        title="Hapus foto?"
        description={deleteFotoTarget ? `Foto "${deleteFotoTarget.keterangan || 'dokumentasi'}" akan dihapus.` : undefined}
        confirmLabel="Hapus"
        confirmTone="danger"
        isLoading={deleteFotoMutation.isPending}
        onCancel={() => setDeleteFotoTarget(null)}
        onConfirm={() => {
          if (deleteFotoTarget) {
            deleteFotoMutation.mutate(deleteFotoTarget.id)
          }
        }}
      />

      <ConfirmModal
        open={bulkDeletePenerimaOpen}
        title={`Hapus ${selectedPenerimaIds.length} penerima?`}
        description="Penerima terpilih akan dihapus dari pekerjaan ini. Foto terkait tidak dihapus otomatis."
        confirmLabel="Hapus terpilih"
        confirmTone="danger"
        isLoading={bulkDeletePenerimaMutation.isPending}
        onCancel={() => setBulkDeletePenerimaOpen(false)}
        onConfirm={() => {
          if (selectedPenerimaIds.length > 0) {
            bulkDeletePenerimaMutation.mutate(selectedPenerimaIds)
          }
        }}
      />

      <ConfirmModal
        open={bulkDeleteFotoOpen}
        title={`Hapus ${selectedFotoIds.length} foto?`}
        description="Foto terpilih akan dihapus permanen. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus terpilih"
        confirmTone="danger"
        isLoading={bulkDeleteFotoMutation.isPending}
        onCancel={() => setBulkDeleteFotoOpen(false)}
        onConfirm={() => {
          if (selectedFotoIds.length > 0) {
            bulkDeleteFotoMutation.mutate(selectedFotoIds)
          }
        }}
      />

      <ImportPenerimaDialog
        open={importPenerimaOpen}
        onClose={() => setImportPenerimaOpen(false)}
        pekerjaanId={pekerjaanId}
        outputs={outputList}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ['pekerjaan', 'detail', pekerjaanId] })
        }}
      />

      {/* PIN dialog for unlocking penerima data */}
      {pinDialogOpen && (
        <div className="upload-modal-backdrop" onClick={() => setPinDialogOpen(false)}>
          <div onClick={(event) => event.stopPropagation()}>
            <div className="neo-surface neo-surface--shadow upload-modal-shell">
              <div className="modal-header-row">
                <div>
                  <div className="modal-eyebrow">PIN Keamanan</div>
                  <div className="modal-title">Masukkan PIN untuk membuka data NIK/alamat</div>
                  <div className="modal-subcopy">
                    Data NIK dan Alamat penerima disensor untuk privasi. PIN default: 123456.
                  </div>
                </div>
                <Button type="button" variant="neutral" onClick={() => setPinDialogOpen(false)}>
                  <X size={16} />
                </Button>
              </div>
              <div className="upload-modal-content">
                <div style={{ textAlign: 'center', marginBottom: 16 }}>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={pinInput}
                    onChange={(e) => { setPinInput(e.target.value); setPinError(false) }}
                    onKeyDown={(e) => { if (e.key === 'Enter') handlePinSubmit() }}
                    autoFocus
                    style={{
                      width: 180,
                      textAlign: 'center',
                      fontSize: 28,
                      letterSpacing: 12,
                      fontFamily: 'monospace',
                      padding: '8px 16px',
                      border: '1px solid #d1d5db',
                      borderRadius: 8,
                      outline: 'none',
                      ...(pinError ? { borderColor: '#dc2626', boxShadow: '0 0 0 2px #fecaca' } : {}),
                    }}
                  />
                </div>
                {pinError && (
                  <div style={{ color: '#dc2626', textAlign: 'center', fontSize: 13, marginBottom: 8 }}>
                    PIN salah, silakan coba lagi.
                  </div>
                )}
                <div className="neo-form-actions">
                  <Button type="button" variant="neutral" onClick={() => setPinDialogOpen(false)}>
                    Batal
                  </Button>
                  <Button type="button" onClick={handlePinSubmit}>
                    Verifikasi
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {currentPreviewFoto ? (
        <div className="upload-modal-backdrop" onClick={closePhotoPreview}>
          <div className="preview-modal-shell" onClick={(e) => e.stopPropagation()}>
            <div className="neo-surface neo-surface--shadow preview-modal-inner">
              <div className="modal-header-row">
                <div>
                  <div className="modal-eyebrow">
                    PREVIEW FOTO {previewPhotos.length > 1 ? `(${previewIndex + 1} / ${previewPhotos.length})` : ''}
                  </div>
                  <div className="modal-title">{currentPreviewFoto.keterangan || 'Foto pekerjaan'}</div>
                  <div className="modal-subcopy">{formatDateTime(currentPreviewFoto.created_at)}</div>
                </div>

                <div className="modal-header-actions">
                  {previewPhotos.length > 1 && (
                    <>
                      <Button type="button" variant="neutral" size="sm" onClick={() => setPreviewIndex((i) => (i - 1 + previewPhotos.length) % previewPhotos.length)}>
                        ←
                      </Button>
                      <Button type="button" variant="neutral" size="sm" onClick={() => setPreviewIndex((i) => (i + 1) % previewPhotos.length)}>
                        →
                      </Button>
                    </>
                  )}
                  <Button type="button" variant="neutral" onClick={closePhotoPreview}>
                    <X size={16} />
                    <span>Tutup</span>
                  </Button>
                </div>
              </div>

              <div className="preview-modal-body">
                <div className="preview-modal-image-wrap">
                  <img
                    src={currentPreviewFoto.foto_url || currentPreviewFoto.foto_thumb_url || ''}
                    alt={currentPreviewFoto.keterangan || 'Preview foto'}
                    className="preview-modal-image"
                  />
                </div>

                <div className="preview-modal-sidebar">
                  <div className="preview-detail-card">
                    <div className="preview-detail-label">Detail</div>
                    <div className="preview-detail-rows">
                      <div>
                        <span className="preview-detail-muted">Output:</span>{' '}
                        <strong>{currentPreviewFoto.komponen?.komponen || stringValue(currentPreviewFoto.komponen_id)}</strong>
                        {orphanFotos.some((f) => f.id === currentPreviewFoto.id) ? (
                          <span className="preview-detail-muted"> (orphan)</span>
                        ) : null}
                      </div>
                      <div>
                        <span className="preview-detail-muted">Slot:</span> <strong>{currentPreviewFoto.keterangan || '-'}</strong>
                      </div>
                      <div>
                        <span className="preview-detail-muted">Koordinat:</span>{' '}
                        <strong>{formatKoordinatDisplay(currentPreviewFoto.koordinat)}</strong>
                      </div>
                      <div>
                        <span className="preview-detail-muted">Validasi:</span>{' '}
                        <span
                          className={cn(
                            'preview-detail-valid',
                            currentPreviewFoto.validasi_koordinat ? 'preview-detail-valid--ok' : 'preview-detail-valid--bad',
                          )}
                        >
                          {currentPreviewFoto.validasi_koordinat ? 'Valid' : 'Belum valid'}
                        </span>
                        {currentPreviewFoto.validasi_koordinat_message ? (
                          <div className="preview-detail-muted" style={{ marginTop: 4 }}>
                            {currentPreviewFoto.validasi_koordinat_message}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="preview-actions">
                    {orphanFotos.some((f) => f.id === currentPreviewFoto.id) ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          const foto = currentPreviewFoto
                          closePhotoPreview()
                          openAttachFoto(foto)
                        }}
                      >
                        <Link2 size={16} />
                        <span>Lampirkan ke komponen</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="neutral"
                        onClick={() => {
                          const relatedOutput = outputList.find((output) => output.id === currentPreviewFoto.komponen_id)
                          if (relatedOutput) {
                            setUploadTarget({
                              output: relatedOutput,
                              slot: normalizeFotoProgress(currentPreviewFoto.keterangan),
                              replaceFotoId: currentPreviewFoto.id,
                              existingUnitIndex: currentPreviewFoto.unit_index,
                              ...(currentPreviewFoto.penerima_id
                                ? {
                                    penerima: penerimaList.find((p) => p.id === currentPreviewFoto.penerima_id),
                                  }
                                : {}),
                            })
                            setUploadFile(null)
                            closePhotoPreview()
                          }
                        }}
                      >
                        <Upload size={16} />
                        <span>Ganti foto</span>
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        const foto = currentPreviewFoto
                        closePhotoPreview()
                        openEditFotoKoordinat(foto)
                      }}
                    >
                      <MapPin size={16} />
                      <span>
                        {isFotoKoordinatInvalid(currentPreviewFoto)
                          ? 'Perbaiki koordinat'
                          : 'Edit koordinat'}
                      </span>
                    </Button>

                    <Button
                      type="button"
                      variant="danger"
                      onClick={() => {
                        setDeleteFotoTarget(currentPreviewFoto)
                        closePhotoPreview()
                      }}
                    >
                      <Trash2 size={16} />
                      <span>Hapus foto</span>
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {attachFotoTarget ? (
        <div className="upload-modal-backdrop" onClick={closeAttachFoto}>
          <div onClick={(event) => event.stopPropagation()}>
            <div className="neo-surface neo-surface--shadow upload-modal-shell">
              <div className="modal-header-row">
                <div>
                  <div className="modal-eyebrow modal-eyebrow--upload">Lampirkan foto</div>
                  <div className="modal-title">Pindahkan ke komponen tersedia</div>
                  <div className="modal-subcopy">
                    Slot {attachFotoTarget.keterangan || '-'} · dari{' '}
                    {attachFotoTarget.komponen?.komponen || stringValue(attachFotoTarget.komponen_id) || 'tanpa komponen'}
                  </div>
                </div>
                <Button type="button" variant="neutral" onClick={closeAttachFoto}>
                  <X size={16} />
                </Button>
              </div>

              <div className="upload-modal-content">
                <div className="neo-form" style={{ display: 'grid', gap: 12 }}>
                  <FieldGroup label="Komponen tujuan">
                    <select
                      className="neo-input"
                      value={attachKomponenId}
                      onChange={(event) => {
                        setAttachKomponenId(event.target.value)
                        setAttachPenerimaId('')
                      }}
                    >
                      {outputList.map((output) => (
                        <option key={output.id} value={String(output.id)}>
                          {output.komponen}
                          {output.penerima_is_optional ? ' (Komunal)' : ''}
                        </option>
                      ))}
                    </select>
                  </FieldGroup>

                  {attachNeedsPenerima ? (
                    <FieldGroup label="Penerima">
                      {penerimaList.length === 0 ? (
                        <span className="hint-text">Belum ada penerima. Tambahkan di tab Penerima dulu.</span>
                      ) : (
                        <select
                          className="neo-input"
                          value={attachPenerimaId}
                          onChange={(event) => setAttachPenerimaId(event.target.value)}
                        >
                          <option value="">Pilih penerima</option>
                          {penerimaList.map((penerima) => (
                            <option key={penerima.id} value={String(penerima.id)}>
                              {penerima.nama}
                              {penerima.is_komunal ? ' (Komunal)' : ''}
                            </option>
                          ))}
                        </select>
                      )}
                    </FieldGroup>
                  ) : null}

                  {attachErrorMessage ? <div className="form-error">{attachErrorMessage}</div> : null}

                  <div className="detail-inline-controls" style={{ justifyContent: 'flex-end', gap: 8 }}>
                    <Button type="button" variant="neutral" onClick={closeAttachFoto} disabled={attachFotoMutation.isPending}>
                      Batal
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={handleAttachFotoSubmit}
                      disabled={attachFotoMutation.isPending || !attachKomponenId}
                    >
                      {attachFotoMutation.isPending ? <Spinner /> : <Link2 size={16} />}
                      <span>{attachFotoMutation.isPending ? 'Menyimpan...' : 'Lampirkan'}</span>
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {editFotoTarget ? (
        <div className="upload-modal-backdrop" onClick={closeEditFotoKoordinat}>
          <div onClick={(event) => event.stopPropagation()}>
            <div className="neo-surface neo-surface--shadow upload-modal-shell">
              <div className="modal-header-row">
                <div>
                  <div className="modal-eyebrow modal-eyebrow--upload">Edit koordinat</div>
                  <div className="modal-title">
                    {editFotoTarget.komponen?.komponen || stringValue(editFotoTarget.komponen_id)}
                  </div>
                  <div className="modal-subcopy">
                    Slot {normalizeFotoProgress(editFotoTarget.keterangan)}
                    {editFotoTarget.unit_index != null && Number(editFotoTarget.unit_index) > 0
                      ? ` · Unit ${editFotoTarget.unit_index}`
                      : ''}
                    {' · '}
                    foto tetap sama, hanya koordinat yang diubah
                  </div>
                </div>
                <Button type="button" variant="neutral" onClick={closeEditFotoKoordinat}>
                  <X size={16} />
                </Button>
              </div>

              <div className="upload-modal-content">
                {editFotoTarget.foto_thumb_url || editFotoTarget.foto_url ? (
                  <div className="neo-surface neo-surface--highlight" style={{ textAlign: 'center' }}>
                    <img
                      src={editFotoTarget.foto_thumb_url || editFotoTarget.foto_url || ''}
                      alt={editFotoTarget.keterangan || 'Preview'}
                      style={{ maxHeight: 160, maxWidth: '100%', objectFit: 'contain', borderRadius: 8 }}
                    />
                  </div>
                ) : null}

                {editFotoTarget.validasi_koordinat_message ? (
                  <div className="form-error" style={{ marginBottom: 0 }}>
                    {editFotoTarget.validasi_koordinat_message}
                  </div>
                ) : null}

                <div className="neo-surface neo-surface--highlight">
                  <div className="upload-section-title">Koordinat GPS (wajib, harus di desa pekerjaan)</div>
                  <KoordinatMapPicker
                    value={editKoordinat}
                    onChange={setEditKoordinat}
                    onStatusChange={setEditExtractionStatus}
                  />
                  {editExtractionStatus ? <div className="upload-status">{editExtractionStatus}</div> : null}
                  {editKoordinatValidation ? (
                    <div
                      className={cn(
                        'upload-status',
                        editKoordinatValidation.loading
                          ? ''
                          : editKoordinatValidation.valid
                            ? 'upload-status--ok'
                            : 'upload-status--warn',
                      )}
                    >
                      {editKoordinatValidation.message}
                      {!editKoordinatValidation.loading && !editKoordinatValidation.valid ? (
                        <div style={{ marginTop: 4, fontWeight: 600 }}>
                          Simpan tetap diizinkan. Status GPS invalid tetap tercatat sampai koordinat
                          sesuai desa pekerjaan.
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {editErrorMessage ? <div className="form-error">{editErrorMessage}</div> : null}

                <div className="neo-form-actions">
                  <Button
                    type="button"
                    isLoading={editFotoKoordinatMutation.isPending}
                    disabled={!canSubmitEditKoordinat || editFotoKoordinatMutation.isPending}
                    onClick={() => {
                      if (!editFotoTarget || !canSubmitEditKoordinat) return
                      editFotoKoordinatMutation.mutate({
                        foto: editFotoTarget,
                        koordinat: editKoordinat.trim(),
                      })
                    }}
                  >
                    <MapPin size={16} />
                    <span>Simpan koordinat</span>
                  </Button>
                  <Button
                    type="button"
                    variant="neutral"
                    onClick={closeEditFotoKoordinat}
                    disabled={editFotoKoordinatMutation.isPending}
                  >
                    Batal
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {uploadTarget ? (
        <div className="upload-modal-backdrop" onClick={() => setUploadTarget(null)}>
          <div onClick={(event) => event.stopPropagation()}>
            <div className="neo-surface neo-surface--shadow upload-modal-shell">
              <div className="modal-header-row">
                <div>
                  <div className="modal-eyebrow modal-eyebrow--upload">
                    {uploadTarget.replaceFotoId ? 'Ganti foto' : 'Upload foto'}
                  </div>
                  <div className="modal-title">{uploadTarget.output.komponen}</div>
                  <div className="modal-subcopy">
                    Slot {uploadTarget.slot} — {stringValue(uploadTarget.output.volume)}{' '}
                    {uploadTarget.output.satuan || ''}
                    {uploadTarget.replaceFotoId ? ' · mengganti file foto existing' : ''}
                  </div>
                </div>
                <Button type="button" variant="neutral" onClick={() => setUploadTarget(null)}>
                  <X size={16} />
                </Button>
              </div>

              <div className="upload-modal-content">
                <div className="neo-surface neo-surface--highlight">
                  <div className="upload-section-title">Koordinat GPS (wajib)</div>
                  <KoordinatMapPicker
                    value={uploadKoordinat}
                    onChange={setUploadKoordinat}
                    onStatusChange={setExtractionStatus}
                  />
                  {extractionStatus ? <div className="upload-status">{extractionStatus}</div> : null}
                  {koordinatValidation ? (
                    <div
                      className={cn(
                        'upload-status',
                        koordinatValidation.loading
                          ? ''
                          : koordinatValidation.valid
                            ? 'upload-status--ok'
                            : 'upload-status--warn',
                      )}
                    >
                      {koordinatValidation.message}
                      {!koordinatValidation.loading && !koordinatValidation.valid ? (
                        <div style={{ marginTop: 4, fontWeight: 600 }}>
                          Upload tetap diizinkan. Foto akan tersimpan dengan catatan GPS invalid
                          (bisa diperbaiki nanti).
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="neo-surface neo-surface--highlight">
                  <div className="upload-section-title">Pilih file foto</div>
                  <input
                    ref={uploadInputRef}
                    type="file"
                    accept="image/*"
                    className="neo-input neo-input--file"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null
                      setUploadFile(file)
                      if (!file) {
                        setExtractionStatus(null)
                      }
                    }}
                  />
                  <div className="upload-hint">
                    Foto akan dikirim dengan konteks output dan slot yang dipilih. Jika koneksi gagal, file disimpan sementara dan dikirim ulang otomatis.
                  </div>
                </div>

                <div className="neo-form-actions">
                  <Button
                    type="button"
                    isLoading={uploadFotoMutation.isPending}
                    disabled={!canSubmitFotoUpload}
                    onClick={() => {
                      if (!uploadFile || !canSubmitFotoUpload) return
                      const mutationInput: {
                        file: File
                        output: Output
                        slot: string
                        penerima?: Penerima | undefined
                        koordinat: string
                        replaceFotoId?: number
                        existingUnitIndex?: number | null
                      } = {
                        file: uploadFile,
                        output: uploadTarget.output,
                        slot: uploadTarget.slot,
                        koordinat: uploadKoordinat.trim(),
                      }
                      if (uploadTarget.penerima) {
                        mutationInput.penerima = uploadTarget.penerima
                      }
                      if (uploadTarget.replaceFotoId) {
                        mutationInput.replaceFotoId = uploadTarget.replaceFotoId
                        mutationInput.existingUnitIndex = uploadTarget.existingUnitIndex ?? null
                      }
                      uploadFotoMutation.mutate(mutationInput)
                    }}
                  >
                    <Upload size={16} />
                    <span>
                      {uploadTarget.replaceFotoId
                        ? koordinatValidation && !koordinatValidation.valid
                          ? 'Simpan (GPS invalid)'
                          : 'Simpan ganti foto'
                        : koordinatValidation && !koordinatValidation.valid
                          ? 'Unggah (GPS invalid)'
                          : 'Unggah foto'}
                    </span>
                  </Button>
                  <Button type="button" variant="neutral" onClick={() => setUploadTarget(null)}>
                    Batal
                  </Button>
                </div>
                {!canSubmitFotoUpload && uploadFile && hasParsableKoordinat(uploadKoordinat) && koordinatValidation?.loading ? (
                  <div className="upload-hint">Menunggu validasi koordinat…</div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function tiketPrioritasTone(prioritas?: string | null): MetricTone {
  if (prioritas === 'high' || prioritas === 'tinggi') return 'danger'
  if (prioritas === 'medium' || prioritas === 'sedang') return 'warning'
  return 'neutral'
}

function tiketPrioritasLabel(prioritas?: string | null) {
  const labels: Record<string, string> = {
    low: 'Rendah',
    medium: 'Sedang',
    high: 'Tinggi',
    rendah: 'Rendah',
    sedang: 'Sedang',
    tinggi: 'Tinggi',
  }
  return labels[prioritas || ''] || prioritas || '-'
}

function tiketKategoriLabel(kategori?: string | null) {
  const labels: Record<string, string> = {
    bug: 'Bug',
    request: 'Request',
    lapangan: 'Lapangan',
    document: 'Dokumen',
    other: 'Umum',
  }
  return labels[kategori || ''] || kategori || '-'
}

function stringValue(value?: number | string | null) {
  if (value === undefined || value === null) return '-'
  const text = `${value}`.trim()
  return text || '-'
}

function recordText(record: unknown, key: string) {
  if (!record || typeof record !== 'object') return undefined
  const value = (record as Record<string, unknown>)[key]
  return typeof value === 'string' || typeof value === 'number' ? `${value}` : undefined
}

function pickFirstText(values: Array<string | number | null | undefined>) {
  for (const value of values) {
    if (value === undefined || value === null) continue
    const text = `${value}`.trim()
    if (text) return text
  }
  return '-'
}

function normalizeArray(values?: string[] | null) {
  return (values || []).map((value) => `${value}`.trim()).filter(Boolean)
}

function normalizeSlotLabel(value?: string | null) {
  return `${value || ''}`.trim()
}

/** Progress fisik aman untuk Select / update (dukung legacy "50%|Unit 2"). */
function normalizeFotoProgress(value?: string | null): string {
  const options = ['0%', '25%', '50%', '75%', '100%'] as const
  if (!value) return '0%'
  const base = (String(value).split('|')[0] ?? '').trim()
  if ((options as readonly string[]).includes(base)) return base
  if ((options as readonly string[]).includes(`${base}%`)) return `${base}%`
  return base || '0%'
}

function normalizeOptionalNumber(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const numeric = Number(trimmed)
  return Number.isFinite(numeric) ? numeric : undefined
}

type PenerimaPayload = {
  pekerjaan_id: number
  nama: string
  jumlah_jiwa?: number
  nik?: string
  alamat?: string
  is_komunal?: boolean
}

type OutputPayload = {
  pekerjaan_id: number
  komponen: string
  satuan?: string
  volume?: number | string | null
  penerima_is_optional?: boolean
}

export {}
