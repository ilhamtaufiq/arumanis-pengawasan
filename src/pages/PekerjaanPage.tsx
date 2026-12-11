import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError, getPekerjaanList } from '@/lib/api'
import { getPengawasPublicPath, redirectToMainAppSignIn } from '@/lib/sso-token'
import { formatCurrency, formatDate, formatPercent } from '@/lib/format'
import { AnchorButton, Badge, Button, EmptyState, SectionHeader, Spinner, Surface } from '@/components/ui'
import { useState } from 'react'
import { formatPekerjaanLokasi } from '@pengawas/shared/wilayah-fields'
import { getEstimasiFisik, getEstimasiFisikDeviasi } from '@/lib/progress-estimasi-metrics'
import { resolveFotoCount, resolveFotoStatus } from '@/lib/foto-status'

export function PekerjaanPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [queryText, setQueryText] = useState(searchParams.get('search') || '')
  const tahun = searchParams.get('tahun') || ''
  const page = Number(searchParams.get('page') || '1')

  const pekerjaan = useQuery({
    queryKey: ['pekerjaan', 'list', { tahun, search: queryText, page }],
    queryFn: () =>
      getPekerjaanList({
        per_page: 20,
        page,
        tahun: tahun || undefined,
        search: queryText || undefined,
        sort_by: 'created_at',
        sort_direction: 'desc',
      }),
    retry: false,
  })

  const meta = pekerjaan.data?.meta as Record<string, unknown> | undefined
  const currentPage = Number(meta?.current_page || page)
  const lastPage = Number(meta?.last_page || 1)
  const pekerjaanError = pekerjaan.error instanceof ApiError ? pekerjaan.error : null
  const errorTitle =
    pekerjaanError?.status === 401
      ? 'Sesi tidak valid'
      : pekerjaanError?.status === 403
        ? 'Akses ditolak'
        : 'Gagal memuat pekerjaan'
  const errorDescription =
    pekerjaanError?.status === 401
      ? 'Sesi login sudah tidak terbaca oleh server. Masuk ulang untuk memuat daftar pekerjaan.'
      : pekerjaanError?.status === 403
        ? 'Akun ini tidak memiliki izin untuk melihat daftar pekerjaan.'
        : pekerjaanError?.message || 'Terjadi kesalahan saat mengambil data pekerjaan dari server.'

  return (
    <div className="stack">
      <SectionHeader
        title="Pekerjaan"
        description="Daftar paket yang dapat difilter, dibuka, dan dipantau per lokasi."
        action={
          <form
            className="toolbar"
            onSubmit={(event) => {
              event.preventDefault()
              const next = new URLSearchParams(searchParams)
              if (queryText) next.set('search', queryText)
              else next.delete('search')
              setSearchParams(next)
            }}
          >
            <input
              className="neo-input toolbar-input"
              placeholder="Cari paket"
              value={queryText}
              onChange={(event) => setQueryText(event.target.value)}
            />
            <input
              className="neo-input toolbar-input toolbar-input--small"
              placeholder="Tahun"
              value={tahun}
              onChange={(event) => {
                const next = new URLSearchParams(searchParams)
                if (event.target.value) next.set('tahun', event.target.value)
                else next.delete('tahun')
                setSearchParams(next)
              }}
            />
          </form>
        }
      />

      <Surface className="panel">
        {pekerjaan.isPending ? (
          <div className="empty-state">
            <Spinner />
            <div className="empty-state-title">Memuat pekerjaan...</div>
            <div className="empty-state-description">Mengambil data paket dari server.</div>
          </div>
        ) : pekerjaan.isError ? (
          <EmptyState
            title={errorTitle}
            description={errorDescription}
            action={
              <div className="pagination-actions pagination-actions--start">
                <Button type="button" variant="neutral" size="sm" onClick={() => pekerjaan.refetch()}>
                  Coba lagi
                </Button>
                {pekerjaanError?.status === 401 ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      redirectToMainAppSignIn(
                        getPengawasPublicPath(window.location.pathname, window.location.search),
                      )
                    }
                  >
                    Masuk ulang
                  </Button>
                ) : null}
              </div>
            }
          />
        ) : pekerjaan.data?.data?.length ? (
          <div className="table-wrap">
            <table className="neo-table pekerjaan-table">
              <thead>
                <tr>
                  <th>Paket</th>
                  <th>Status</th>
                  <th>Progress Fisik</th>
                  <th>Pagu/Kontrak</th>
                  <th>Foto</th>
                  <th>Penerima</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {pekerjaan.data.data.map((item) => {
                  const fisik = item.progress_estimasi_fisik != null ? getEstimasiFisik(item) : Number(item.progress_total ?? 0)
                  const deviasi = getEstimasiFisikDeviasi(item)
                  const rencana = Math.max(0, Math.min(100, fisik - deviasi))
                  const fotoStatus = resolveFotoStatus(item)
                  const fotoCount = resolveFotoCount(item)
                  const fotoRequired = Number(item.foto_required_count ?? 0)
                  return (
                    <tr key={item.id}>
                      <td data-label="Paket">
                        <div className="table-title">
                          <Link to={`/pekerjaan/${item.id}`}>{item.nama_paket}</Link>
                          <div className="table-subtitle">
                            {formatPekerjaanLokasi(item)} · {item.kode_rekening || '-'} · update {formatDate(item.updated_at)}
                          </div>
                        </div>
                      </td>
                      <td data-label="Status">
                        {item.status === 'canceled' ? (
                          <Badge tone="danger">Dibatalkan</Badge>
                        ) : (
                          <Badge tone="success">Aktif</Badge>
                        )}
                      </td>
                      <td data-label="Progress Fisik">
                        <div className="progress-inline">
                          <div className="progress-track" title={`Realisasi ${formatPercent(fisik)} · rencana ${formatPercent(rencana)}`}>
                            <div className="progress-fill" style={{ width: `${Math.min(100, Math.max(0, fisik))}%` }} />
                            <span className="progress-marker" style={{ left: `${rencana}%` }} aria-hidden="true" />
                          </div>
                          <span className="progress-value">{formatPercent(fisik)}</span>
                        </div>
                        {Math.abs(deviasi) > 0.01 ? (
                          <Badge tone={deviasi < 0 ? 'danger' : 'success'}>Deviasi {formatPercent(deviasi)}</Badge>
                        ) : null}
                      </td>
                      <td data-label="Pagu/Kontrak" className="table-number">{formatCurrency(item.pagu ?? 0)}</td>
                      <td data-label="Foto">
                        {item.foto_count == null && !fotoRequired ? (
                          <span className="table-subtitle">—</span>
                        ) : fotoStatus === 'selesai' ? (
                          <Badge tone="success">{fotoCount} foto</Badge>
                        ) : fotoStatus === 'belum_selesai' ? (
                          <Badge tone="danger">Belum selesai{fotoRequired ? ` ${fotoCount}/${fotoRequired}` : ''}</Badge>
                        ) : (
                          <Badge tone="warning">Belum ada foto</Badge>
                        )}
                      </td>
                      <td data-label="Penerima" className="table-number">
                        {item.penerima_count != null ? item.penerima_count : '—'}
                      </td>
                      <td data-label="Detail">
                        <AnchorButton variant="neutral" to={`/pekerjaan/${item.id}`} className="neo-button--sm">
                          Detail
                        </AnchorButton>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="Tidak ada pekerjaan" description="Gunakan filter untuk menemukan paket yang relevan." />
        )}
      </Surface>

      <div className="pagination">
        <Badge tone="neutral">
          Halaman {currentPage} dari {lastPage}
        </Badge>
        <div className="pagination-actions">
          <button
            type="button"
            className="neo-button neo-button--neutral neo-button--sm"
            onClick={() => {
              const next = new URLSearchParams(searchParams)
              next.set('page', String(Math.max(1, currentPage - 1)))
              setSearchParams(next)
            }}
            disabled={currentPage <= 1}
          >
            Sebelumnya
          </button>
          <button
            type="button"
            className="neo-button neo-button--neutral neo-button--sm"
            onClick={() => {
              const next = new URLSearchParams(searchParams)
              next.set('page', String(Math.min(lastPage, currentPage + 1)))
              setSearchParams(next)
            }}
            disabled={currentPage >= lastPage}
          >
            Berikutnya
          </button>
        </div>
      </div>
    </div>
  )
}
