import { PHOTOS } from './data/photos'

/** Photo paths for a product (main photo first), from storefront/public/products/. */
export const photosOf = (slug: string): string[] => PHOTOS[slug] ?? []

/** Photos to show for a product, main first: admin uploads if any, else its files. */
export const productPhotos = (p: { slug: string; uploadedPhotos?: string[] }): string[] =>
  p.uploadedPhotos?.length ? p.uploadedPhotos : photosOf(p.slug)

/** True when a category icon is an uploaded image rather than an emoji. */
export const isImageIcon = (icon: string): boolean => /^(data:image\/|https?:|\/)/.test(icon)

/**
 * Turns a stored photo path into a URL. Photos live under the storefront's site root; the admin
 * app is served from <root>/admin/, so its base is trimmed back to the root.
 */
export function photoUrl(path: string): string {
  if (/^(https?:|data:|\/)/.test(path)) return path
  return import.meta.env.BASE_URL.replace(/admin\/$/, '') + path
}
