import { describe, expect, test } from 'bun:test'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
function walk(dir: string, exts: string[]): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`
    if (statSync(join(root, rel)).isDirectory()) return walk(rel, exts)
    return exts.some((e) => name.endsWith(e)) ? [rel] : []
  })
}
const srcFiles = [...walk('src', ['.ts', '.tsx']), ...walk('packages', ['.ts', '.tsx'])]
  .filter((f) => !f.includes('.test.'))

describe('aturan produk yang dulu hanya prose (kini executable)', () => {
  test('tidak ada payload API yang ter-log ke console', () => {
    for (const f of srcFiles) {
      for (const line of read(f).split('\n')) {
        if (/console\.(log|info|warn|error|debug)/.test(line)) {
          expect(line, f).not.toMatch(/payload/)
        }
      }
    }
  })

  test('bottom-nav ponsel tepat Dashboard, Pekerjaan, Profil', () => {
    const layout = read('src/components/Layout.tsx')
    const nav = layout.slice(layout.indexOf('bottom-nav"'), layout.indexOf('</nav>', layout.indexOf('bottom-nav"')))
    expect([...nav.matchAll(/<NavLink/g)]).toHaveLength(3)
    for (const label of ['Dashboard', 'Pekerjaan', 'Profil']) expect(nav).toContain(label)
    for (const label of ['Tiket', 'Notifikasi', 'Lainnya']) expect(nav).not.toContain(label)
  })

  test('Buat Laporan tidak ada di menu; rute lama hanya redirect', () => {
    expect(read('src/components/Layout.tsx')).not.toContain('buat-laporan')
    const app = read('src/App.tsx')
    expect(app).toContain('path="/buat-laporan" element={<Navigate to="/pekerjaan" replace />}')
  })

  test('tidak ada token/sesi disimpan di localStorage', () => {
    for (const f of srcFiles) {
      for (const line of read(f).split('\n')) {
        if (/localStorage\.setItem/.test(line)) {
          expect(line, f).not.toMatch(/token|auth|session|password/i)
        }
      }
    }
  })

  test('base URL APIAMIS web dari env, bukan literal produksi di src', () => {
    for (const f of walk('src', ['.ts', '.tsx'])) {
      for (const line of read(f).split('\n')) {
        const code = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '')
        expect(code, f).not.toContain('apiamis.cianjur.space')
      }
    }
    expect(read('src/lib/config.ts')).toContain('VITE_APIAMIS_BASE_URL')
  })

  test('display wilayah tidak mengakses alias DB langsung di UI', () => {
    for (const f of [...walk('src/pages', ['.tsx']), ...walk('src/components', ['.tsx'])]) {
      expect(read(f), f).not.toMatch(/\.(n_kec|n_desa)\b/)
    }
  })

  test('tidak ada kredensial plaintext di markdown root', () => {
    for (const name of readdirSync(root).filter((n) => n.endsWith('.md'))) {
      expect(read(name), name).not.toMatch(/password:\s*`[^`]+`/i)
    }
  })
})
