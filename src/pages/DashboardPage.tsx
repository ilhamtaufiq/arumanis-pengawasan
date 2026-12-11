import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError, getPekerjaanList } from '@/lib/api'
import { getPengawasPublicPath, redirectToMainAppSignIn } from '@/lib/sso-token'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/format'
import { AnchorButton, Badge, Button, EmptyState, MetricCard, SectionHeader, Spinner, Surface } from '@/components/ui'
import { resolveFotoCount, resolveFotoStatus } from '@/lib/foto-status'
import { getEstimasiFisik, getEstimasiFisikDeviasi, getEstimasiKeuangan } from '@/lib/progress-estimasi-metrics'
import { formatPekerjaanLokasi, getKecamatanName } from '@pengawas/shared/wilayah-fields'

export function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tahun = searchParams.get('tahun') || ''
  const [search, setSearch] = useState(searchParams.get('search') || '')

  const pekerjaanQuery = useQuery({
    queryKey: ['pekerjaan', 'dashboard', 'summary', 'active'],
    queryFn: async () => {
      // status=active: exclude paket dibatalkan (selaras portal ProgressRekap / data-quality).
      // summary=1: isi progress_estimasi_* + foto metrics.
      // Paginate (bukan per_page=-1) agar summary relations ter-load penuh (output+foto).
      const perPage = 100
      let page = 1
      let lastPage = 1
      const all: Awaited<ReturnType<typeof getPekerjaanList>>['data'] = []
      const seen = new Set<number>()

      do {
        const batch = await getPekerjaanList({
          page,
          per_page: perPage,
          summary: 1,
          status: 'active',
          sort_by: 'updated_at',
          sort_direction: 'desc',
        })
        // Sort by updated_at tak stabil antar-page → item bisa muncul di 2 page.
        // Dedupe by id agar key React unik.
        for (const item of batch.data ?? []) {
          if (item?.id != null && !seen.has(item.id)) {
            seen.add(item.id)
            all.push(item)
          }
        }
        lastPage = Number(batch.meta?.last_page ?? 1)
        page += 1
      } while (page <= lastPage && page <= 20)

      return { data: all }
    },
    retry: false,
  })

  const pekerjaanData = pekerjaanQuery.data?.data ?? []
  const pekerjaanError = pekerjaanQuery.error instanceof ApiError ? pekerjaanQuery.error : null
  const filteredPekerjaan = useMemo(() => {
    return pekerjaanData.filter((item) => {
      // Guard FE: status canceled tidak ikut KPI/tabel (meski API sudah status=active).
      if (item.status === 'canceled') return false
      const matchesSearch = !search || `${item.nama_paket} ${item.kode_rekening || ''}`.toLowerCase().includes(search.toLowerCase())
      const matchesYear = !tahun || `${item.kegiatan?.tahun_anggaran || ''}` === tahun
      return matchesSearch && matchesYear
    })
  }, [pekerjaanData, search, tahun])

  const availableYears = useMemo(() => {
    return Array.from(
      new Set(
        pekerjaanData
          .map((item) => item.kegiatan?.tahun_anggaran)
          .filter((value): value is string | number => value !== undefined && value !== null),
      ),
    ).map((year) => `${year}`)
  }, [pekerjaanData])

  const totalPekerjaan = filteredPekerjaan.length
  const belumProgressCount = filteredPekerjaan.filter((item) => getEstimasiFisik(item) <= 0).length
  const belumAdaFotoCount = filteredPekerjaan.filter((item) => resolveFotoStatus(item) === 'belum_ada_foto').length
  const belumSelesaiFotoCount = filteredPekerjaan.filter((item) => resolveFotoStatus(item) === 'belum_selesai').length
  const fotoBelumLengkapCount = belumAdaFotoCount + belumSelesaiFotoCount
  const deviasiCount = filteredPekerjaan.filter((item) => Math.abs(getEstimasiFisikDeviasi(item)) > 0.01).length

  const avgFisik = totalPekerjaan
    ? filteredPekerjaan.reduce((sum, item) => sum + getEstimasiFisik(item), 0) / totalPekerjaan
    : 0
  const avgDeviasi = totalPekerjaan
    ? filteredPekerjaan.reduce((sum, item) => sum + getEstimasiFisikDeviasi(item), 0) / totalPekerjaan
    : 0
  // deviasi = realisasi - rencana, jadi rencana rata-rata = fisik - deviasi.
  const avgRencana = Math.max(0, Math.min(100, avgFisik - avgDeviasi))
  const totalPagu = filteredPekerjaan.reduce((sum, item) => sum + Number(item.pagu ?? 0), 0)

  const kecamatanSummary = useMemo(() => {
    const map = new Map<string, { nama: string; paket: number; pagu: number; fisik: number }>()
    for (const item of filteredPekerjaan) {
      const nama = getKecamatanName(item.kecamatan) || 'Tanpa kecamatan'
      const entry = map.get(nama) ?? { nama, paket: 0, pagu: 0, fisik: 0 }
      entry.paket += 1
      entry.pagu += Number(item.pagu ?? 0)
      entry.fisik += getEstimasiFisik(item)
      map.set(nama, entry)
    }
    return Array.from(map.values())
      .map((entry) => ({ ...entry, avgFisik: entry.paket ? entry.fisik / entry.paket : 0 }))
      .sort((a, b) => b.paket - a.paket || b.pagu - a.pagu)
  }, [filteredPekerjaan])

  const perhatianList = useMemo(
    () =>
      filteredPekerjaan
        .map((item) => {
          const progress = getEstimasiFisik(item)
          const deviasi = getEstimasiFisikDeviasi(item)
          const fotoStatus = resolveFotoStatus(item)

          return {
            item,
            progress,
            deviasi,
            fotoStatus,
            issues: [
              progress <= 0 ? 'Belum mengisi progress' : null,
              Math.abs(deviasi) > 0.01 ? 'Ada deviasi' : null,
              fotoStatus === 'belum_ada_foto' ? 'Belum ada foto' : null,
              fotoStatus === 'belum_selesai' ? 'Belum Selesai' : null,
            ].filter(Boolean) as string[],
          }
        })
        .filter((entry) => entry.issues.length > 0),
    [filteredPekerjaan],
  )

  return (
    <div className="stack">
      <SectionHeader
        title="Ringkasan pekerjaan diawasi"
        description="Ikhtisar paket aktif (bukan dibatalkan) yang diawasi akun ini: progress estimasi fisik & keuangan, deviasi, foto, dan catatan kelengkapan."
        action={
          <div className="toolbar">
            <form
              className="toolbar-form"
              onSubmit={(event) => {
                event.preventDefault()
                const next = new URLSearchParams(searchParams)
                if (tahun) next.set('tahun', tahun)
                if (search) next.set('search', search)
                setSearchParams(next)
              }}
            >
              <input
                className="neo-input toolbar-input"
                placeholder="Cari paket"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <select
                className="neo-input toolbar-select"
                value={tahun}
                onChange={(event) => {
                  const next = new URLSearchParams(searchParams)
                  if (event.target.value) next.set('tahun', event.target.value)
                  else next.delete('tahun')
                  setSearchParams(next)
                }}
              >
                <option value="">Semua tahun</option>
                {availableYears.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </form>
          </div>
        }
      />

      <div className="kpi-grid">
        {pekerjaanQuery.isPending ? (
          <div className="grid-span-full">
            <Surface className="metric-card">
              <Spinner />
              <div className="metric-label">Memuat ringkasan</div>
              <div className="metric-hint">Mengambil data dari server.</div>
            </Surface>
          </div>
        ) : pekerjaanQuery.isError ? (
          <div className="grid-span-full">
            <EmptyState
              title={pekerjaanError?.status === 401 ? 'Sesi tidak valid' : 'Gagal memuat ringkasan'}
              description={
                pekerjaanError?.status === 401
                  ? 'Sesi login sudah tidak terbaca oleh server.'
                  : pekerjaanError?.message || 'Terjadi kesalahan saat mengambil data ringkasan pekerjaan.'
              }
              action={
                <div className="pagination-actions pagination-actions--start">
                  <Button type="button" variant="neutral" size="sm" onClick={() => pekerjaanQuery.refetch()}>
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
          </div>
        ) : (
          <>
            <MetricCard label="Jumlah paket pekerjaan" value={formatNumber(totalPekerjaan)} hint={`Total pagu ${formatCurrency(totalPagu)}`} tone="pink" />
            <MetricCard
              label="Belum isi progress"
              value={formatNumber(belumProgressCount)}
              hint="Belum ada realisasi fisik estimasi"
              tone="yellow"
            />
            <MetricCard
              label="Paket deviasi"
              value={formatNumber(deviasiCount)}
              hint="Ada selisih progress dan rencana"
              tone="purple"
            />
            <MetricCard
              label="Foto belum lengkap"
              value={formatNumber(fotoBelumLengkapCount)}
              hint={`${formatNumber(belumAdaFotoCount)} belum ada, ${formatNumber(belumSelesaiFotoCount)} belum selesai`}
              tone="pink"
            />
          </>
        )}
      </div>

      {!pekerjaanQuery.isPending && !pekerjaanQuery.isError && totalPekerjaan > 0 ? (
        <div className="content-grid">
          <Surface className="panel kurva-panel">
            <SectionHeader
              title="Kurva S — Rencana vs Realisasi"
              description="Agregat rata-rata paket yang diawasi saat ini (bukan data mingguan): garis putus-putus ungu = rencana, garis pink = realisasi fisik."
            />
            <KurvaSAgregat rencana={avgRencana} realisasi={avgFisik} />
            <div className="kurva-legend">
              <span><i className="kurva-legend__swatch kurva-legend__swatch--rencana" /> Rencana {formatPercent(avgRencana)}</span>
              <span><i className="kurva-legend__swatch kurva-legend__swatch--realisasi" /> Realisasi {formatPercent(avgFisik)}</span>
              <Badge tone={avgDeviasi < -0.01 ? 'danger' : 'success'}>Deviasi {formatPercent(avgDeviasi)}</Badge>
            </div>
          </Surface>

          <Surface className="panel">
            <SectionHeader title="Ringkasan per kecamatan" description="Agregat paket aktif yang diawasi akun ini." />
            <div className="summary-list">
              {kecamatanSummary.slice(0, 8).map((entry) => (
                <div key={entry.nama} className="summary-row summary-row--wrap">
                  <div className="summary-row-copy">
                    <strong>{entry.nama}</strong>
                    <span>{formatNumber(entry.paket)} paket · {formatCurrency(entry.pagu)}</span>
                  </div>
                  <div className="progress-inline">
                    <div className="progress-track" title={`Rata-rata fisik: ${formatPercent(entry.avgFisik)}`}>
                      <div className="progress-fill" style={{ width: `${Math.min(100, Math.max(0, entry.avgFisik))}%` }} />
                    </div>
                    <Badge tone="info">{formatPercent(entry.avgFisik)}</Badge>
                  </div>
                </div>
              ))}
            </div>
          </Surface>
        </div>
      ) : null}

      {perhatianList.length ? (
        <Surface className="panel">
          <SectionHeader title="Paket perlu perhatian" description="Paket berikut belum lengkap atau memiliki deviasi." />
          <div className="summary-list">
            {perhatianList.slice(0, 8).map((entry) => (
              <div key={entry.item.id} className="summary-row summary-row--wrap">
                <div className="summary-row-copy">
                  <strong>{entry.item.nama_paket}</strong>
                  <span>{formatPekerjaanLokasi(entry.item)}</span>
                </div>
                  <div className="dashboard-issues">
                    {getEstimasiFisik(entry.item) <= 0 ? <Badge tone="warning">Fisik</Badge> : null}
                    {getEstimasiKeuangan(entry.item) <= 0 ? <Badge tone="warning">Keuangan</Badge> : null}
                    {Math.abs(entry.deviasi) > 0.01 ? (
                      <Badge tone={entry.deviasi < 0 ? 'danger' : 'success'}>Deviasi {formatPercent(entry.deviasi)}</Badge>
                    ) : null}
                  {entry.fotoStatus === 'belum_ada_foto' ? <Badge tone="warning">Belum ada foto</Badge> : null}
                  {entry.fotoStatus === 'belum_selesai' ? <Badge tone="danger">Belum Selesai</Badge> : null}
                  </div>
                </div>
            ))}
          </div>
        </Surface>
      ) : null}

      <Surface className="panel">
        <SectionHeader
          title="Pekerjaan yang diawas"
          description="Hanya paket aktif. Fisik–Deviasi dari progress estimasi; Foto dari kelengkapan dokumentasi; Catatan = isu kelengkapan (bukan field catatan paket)."
        />
        {pekerjaanQuery.isPending ? (
          <div className="empty-state">
            <Spinner />
            <div className="empty-state-title">Memuat ringkasan pekerjaan...</div>
            <div className="empty-state-description">Mengambil daftar paket dari server.</div>
          </div>
        ) : pekerjaanQuery.isError ? (
          <EmptyState
            title={pekerjaanError?.status === 401 ? 'Sesi tidak valid' : 'Gagal memuat pekerjaan'}
            description={pekerjaanError?.message || 'Terjadi kesalahan saat mengambil daftar paket pekerjaan.'}
          />
        ) : filteredPekerjaan.length ? (
          <div className="table-wrap">
            <table className="neo-table dashboard-summary-table">
              <thead>
                <tr>
                  <th>Paket</th>
                  <th>Fisik</th>
                  <th>Keuangan</th>
                  <th>Deviasi</th>
                  <th>Foto</th>
                  <th>Catatan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredPekerjaan.map((item) => {
                  const progressFisik = getEstimasiFisik(item)
                  const progressKeuangan = getEstimasiKeuangan(item)
                  const deviasi = getEstimasiFisikDeviasi(item)
                  const fotoStatus = resolveFotoStatus(item)
                  const fotoCount = resolveFotoCount(item)
                  const fotoRequiredCount = Number(item.foto_required_count ?? 0)
                  const issues = [
                    progressFisik <= 0 ? 'Fisik' : null,
                    progressKeuangan <= 0 ? 'Keuangan' : null,
                    Math.abs(deviasi) > 0.01 ? 'Deviasi' : null,
                    fotoStatus === 'belum_ada_foto' ? 'Belum ada foto' : null,
                    fotoStatus === 'belum_selesai' ? 'Belum Selesai' : null,
                  ].filter(Boolean) as string[]

                  return (
                    <tr key={item.id}>
                      <td data-label="Paket">
                        <div className="table-title">
                          <Link to={`/pekerjaan/${item.id}`}>{item.nama_paket}</Link>
                          <div className="table-subtitle">
                            {formatPekerjaanLokasi(item)} - {item.kode_rekening || '-'}
                          </div>
                        </div>
                      </td>
                      <td data-label="Fisik">
                        {progressFisik > 0 ? (
                          <div className="progress-inline">
                            <div className="progress-track" title={`Fisik: ${formatPercent(progressFisik)}`}>
                              <div className="progress-fill" style={{ width: `${Math.min(100, Math.max(0, progressFisik))}%` }} />
                            </div>
                            <Badge tone="success">{formatPercent(progressFisik)}</Badge>
                          </div>
                        ) : (
                          <Badge tone="warning">Belum diisi</Badge>
                        )}
                      </td>
                      <td data-label="Keuangan">
                        {progressKeuangan > 0 ? (
                          <Badge tone="success">{formatPercent(progressKeuangan)}</Badge>
                        ) : (
                          <Badge tone="warning">Belum diisi</Badge>
                        )}
                      </td>
                      <td data-label="Deviasi">
                        {Math.abs(deviasi) > 0.01 ? (
                          <Badge tone={deviasi < 0 ? 'danger' : 'success'}>{formatPercent(deviasi)}</Badge>
                        ) : (
                          <Badge tone="neutral">0%</Badge>
                        )}
                      </td>
                      <td data-label="Foto">
                        {fotoStatus === 'selesai' ? (
                          <Badge tone="success">
                            {formatNumber(fotoCount)} foto
                          </Badge>
                        ) : fotoStatus === 'belum_selesai' ? (
                          <Badge tone="danger">
                            Belum Selesai
                          </Badge>
                        ) : (
                          <Badge tone="warning">Belum ada foto</Badge>
                        )}
                        {fotoRequiredCount > 0 && fotoStatus !== 'selesai' ? (
                          <div className="table-subtitle">
                            {formatNumber(fotoCount)} / {formatNumber(fotoRequiredCount)} foto
                          </div>
                        ) : null}
                      </td>
                      <td data-label="Catatan">
                        <div className="dashboard-issues">
                          {issues.map((issue) => (
                            <Badge key={issue} tone="warning">
                              {issue}
                            </Badge>
                          ))}
                          {!issues.length ? <Badge tone="success">Aman</Badge> : null}
                        </div>
                      </td>
                      <td data-label="Aksi">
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
          <EmptyState title="Tidak ada pekerjaan" description="Coba ubah filter tahun atau pencarian paket." />
        )}
      </Surface>


    </div>
  )
}

/**
 * Kurva S agregat: hanya titik akhir (rata-rata rencana/realisasi saat ini)
 * yang berasal dari data; bentuk S di antaranya adalah interpolasi visual.
 */
function KurvaSAgregat({ rencana, realisasi }: { rencana: number; realisasi: number }) {
  const W = 560
  const H = 220
  const PAD = 28
  const x = (t: number) => PAD + t * (W - PAD * 2)
  const y = (v: number) => H - PAD - (Math.max(0, Math.min(100, v)) / 100) * (H - PAD * 2)
  const path = (end: number) =>
    `M ${x(0)} ${y(0)} C ${x(0.35)} ${y(0)}, ${x(0.55)} ${y(end)}, ${x(1)} ${y(end)}`
  return (
    <svg className="kurva-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Kurva rencana ${formatPercent(rencana)} versus realisasi ${formatPercent(realisasi)}`}>
      {[0, 25, 50, 75, 100].map((v) => (
        <g key={v}>
          <line x1={PAD} x2={W - PAD} y1={y(v)} y2={y(v)} className="kurva-grid" />
          <text x={4} y={y(v) + 4} className="kurva-axis">{v}%</text>
        </g>
      ))}
      <path d={path(rencana)} className="kurva-line kurva-line--rencana" fill="none" />
      <path d={path(realisasi)} className="kurva-line kurva-line--realisasi" fill="none" />
      <circle cx={x(1)} cy={y(rencana)} r={5} className="kurva-dot kurva-dot--rencana" />
      <circle cx={x(1)} cy={y(realisasi)} r={5} className="kurva-dot kurva-dot--realisasi" />
    </svg>
  )
}
