import type jsPDF from 'jspdf'

/**
 * Redaksi disclaimer tunggal untuk semua laporan PDF/Excel yang
 * dihasilkan arumanis. Pakai konstanta ini di setiap generator agar
 * redaksinya tidak drift antarfitur.
 */
export const DISCLAIMER_LAPORAN =
    'Dokumen ini dihasilkan oleh arumanis hanya untuk kepentingan kedinasan dan tidak diperkenankan digunakan untuk tujuan lain. arumanis bukan kanal resmi Pemerintah Kabupaten Cianjur; data yang ditampilkan mengacu pada instansi terkait dan hanya dapat digunakan sesuai kewenangan, izin, serta tujuan instansi tersebut.'

/** Tinggi area footer disclaimer PDF (mm), termasuk garis dan label halaman. */
export const DISCLAIMER_PDF_FOOTER_MM = 19

/**
 * Gambar footer disclaimer di halaman aktif: garis, redaksi terbungkus
 * 2-3 baris di kiri, label halaman dan tanggal cetak (bila ada) di kanan.
 * Pemanggil wajib menyediakan margin bawah minimal
 * DISCLAIMER_PDF_FOOTER_MM agar footer tidak menimpa isi.
 */
export function drawDisclaimerPdfFooter(
    doc: jsPDF,
    options: {
        marginLeft: number
        marginRight: number
        pageLabel?: string | undefined
        printedAt?: string | undefined
        lineColor?: [number, number, number]
        textColor?: [number, number, number]
    },
) {
    const pageW = doc.internal.pageSize.getWidth()
    const pageH = doc.internal.pageSize.getHeight()
    const left = options.marginLeft
    const right = pageW - options.marginRight
    const line = options.lineColor ?? [37, 99, 235]
    const text = options.textColor ?? [71, 85, 105]
    const yLine = pageH - DISCLAIMER_PDF_FOOTER_MM + 2

    doc.setDrawColor(...line)
    doc.setLineWidth(0.35)
    doc.line(left, yLine, right, yLine)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...text)

    const labelWidth = options.pageLabel || options.printedAt ? 42 : 0
    const wrapped = doc.splitTextToSize(
        DISCLAIMER_LAPORAN,
        right - left - labelWidth,
    ) as string[]
    wrapped.slice(0, 3).forEach((baris, i) => {
        doc.text(baris, left, yLine + 4 + i * 3.4)
    })

    if (options.pageLabel) {
        doc.text(options.pageLabel, right, yLine + 4, { align: 'right' })
    }
    if (options.printedAt) {
        doc.text(options.printedAt, right, yLine + 7.4, { align: 'right' })
    }

    doc.setTextColor(0)
}

/**
 * Baris catatan disclaimer untuk sheet Excel.
 *
 * Selain catatan terbaca ini, setiap berkas Excel juga membawa
 * redaksi yang sama sebagai footer cetak (oddFooter) di semua sheet
 * lewat injeksi XML di excel-disclaimer-footer.ts. Redaksi 315
 * karakter melebihi batas footer cetak Microsoft Excel (255
 * karakter termasuk kode format), sehingga Excel mungkin memotong
 * tampilan footer saat mencetak; LibreOffice menampilkan redaksi
 * utuh. Catatan di sheet ini adalah jaminan terbaca.
 */
export function barisCatatanDisclaimerExcel(): string[][] {
    return [[DISCLAIMER_LAPORAN]]
}
