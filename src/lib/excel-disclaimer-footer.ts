import * as XLSX from 'xlsx'
import JSZip from 'jszip'
import { DISCLAIMER_LAPORAN } from '@/lib/disclaimer-laporan'

function escapeXml(teks: string): string {
    return teks
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
}

/**
 * Elemen headerFooter standar OOXML berisi disclaimer utuh sebagai
 * footer cetak (oddFooter, rata tengah, 8pt) di setiap sheet.
 *
 * SheetJS Community Edition tidak menulis headerFooter, jadi elemen
 * ini diinjeksi langsung ke XML sheet di dalam berkas xlsx via JSZip.
 * Redaksi 315 karakter melebihi batas footer cetak Microsoft Excel
 * (255 karakter termasuk kode format), sehingga Excel mungkin
 * memotong tampilan footer saat mencetak; LibreOffice menampilkan
 * redaksi utuh. Catatan disclaimer di sheet tetap dipertahankan
 * sebagai jaminan terbaca.
 */
export function elemenHeaderFooterDisclaimer(): string {
    return `<headerFooter><oddFooter>&amp;C&amp;8${escapeXml(DISCLAIMER_LAPORAN)}</oddFooter></headerFooter>`
}

const PAGE_MARGINS =
    '<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>'

/** Injeksi oddFooter disclaimer ke XML satu sheet. */
export function injeksiFooterDisclaimerKeSheetXml(xml: string): string {
    if (xml.includes('<headerFooter')) return xml
    const sisipan = xml.includes('<pageMargins')
        ? elemenHeaderFooterDisclaimer()
        : PAGE_MARGINS + elemenHeaderFooterDisclaimer()
    return xml.replace('</worksheet>', `${sisipan}</worksheet>`)
}

/**
 * Tulis workbook menjadi Blob xlsx dengan oddFooter disclaimer di
 * semua sheet. Struktur data sheet tidak diubah.
 */
export async function workbookExcelDenganFooterDisclaimer(
    workbook: XLSX.WorkBook,
): Promise<Blob> {
    const buffer = XLSX.write(workbook, {
        bookType: 'xlsx',
        type: 'array',
    }) as ArrayBuffer
    const zip = await JSZip.loadAsync(buffer)
    const sheetPaths = Object.keys(zip.files).filter((path) =>
        /^xl\/worksheets\/sheet\d+\.xml$/.test(path),
    )
    for (const path of sheetPaths) {
        const berkas = zip.file(path)
        if (!berkas) continue
        const xml = await berkas.async('string')
        zip.file(path, injeksiFooterDisclaimerKeSheetXml(xml))
    }
    return zip.generateAsync({
        type: 'blob',
        mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
}

/** Unduh workbook Excel dengan oddFooter disclaimer di semua sheet. */
export async function unduhWorkbookExcel(
    workbook: XLSX.WorkBook,
    filename: string,
): Promise<void> {
    const blob = await workbookExcelDenganFooterDisclaimer(workbook)
    if (typeof document === 'undefined') return
    const url = URL.createObjectURL(blob)
    const tautan = document.createElement('a')
    tautan.href = url
    tautan.download = filename
    tautan.click()
    URL.revokeObjectURL(url)
}
