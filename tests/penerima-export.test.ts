import { describe, expect, it, mock } from 'bun:test'

mock.module('xlsx', () => {
  const utils = {
    json_to_sheet: (rows: unknown[]) => ({ rows, '!cols': undefined as unknown }),
    aoa_to_sheet: (rows: unknown[]) => ({ rows, '!cols': undefined as unknown }),
    book_new: () => ({ sheets: [] as unknown[] }),
    book_append_sheet: (wb: { sheets: unknown[] }, sheet: unknown, name: string) => {
      wb.sheets.push({ sheet, name })
    },
  }
  return {
    utils,
    writeFile: mock(() => undefined),
    write: mock(() => new ArrayBuffer(0)),
  }
})

mock.module('jszip', () => ({
  default: {
    loadAsync: async () => ({
      files: {},
      file: () => null,
      generateAsync: async () => new Blob([]),
    }),
  },
}))

mock.module('jspdf', () => {
  class jsPDF {
    setFontSize() {}
    setFont() {}
    setTextColor() {}
    setDrawColor() {}
    setLineWidth() {}
    line() {}
    text() {}
    splitTextToSize(teks: string) {
      return [teks]
    }
    getNumberOfPages() {
      return 1
    }
    setPage() {}
    save = mock(() => undefined)
    internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } }
  }
  return { default: jsPDF }
})

mock.module('jspdf-autotable', () => ({
  default: mock(() => undefined),
}))

const { exportPenerimaExcel, exportPenerimaPdf } = await import('../src/lib/penerima-export')

const sample = [
  {
    id: 1,
    nama: 'Budi',
    nik: '3203010101010001',
    alamat: 'Cianjur',
    jumlah_jiwa: 4,
    is_komunal: false,
  },
  {
    id: 2,
    nama: 'Komunal A',
    nik: null,
    alamat: null,
    jumlah_jiwa: 0,
    is_komunal: true,
  },
]

describe('exportPenerima (pengawas)', () => {
  it('throws when data empty (excel)', async () => {
    await expect(exportPenerimaExcel([])).rejects.toThrow('Tidak ada data penerima')
  })

  it('throws when data empty (pdf)', () => {
    expect(() => exportPenerimaPdf([])).toThrow('Tidak ada data penerima')
  })

  it('exports excel without throwing', async () => {
    await expect(
      exportPenerimaExcel(sample, { pekerjaanName: 'Paket SR Desa Contoh' }),
    ).resolves.toBeUndefined()
  })

  it('exports pdf without throwing', () => {
    expect(() =>
      exportPenerimaPdf(sample, { pekerjaanName: 'Paket SR Desa Contoh' }),
    ).not.toThrow()
  })
})
