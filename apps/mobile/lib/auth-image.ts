import { buildAuthImageSource, storageAuthHeaders } from './auth-image-core'
import { getSessionTokenSync } from './session'

export { isStorageUrl } from './auth-image-core'

/** Source Image dengan Bearer sesi untuk URL `/storage/...` apiamis. */
export function authImageSource(uri: string) {
  return buildAuthImageSource(uri, getSessionTokenSync())
}

/** Header Bearer sesi untuk unduhan berkas `/storage/...` apiamis. */
export function authStorageHeaders(uri: string) {
  return storageAuthHeaders(uri, getSessionTokenSync())
}
