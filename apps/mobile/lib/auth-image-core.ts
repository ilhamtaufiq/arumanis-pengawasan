/**
 * Header kredensial untuk berkas `/storage/...` apiamis.
 *
 * Setelah guard storage aktif, foto pekerjaan hanya bisa dibuka dengan
 * sesi login (atau signed URL). Komponen Image React Native tidak
 * mengirim cookie, jadi token sesi diteruskan sebagai Bearer khusus
 * untuk URL storage jarak jauh. URI lokal (file://, content://, data:)
 * dan URL non-storage tidak diberi header agar token tidak bocor ke
 * host lain.
 */
export function isStorageUrl(uri: string): boolean {
  const trimmed = uri.trim()
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return false
  }
  try {
    return new URL(trimmed).pathname.startsWith('/storage/')
  } catch {
    return false
  }
}

export function storageAuthHeaders(
  uri: string,
  token: string | null | undefined,
): Record<string, string> | undefined {
  const trimmedToken = token?.trim()
  if (!trimmedToken || !isStorageUrl(uri)) return undefined
  return { Authorization: `Bearer ${trimmedToken}` }
}

export function buildAuthImageSource(
  uri: string,
  token: string | null | undefined,
): { uri: string; headers?: Record<string, string> } {
  const headers = storageAuthHeaders(uri, token)
  return headers ? { uri, headers } : { uri }
}
