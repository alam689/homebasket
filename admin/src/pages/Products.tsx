import { adminApi, photosOf, photoUrl, type Product, type Variant } from '@hb/shared'
import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { Alert, ConfirmDialog, Modal, PageHeader, Spinner, useAction, Thumb } from '../components/ui'
import { money, toPaisa } from '../lib/format'
import { imageToDataUrl } from '../lib/image'
import { useToast } from '../state/toast'

/** Most photos one product can hold. Each is stored in browser storage. */
const MAX_PHOTOS = 6
import { useAsync } from '../lib/useAsync'

const blank = (categoryId: string, brandId: string): Product => ({
  id: '',
  slug: '',
  name: { en: '', bn: '' },
  description: { en: '', bn: '' },
  categoryId,
  brandId,
  image: '🛒',
  bg: '#f1f5f9',
  tags: [],
  active: true,
  variants: [{ id: '', sku: '', label: { en: '', bn: '' }, pricePaisa: 0 }],
})

export default function Products() {
  const { data, reload } = useAsync(() => adminApi.catalog(), [])
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Product | null>(null)

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data?.products ?? []).filter((p) => !s || p.name.en.toLowerCase().includes(s) || p.name.bn.includes(s) || p.variants.some((v) => v.sku.toLowerCase().includes(s)))
  }, [data, q])

  if (!data) return <Spinner />
  const pendingFor = (vid: string) => data.pendingPrices.find((a) => a.payload.kind === 'PRICE_CHANGE' && a.payload.variantId === vid)

  return (
    <div>
      <PageHeader
        title="Products"
        sub="Names and descriptions in English and Bangla. Price changes go to Approvals before they reach the storefront."
        actions={<button type="button" className="btn-primary" onClick={() => setEditing(blank(data.categories[0]?.id ?? '', data.brands[0]?.id ?? ''))}>New product</button>}
      />
      <input className="input mb-3 max-w-xs" placeholder="Name or SKU" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className="th">Product</th><th className="th">Category</th><th className="th">Variants and prices</th><th className="th">Status</th><th className="th" /></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50">
                <td className="td">
                  <Thumb image={p.image} photo={p.photos[0]} bg={p.bg} size="md" />
                  <span className="inline-block align-middle">{p.name.en}<span className="block text-xs text-slate-500">{p.name.bn}</span></span>
                </td>
                <td className="td text-xs">{data.categories.find((c) => c.id === p.categoryId)?.name.en}<span className="block text-slate-500">{data.brands.find((b) => b.id === p.brandId)?.name.en}</span></td>
                <td className="td">
                  {p.variants.map((v) => {
                    const pend = pendingFor(v.id)
                    return (
                      <span key={v.id} className="block text-xs">
                        <span className="font-mono">{v.sku}</span> · {v.label.en} · <b>{money(v.pricePaisa)}</b>
                        {v.mrpPaisa && <span className="text-slate-400 line-through"> {money(v.mrpPaisa)}</span>}
                        <span className="text-slate-500"> · {p.available[v.id]} avail.</span>
                        {pend && pend.payload.kind === 'PRICE_CHANGE' && <span className="ml-1 rounded bg-amber-100 px-1 font-semibold text-amber-800">→ {money(pend.payload.pricePaisa)} pending</span>}
                      </span>
                    )
                  })}
                </td>
                <td className="td">{p.active ? <span className="text-xs font-semibold text-brand-700">Active</span> : <span className="text-xs text-slate-500">Hidden</span>}</td>
                <td className="td text-right"><button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setEditing(structuredClone(p))}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <ProductForm
          initial={editing}
          categories={data.categories}
          brands={data.brands}
          stockCost={Object.fromEntries(Object.entries(data.stock).map(([id, s]) => [id, s.avgCostPaisa]))}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
    </div>
  )
}

function ProductForm({ initial, categories, brands, stockCost, onClose, onSaved }: {
  initial: Product
  /** Average cost per variant id, to flag prices below cost. */
  stockCost: Record<string, number>
  categories: { id: string; name: { en: string } }[]
  brands: { id: string; name: { en: string } }[]
  onClose: () => void
  onSaved: () => void
}) {
  const run = useAction()
  const [p, setP] = useState<Product>(initial)
  const [prices, setPrices] = useState<Record<number, { price: string; mrp: string }>>(() =>
    Object.fromEntries(initial.variants.map((v, i) => [i, { price: v.pricePaisa ? String(v.pricePaisa / 100) : '', mrp: v.mrpPaisa ? String(v.mrpPaisa / 100) : '' }])),
  )
  const isNew = !initial.id
  const set = <K extends keyof Product>(k: K, v: Product[K]) => setP((x) => ({ ...x, [k]: v }))
  const setVar = (i: number, patch: Partial<Variant>) => setP((x) => ({ ...x, variants: x.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) }))

  const [review, setReview] = useState<Variant[] | null>(null)
  const variantsWithPrices = () =>
    p.variants.map((v, i) => ({
      ...v,
      pricePaisa: toPaisa(prices[i]?.price ?? ''),
      mrpPaisa: prices[i]?.mrp ? toPaisa(prices[i].mrp) : undefined,
    }))
  /** Existing variants whose price or MRP changed: these go to approval. */
  const priceChanges = (variants: Variant[]) =>
    variants.flatMap((v) => {
      const old = initial.variants.find((x) => x.id && x.id === v.id)
      return old && (old.pricePaisa !== v.pricePaisa || old.mrpPaisa !== v.mrpPaisa) ? [{ old, v }] : []
    })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const variants = variantsWithPrices()
    if (priceChanges(variants).length) setReview(variants)
    else void save(variants)
  }
  const save = async (variants: Variant[]) => {
    const slug = p.slug || p.name.en.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    await run(
      () => adminApi.saveProduct({ ...p, slug, variants }),
      undefined,
      (r) => {
        if (r.pendingPriceChanges) alert(`${r.pendingPriceChanges} price change(s) sent for approval. Other edits are live.`)
        onSaved()
      },
    )
  }

  return (
    <Modal title={isNew ? 'New product' : `Edit ${initial.name.en}`} onClose={onClose} wide>
      {review && (
        <ConfirmDialog
          title="Send price changes for approval?"
          intro="These prices stay as they are until a second person approves. Your other edits save now."
          rows={priceChanges(review).map(({ old, v }) => {
            const cost = stockCost[v.id] ?? 0
            const mrp = old.mrpPaisa !== v.mrpPaisa ? ` · MRP ${old.mrpPaisa ? money(old.mrpPaisa) : 'none'} → ${v.mrpPaisa ? money(v.mrpPaisa) : 'none'}` : ''
            return { label: `${v.sku} · ${v.label.en}`, value: `${money(old.pricePaisa)} → ${money(v.pricePaisa)}${mrp}${cost && v.pricePaisa < cost ? ` (below cost ${money(cost)})` : ''}`, warn: !!cost && v.pricePaisa < cost }
          })}
          confirmLabel="Save and send for approval"
          onCancel={() => setReview(null)}
          onConfirm={() => save(review)}
        />
      )}
      <form onSubmit={submit} className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className="label">Name (English)</span><input className="input" value={p.name.en} onChange={(e) => set('name', { ...p.name, en: e.target.value })} required /></label>
          <label><span className="label">নাম (বাংলা)</span><input className="input" lang="bn" value={p.name.bn} onChange={(e) => set('name', { ...p.name, bn: e.target.value })} required /></label>
          <label><span className="label">Description (English)</span><textarea className="input" value={p.description.en} onChange={(e) => set('description', { ...p.description, en: e.target.value })} /></label>
          <label><span className="label">বিবরণ (বাংলা)</span><textarea className="input" lang="bn" value={p.description.bn} onChange={(e) => set('description', { ...p.description, bn: e.target.value })} /></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <label><span className="label">Category</span><select className="input" value={p.categoryId} onChange={(e) => set('categoryId', e.target.value)}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name.en}</option>)}</select></label>
          <label><span className="label">Brand</span><select className="input" value={p.brandId} onChange={(e) => set('brandId', e.target.value)}>{brands.map((b) => <option key={b.id} value={b.id}>{b.name.en}</option>)}</select></label>
          <label><span className="label">Slug</span><input className="input font-mono" value={p.slug} onChange={(e) => set('slug', e.target.value)} placeholder="auto from name" /></label>
          <label><span className="label">Icon / tile colour</span><span className="flex gap-1"><input className="input w-14 text-center" value={p.image} onChange={(e) => set('image', e.target.value)} /><input className="input h-9 p-1" type="color" value={p.bg} onChange={(e) => set('bg', e.target.value)} /></span></label>
        </div>
        <PhotoEditor product={p} onChange={(uploadedPhotos) => set('uploadedPhotos', uploadedPhotos)} />
        <label className="block">
          <span className="label">Search terms (comma-separated transliterations and synonyms, e.g. chal, rice)</span>
          <input className="input" value={p.tags.join(', ')} onChange={(e) => set('tags', e.target.value.split(',').map((t) => t.trim()).filter(Boolean))} />
        </label>

        <div>
          <span className="label">Variants</span>
          <table className="w-full">
            <thead><tr><th className="th">SKU</th><th className="th">Label (EN)</th><th className="th">লেবেল (BN)</th><th className="th">Price ৳</th><th className="th">MRP ৳</th><th className="th" /></tr></thead>
            <tbody>
              {p.variants.map((v, i) => (
                <tr key={i}>
                  <td className="td"><input className="input font-mono" value={v.sku} onChange={(e) => setVar(i, { sku: e.target.value.toUpperCase() })} required /></td>
                  <td className="td"><input className="input" value={v.label.en} onChange={(e) => setVar(i, { label: { ...v.label, en: e.target.value } })} required /></td>
                  <td className="td"><input className="input" value={v.label.bn} onChange={(e) => setVar(i, { label: { ...v.label, bn: e.target.value } })} required /></td>
                  <td className="td"><input className="input w-24" inputMode="decimal" value={prices[i]?.price ?? ''} onChange={(e) => setPrices((x) => ({ ...x, [i]: { ...x[i], price: e.target.value } }))} required /></td>
                  <td className="td"><input className="input w-24" inputMode="decimal" value={prices[i]?.mrp ?? ''} onChange={(e) => setPrices((x) => ({ ...x, [i]: { ...x[i], mrp: e.target.value } }))} /></td>
                  <td className="td">{p.variants.length > 1 && <button type="button" className="text-xs text-red-600" onClick={() => { set('variants', p.variants.filter((_, j) => j !== i)); setPrices((x) => Object.fromEntries(Object.entries(x).filter(([k]) => Number(k) !== i).map(([, val], j) => [j, val]))) }}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="mt-2 text-xs font-semibold text-brand-700" onClick={() => { setP((x) => ({ ...x, variants: [...x.variants, { id: '', sku: '', label: { en: '', bn: '' }, pricePaisa: 0 }] })); setPrices((x) => ({ ...x, [p.variants.length]: { price: '', mrp: '' } })) }}>
            + Add variant
          </button>
        </div>

        <label className="flex items-center gap-2"><input type="checkbox" checked={p.active} onChange={(e) => set('active', e.target.checked)} /> Visible on the storefront</label>
        {!isNew && <Alert tone="info">Changed prices on existing variants are sent for approval; everything else saves immediately.</Alert>}
        <div className="flex gap-2"><button className="btn-primary">Save</button><button type="button" className="btn-outline" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  )
}

/** Upload, reorder and remove a product's photos. The first photo is the main one. */
function PhotoEditor({ product, onChange }: { product: Product; onChange: (photos: string[]) => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const uploads = product.uploadedPhotos ?? []
  const folder = photosOf(product.slug)
  const room = MAX_PHOTOS - uploads.length

  const add = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    if (!files.length) return
    if (files.length > room) toast(`Only ${MAX_PHOTOS} photos per product: the first ${room} were added.`, 'error')
    setBusy(true)
    try {
      const added: string[] = []
      for (const f of files.slice(0, room)) added.push(await imageToDataUrl(f))
      onChange([...uploads, ...added])
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const move = (from: number, to: number) => {
    const next = [...uploads]
    const [it] = next.splice(from, 1)
    next.splice(to, 0, it)
    onChange(next)
  }

  return (
    <div>
      <span className="label">Photos (first is the main photo)</span>
      <div className="flex flex-wrap items-start gap-2">
        {uploads.map((src, i) => (
          <figure key={i} className="w-24">
            <img src={src} alt={`Photo ${i + 1}`} className={`size-24 rounded border bg-white object-cover ${i === 0 ? 'border-brand-500 ring-2 ring-brand-500' : 'border-slate-200'}`} />
            <figcaption className="mt-1 flex justify-between text-xs">
              {i === 0 ? <span className="font-semibold text-brand-700">Main</span> : <button type="button" className="text-brand-700" onClick={() => move(i, 0)}>Make main</button>}
              <button type="button" className="text-red-600" onClick={() => onChange(uploads.filter((_, j) => j !== i))}>Remove</button>
            </figcaption>
          </figure>
        ))}
        {room > 0 && (
          <label className={`flex size-24 cursor-pointer flex-col items-center justify-center rounded border-2 border-dashed border-slate-300 text-center text-xs text-slate-500 hover:border-brand-500 ${busy ? 'opacity-50' : ''}`}>
            <span className="text-2xl leading-none">+</span>
            {busy ? 'Adding…' : 'Upload'}
            <input type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={add} />
          </label>
        )}
      </div>
      {!uploads.length && folder.length > 0 && (
        <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
          Now showing {folder.length} photo(s) from storefront/public/products/:
          {folder.map((f) => <img key={f} src={photoUrl(f)} alt="" className="size-6 rounded object-cover" />)}
          Uploading replaces them.
        </p>
      )}
      {!uploads.length && !folder.length && <p className="mt-1 text-xs text-slate-500">No photos: the storefront shows the icon and tile colour.</p>}
      <p className="mt-1 text-xs text-slate-500">Photos are resized to 1000 px and saved in this browser only.</p>
    </div>
  )
}
