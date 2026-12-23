import { describe, expect, test } from 'bun:test'
import {
  buildAuthImageSource,
  isStorageUrl,
  storageAuthHeaders,
} from '../apps/mobile/lib/auth-image-core'

describe('auth image storage', () => {
  test('mengenali URL storage jarak jauh saja', () => {
    expect(isStorageUrl('https://apiamis.cianjur.space/storage/1/foto.jpg')).toBe(true)
    expect(isStorageUrl('https://arumanis.cianjur.space/storage/1/conversions/thumb.jpg')).toBe(true)
    expect(isStorageUrl('file:///data/foto.jpg')).toBe(false)
    expect(isStorageUrl('https://contoh.id/gambar.jpg')).toBe(false)
    expect(isStorageUrl('https://contoh.id/api/storage/1/foto.jpg')).toBe(false)
  })

  test('menambah Bearer hanya untuk storage dengan token', () => {
    expect(
      buildAuthImageSource('https://apiamis.cianjur.space/storage/1/foto.jpg?exp=1&sig=x', 'token-uji'),
    ).toEqual({
      uri: 'https://apiamis.cianjur.space/storage/1/foto.jpg?exp=1&sig=x',
      headers: { Authorization: 'Bearer token-uji' },
    })
    expect(buildAuthImageSource('file:///data/foto.jpg', 'token-uji')).toEqual({
      uri: 'file:///data/foto.jpg',
    })
    expect(
      storageAuthHeaders('https://apiamis.cianjur.space/storage/1/foto.jpg', null),
    ).toBeUndefined()
    expect(
      storageAuthHeaders('https://contoh.id/storage/1/foto.jpg', '  '),
    ).toBeUndefined()
  })
})
