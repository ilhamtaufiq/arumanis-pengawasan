import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, FileSpreadsheet, RefreshCw, X } from 'lucide-react'
import { formatApiError, generatePaketAddendum, getGeneratePaketPrefill } from '@/lib/api'
import { formatCurrency, formatDate } from '@/lib/format'
import {
  fallbackNamaBerkasPaket,
  generatePaketFormToPayload,
  GENERATE_PAKET_MODEL_OPTIONS,
  prefillToGeneratePaketForm,
  type GeneratePaketForm,
} from '@/lib/generate-paket-addendum'
import { Button, DetailRow, FieldGroup, Input, LoadingRow, Textarea } from '@/components/ui'

type GeneratePaketAddendumDialogProps = {
  addendumId: number
  addendumKe?: number | undefined
  onClose: () => void
}

type DokumenKey = keyof GeneratePaketForm['dokumen']
type PejabatKey = keyof GeneratePaketForm['pejabat']
type PenyediaKey = keyof GeneratePaketForm['penyedia']

const PEJABAT_FIELDS: Array<{ key: PejabatKey; label: string; area?: boolean }> = [
  { key: 'nama_ppk', label: 'Nama PPK' },
  { key: 'nip_ppk', label: 'NIP PPK' },
  { key: 'jabatan_ppk', label: 'Jabatan PPK' },
  { key: 'alamat_ppk', label: 'Alamat PPK', area: true },
  { key: 'dasar_sk_ppk', label: 'Dasar SK PPK', area: true },
  { key: 'nama_pptk', label: 'Nama PPTK' },
  { key: 'nama_pengawas', label: 'Nama pengawas' },
  { key: 'ketua_tim', label: 'Ketua tim peneliti' },
  { key: 'anggota_tim_1', label: 'Anggota tim peneliti 1' },
  { key: 'anggota_tim_2', label: 'Anggota tim peneliti 2' },
  { key: 'anggota_tim_3', label: 'Anggota tim peneliti 3' },
  { key: 'sk_tim_peneliti', label: 'SK tim peneliti' },
  { key: 'dasar_sk_tim', label: 'Dasar SK tim peneliti', area: true },
]

const PENYEDIA_FIELDS: Array<{ key: PenyediaKey; label: string; area?: boolean; hint?: string }> = [
  { key: 'nama', label: 'Nama penyedia' },
  { key: 'alamat', label: 'Alamat penyedia', area: true },
  { key: 'direktur', label: 'Direktur' },
  { key: 'pelaksana', label: 'Pelaksana', hint: 'Diisi manual, tidak ada di data sistem.' },
  { key: 'akta', label: 'Akta perusahaan', area: true },
]

/** Nilai kosong tampil —, bukan Rp0. */
function formatNilai(value: number | null | undefined) {
  return value == null ? '—' : formatCurrency(value)
}

function formatTanggal(value: string | null | undefined) {
  return value ? formatDate(value) : '—'
}

function FieldTeks({
  label,
  value,
  onChange,
  type = 'text',
  hint,
  placeholder,
  disabled,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  type?: string
  hint?: string | undefined
  placeholder?: string | undefined
  disabled?: boolean | undefined
}) {
  return (
    <FieldGroup label={label} hint={hint}>
      <Input
        type={type}
        value={value}
        placeholder={placeholder}
        aria-label={label}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </FieldGroup>
  )
}

function FieldArea({
  label,
  value,
  onChange,
  hint,
  rows = 2,
  disabled,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  hint?: string | undefined
  rows?: number
  disabled?: boolean | undefined
}) {
  return (
    <FieldGroup label={label} hint={hint}>
      <Textarea
        rows={rows}
        value={value}
        aria-label={label}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </FieldGroup>
  )
}

function unduhBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const tautan = document.createElement('a')
  tautan.href = url
  tautan.download = filename
  tautan.click()
  URL.revokeObjectURL(url)
}

export function GeneratePaketAddendumDialog({
  addendumId,
  addendumKe,
  onClose,
}: GeneratePaketAddendumDialogProps) {
  const [form, setForm] = useState<GeneratePaketForm | null>(null)
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  // Prefill hanya mengisi form sekali; refetch tidak menimpa editan pengawas.
  const prefillDimuat = useRef(false)

  const prefillQuery = useQuery({
    queryKey: ['kontrak-addendum', 'generate-paket-prefill', addendumId],
    queryFn: () => getGeneratePaketPrefill(addendumId),
    retry: false,
  })
  const prefill = prefillQuery.data

  useEffect(() => {
    if (prefill && !prefillDimuat.current) {
      prefillDimuat.current = true
      setForm(prefillToGeneratePaketForm(prefill))
    }
  }, [prefill])

  const setDokumen = (doc: DokumenKey, key: string, value: string) =>
    setForm((current) =>
      current
        ? {
            ...current,
            dokumen: {
              ...current.dokumen,
              [doc]: { ...current.dokumen[doc], [key]: value },
            },
          }
        : current,
    )

  const setPejabat = (key: PejabatKey, value: string) =>
    setForm((current) =>
      current ? { ...current, pejabat: { ...current.pejabat, [key]: value } } : current,
    )

  const setPenyedia = (key: PenyediaKey, value: string) =>
    setForm((current) =>
      current ? { ...current, penyedia: { ...current.penyedia, [key]: value } } : current,
    )

  const handleGenerate = async () => {
    if (!form || generating) return
    setGenerating(true)
    setGenerateError(null)
    setSuccessMessage(null)
    try {
      const hasil = await generatePaketAddendum(addendumId, generatePaketFormToPayload(form))
      const filename = hasil.filename || fallbackNamaBerkasPaket(form.addendum_ke)
      unduhBlob(hasil.blob, filename)
      setSuccessMessage(
        `Paket addendum berhasil dibuat dan diunduh sebagai ${filename}. Isian form hanya berlaku untuk berkas ini.`,
      )
    } catch (error) {
      setGenerateError(formatApiError(error, 'Gagal membuat paket addendum.'))
    } finally {
      setGenerating(false)
    }
  }

  const judulKe = form?.addendum_ke || (addendumKe ? String(addendumKe) : '')

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Generate Paket Addendum">
      <div className="modal-shell generate-paket-modal-shell">
        <div className="modal-header">
          <div>
            <h2>
              <FileSpreadsheet className="inline-icon" size={18} /> Generate Paket Addendum
              {judulKe ? ` ke-${judulKe}` : ''}
            </h2>
            <p className="modal-subtitle">
              Isian terisi otomatis dari data sistem dan dapat diubah sebelum diunduh sebagai
              berkas Excel satu paket. Mengubah nomor atau tanggal di form ini tidak mengubah
              data addendum maupun penomoran dokumen.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            disabled={generating}
            aria-label="Tutup"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {prefillQuery.isLoading ? (
          <LoadingRow>Memuat isian paket addendum dari data sistem...</LoadingRow>
        ) : prefillQuery.isError || !prefill ? (
          <div className="stack stack--compact">
            <div className="form-error" role="alert" style={{ whiteSpace: 'pre-line' }}>
              {formatApiError(
                prefillQuery.error,
                'Isian paket addendum tidak dapat dimuat. Pastikan backend generate paket sudah tersedia, lalu coba lagi.',
              )}
            </div>
            <div className="neo-form-actions">
              <Button
                type="button"
                variant="neutral"
                size="sm"
                isLoading={prefillQuery.isFetching}
                disabled={prefillQuery.isFetching}
                onClick={() => void prefillQuery.refetch()}
              >
                <RefreshCw size={14} />
                Coba lagi
              </Button>
              <Button type="button" variant="neutral" size="sm" onClick={onClose}>
                Tutup
              </Button>
            </div>
          </div>
        ) : !form ? (
          <LoadingRow>Menyiapkan form paket addendum...</LoadingRow>
        ) : (
          <>
            <section className="generate-paket-section">
              <h3>Ringkasan kontrak</h3>
              <div className="detail-grid detail-grid--auto">
                <DetailRow label="Pekerjaan" value={prefill.kontrak.pekerjaan || '—'} />
                <DetailRow label="Kegiatan" value={prefill.kontrak.kegiatan || '—'} />
                <DetailRow label="Sub kegiatan" value={prefill.kontrak.sub_kegiatan || '—'} />
                <DetailRow label="Lokasi" value={prefill.kontrak.lokasi || '—'} />
                <DetailRow
                  label="Nomor kontrak awal"
                  value={prefill.kontrak.nomor_kontrak_awal || '—'}
                />
                <DetailRow
                  label="Tanggal kontrak awal"
                  value={formatTanggal(prefill.kontrak.tanggal_kontrak_awal)}
                />
                <DetailRow label="Nilai kontrak awal" value={formatNilai(prefill.kontrak.nilai_awal)} />
                <DetailRow label="Nilai kontrak akhir" value={formatNilai(prefill.kontrak.nilai_akhir)} />
                <DetailRow
                  label="Tanggal selesai awal"
                  value={formatTanggal(prefill.kontrak.tanggal_selesai_awal)}
                />
                <DetailRow
                  label="Tanggal selesai baru"
                  value={formatTanggal(prefill.kontrak.tanggal_selesai_baru)}
                />
              </div>
              <p className="hint-text">
                Ringkasan ini dari data kontrak dan tidak diubah di form; perbaiki lewat data
                kontrak/addendum bila ada yang keliru.
              </p>
            </section>

            <section className="generate-paket-section">
              <h3>Model dan alasan perubahan</h3>
              <div className="neo-form-grid">
                <FieldGroup label="Model adendum">
                  <select
                    className="neo-input"
                    aria-label="Model adendum"
                    value={form.model}
                    disabled={generating}
                    onChange={(event) =>
                      setForm((current) =>
                        current ? { ...current, model: Number(event.target.value) } : current,
                      )
                    }
                  >
                    {GENERATE_PAKET_MODEL_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </FieldGroup>
                <FieldTeks
                  label="Addendum ke"
                  type="number"
                  value={form.addendum_ke}
                  disabled={generating}
                  hint="Kosongkan untuk memakai urutan dari data addendum."
                  onChange={(value) =>
                    setForm((current) => (current ? { ...current, addendum_ke: value } : current))
                  }
                />
              </div>
              {prefill.catatan_model ? (
                prefill.model_terdeteksi ? (
                  <p className="hint-text">{prefill.catatan_model}</p>
                ) : (
                  <div className="generate-paket-warn" role="alert">
                    <AlertTriangle size={16} />
                    <span>{prefill.catatan_model}</span>
                  </div>
                )
              ) : null}
              <FieldArea
                label="Alasan perubahan"
                rows={4}
                value={form.alasan_perubahan}
                disabled={generating}
                onChange={(value) =>
                  setForm((current) =>
                    current ? { ...current, alasan_perubahan: value } : current,
                  )
                }
              />
            </section>

            <section className="generate-paket-section">
              <h3>Nomor dan tanggal dokumen</h3>
              <p className="hint-text">
                Nomor terisi dari penomoran sistem bila sudah dibuat. Kosongkan field untuk
                mengosongkannya di berkas hasil; perubahan di sini tidak mengubah penomoran.
              </p>

              <h4 className="generate-paket-doc-title">Surat permohonan pembahasan</h4>
              <div className="neo-form-grid">
                <FieldTeks
                  label="Nomor permohonan (dari penyedia, isi manual)"
                  value={form.dokumen.permohonan.nomor}
                  disabled={generating}
                  onChange={(value) => setDokumen('permohonan', 'nomor', value)}
                />
                <FieldTeks
                  label="Tanggal permohonan"
                  type="date"
                  value={form.dokumen.permohonan.tanggal}
                  disabled={generating}
                  onChange={(value) => setDokumen('permohonan', 'tanggal', value)}
                />
              </div>

              <h4 className="generate-paket-doc-title">Surat undangan pembahasan</h4>
              <div className="neo-form-grid">
                <FieldTeks
                  label="Nomor undangan"
                  value={form.dokumen.undangan.nomor}
                  disabled={generating}
                  onChange={(value) => setDokumen('undangan', 'nomor', value)}
                />
                <FieldTeks
                  label="Tanggal undangan"
                  type="date"
                  value={form.dokumen.undangan.tanggal}
                  disabled={generating}
                  onChange={(value) => setDokumen('undangan', 'tanggal', value)}
                />
              </div>

              <h4 className="generate-paket-doc-title">Berita acara negosiasi harga</h4>
              <div className="neo-form-grid">
                <FieldTeks
                  label="Nomor BA negosiasi"
                  value={form.dokumen.ba_negosiasi.nomor}
                  disabled={generating}
                  onChange={(value) => setDokumen('ba_negosiasi', 'nomor', value)}
                />
                <FieldTeks
                  label="Tanggal BA negosiasi"
                  type="date"
                  value={form.dokumen.ba_negosiasi.tanggal}
                  disabled={generating}
                  onChange={(value) => setDokumen('ba_negosiasi', 'tanggal', value)}
                />
                <FieldTeks
                  label="Tempat negosiasi"
                  value={form.dokumen.ba_negosiasi.tempat}
                  disabled={generating}
                  onChange={(value) => setDokumen('ba_negosiasi', 'tempat', value)}
                />
              </div>
              <FieldArea
                label="Dasar negosiasi"
                value={form.dokumen.ba_negosiasi.dasar}
                disabled={generating}
                onChange={(value) => setDokumen('ba_negosiasi', 'dasar', value)}
              />

              <h4 className="generate-paket-doc-title">Risalah rapat pembahasan</h4>
              <div className="neo-form-grid">
                <FieldTeks
                  label="Tanggal risalah"
                  type="date"
                  value={form.dokumen.risalah.tanggal}
                  disabled={generating}
                  onChange={(value) => setDokumen('risalah', 'tanggal', value)}
                />
                <FieldTeks
                  label="Jam risalah"
                  value={form.dokumen.risalah.jam}
                  placeholder="09.00 WIB"
                  disabled={generating}
                  onChange={(value) => setDokumen('risalah', 'jam', value)}
                />
                <FieldTeks
                  label="Tempat risalah"
                  value={form.dokumen.risalah.tempat}
                  disabled={generating}
                  onChange={(value) => setDokumen('risalah', 'tempat', value)}
                />
              </div>

              <h4 className="generate-paket-doc-title">Berita acara penelitian</h4>
              <div className="neo-form-grid">
                <FieldTeks
                  label="Nomor BA penelitian"
                  value={form.dokumen.ba_penelitian.nomor}
                  disabled={generating}
                  onChange={(value) => setDokumen('ba_penelitian', 'nomor', value)}
                />
                <FieldTeks
                  label="Tanggal BA penelitian"
                  type="date"
                  value={form.dokumen.ba_penelitian.tanggal}
                  disabled={generating}
                  onChange={(value) => setDokumen('ba_penelitian', 'tanggal', value)}
                />
              </div>

              <h4 className="generate-paket-doc-title">Berita acara CCO</h4>
              <div className="neo-form-grid">
                <FieldTeks
                  label="Nomor BA CCO"
                  value={form.dokumen.ba_cco.nomor}
                  disabled={generating}
                  onChange={(value) => setDokumen('ba_cco', 'nomor', value)}
                />
                <FieldTeks
                  label="Tanggal BA CCO"
                  type="date"
                  value={form.dokumen.ba_cco.tanggal}
                  disabled={generating}
                  onChange={(value) => setDokumen('ba_cco', 'tanggal', value)}
                />
              </div>

              <h4 className="generate-paket-doc-title">Adendum kontrak</h4>
              <div className="neo-form-grid">
                <FieldTeks
                  label="Nomor adendum"
                  value={form.dokumen.adendum.nomor}
                  disabled={generating}
                  onChange={(value) => setDokumen('adendum', 'nomor', value)}
                />
                <FieldTeks
                  label="Tanggal adendum"
                  type="date"
                  value={form.dokumen.adendum.tanggal}
                  disabled={generating}
                  onChange={(value) => setDokumen('adendum', 'tanggal', value)}
                />
              </div>

              <h4 className="generate-paket-doc-title">Surat perintah pelaksanaan</h4>
              <div className="neo-form-grid">
                <FieldTeks
                  label="Nomor surat perintah"
                  value={form.dokumen.perintah.nomor}
                  disabled={generating}
                  onChange={(value) => setDokumen('perintah', 'nomor', value)}
                />
                <FieldTeks
                  label="Tanggal surat perintah"
                  type="date"
                  value={form.dokumen.perintah.tanggal}
                  disabled={generating}
                  onChange={(value) => setDokumen('perintah', 'tanggal', value)}
                />
              </div>
            </section>

            <section className="generate-paket-section">
              <h3>Pejabat dan tim peneliti</h3>
              <p className="hint-text">
                Terisi otomatis dari pengaturan sistem (PPK, PPTK, pengawas, dan tim peneliti)
                dan dapat diubah untuk berkas ini saja.
              </p>
              <div className="neo-form-grid">
                {PEJABAT_FIELDS.map((field) =>
                  field.area ? (
                    <FieldArea
                      key={field.key}
                      label={field.label}
                      value={form.pejabat[field.key]}
                      disabled={generating}
                      onChange={(value) => setPejabat(field.key, value)}
                    />
                  ) : (
                    <FieldTeks
                      key={field.key}
                      label={field.label}
                      value={form.pejabat[field.key]}
                      disabled={generating}
                      onChange={(value) => setPejabat(field.key, value)}
                    />
                  ),
                )}
              </div>
            </section>

            <section className="generate-paket-section">
              <h3>Penyedia</h3>
              <p className="hint-text">
                Nama, alamat, direktur, dan akta terisi otomatis dari data penyedia; pelaksana
                diisi manual.
              </p>
              <div className="neo-form-grid">
                {PENYEDIA_FIELDS.map((field) =>
                  field.area ? (
                    <FieldArea
                      key={field.key}
                      label={field.label}
                      value={form.penyedia[field.key]}
                      hint={field.hint}
                      disabled={generating}
                      onChange={(value) => setPenyedia(field.key, value)}
                    />
                  ) : (
                    <FieldTeks
                      key={field.key}
                      label={field.label}
                      value={form.penyedia[field.key]}
                      hint={field.hint}
                      disabled={generating}
                      onChange={(value) => setPenyedia(field.key, value)}
                    />
                  ),
                )}
              </div>
            </section>

            <section className="generate-paket-section">
              <h3>Ringkasan CCO</h3>
              <div className="detail-grid detail-grid--auto">
                <DetailRow label="Nilai awal" value={formatNilai(prefill.ringkasan_cco.nilai_awal)} />
                <DetailRow
                  label="Total tambah"
                  value={formatCurrency(prefill.ringkasan_cco.total_tambah)}
                />
                <DetailRow
                  label="Total kurang"
                  value={formatCurrency(prefill.ringkasan_cco.total_kurang)}
                />
                <DetailRow label="Nilai akhir" value={formatNilai(prefill.ringkasan_cco.nilai_akhir)} />
                <DetailRow label="Jumlah item" value={String(prefill.ringkasan_cco.jumlah_item)} />
              </div>
              <p className="hint-text">
                Pratinjau dari item CCO addendum ini. Item tidak diubah di form ini; ubah lewat
                form addendum yang sudah ada, lalu buka kembali dialog ini agar ringkasannya
                terbarui.
              </p>
            </section>

            {generateError ? (
              <div className="form-error" role="alert" style={{ whiteSpace: 'pre-line' }}>
                {generateError}
              </div>
            ) : null}
            {successMessage ? (
              <p className="hint-text" role="status">
                {successMessage}
              </p>
            ) : null}

            <div className="modal-actions">
              <Button type="button" variant="neutral" onClick={onClose} disabled={generating}>
                Tutup
              </Button>
              <Button
                type="button"
                variant="primary"
                isLoading={generating}
                disabled={generating}
                onClick={() => void handleGenerate()}
              >
                <FileSpreadsheet size={14} />
                Generate &amp; Unduh
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
