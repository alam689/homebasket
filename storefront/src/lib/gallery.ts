import { photoUrl, type Product } from '@hb/shared'

/** Product images are emoji art on a colour, or a real photo URL once the catalogue has them. */
export const isPhoto = (image: string) => /^(https?:|\/|data:)/.test(image)

export type ViewKind = 'front' | 'detail' | 'angle' | 'pattern'
export interface GalleryView {
  kind: ViewKind | 'photo'
  src: string
  bg: string
}

/**
 * The views shown in a product's gallery. A photo product gets its photo; an emoji product gets
 * four generated views (front, close-up, angled, pattern) so the gallery and zoom have something
 * to show until real photos are uploaded.
 */
export function galleryOf(product: Pick<Product, 'image' | 'bg'> & { photos?: string[] }): GalleryView[] {
  if (product.photos?.length) return product.photos.map((p) => ({ kind: 'photo', src: photoUrl(p), bg: product.bg }))
  if (isPhoto(product.image)) return [{ kind: 'photo', src: product.image, bg: product.bg }]
  return (['front', 'detail', 'angle', 'pattern'] as const).map((kind) => ({ kind, src: product.image, bg: product.bg }))
}
