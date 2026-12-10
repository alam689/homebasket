import { adminApi, type Brand, type Category } from '@hb/shared'
import { useState, type FormEvent } from 'react'
import { Modal, PageHeader, Spinner, useAction } from '../components/ui'
import { useAsync } from '../lib/useAsync'

const toSlug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export default function Taxonomy() {
  const { data, reload } = useAsync(() => adminApi.taxonomy(), [])
  const run = useAction()
  const [category, setCategory] = useState<Category | null>(null)
  const [brand, setBrand] = useState<Brand | null>(null)

  if (!data) return <Spinner />
  const { categories, brands, productsByCategory, productsByBrand } = data

  const removeCategory = (c: Category) => {
    if (!confirm(`Delete the category ${c.name.en}?`)) return
    run(() => adminApi.deleteCategory(c.id), 'Category deleted', reload)
  }
  const removeBrand = (b: Brand) => {
    if (!confirm(`Delete the brand ${b.name.en}?`)) return
    run(() => adminApi.deleteBrand(b.id), 'Brand deleted', reload)
  }

  return (
    <div>
      <PageHeader title="Categories & brands" sub="Categories appear in the storefront menu in this order. A category or brand can be deleted only when no product uses it." />

      <section className="mb-8">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">Categories <span className="text-sm font-normal text-slate-500">({categories.length})</span></h2>
          <button type="button" className="btn-primary" onClick={() => setCategory({ id: '', slug: '', name: { en: '', bn: '' }, icon: '' })}>New category</button>
        </div>
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="th">Order</th><th className="th">Icon</th><th className="th">Name</th><th className="th">Slug</th><th className="th">Products</th><th className="th" /></tr></thead>
            <tbody>
              {categories.map((c, i) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="td whitespace-nowrap">
                    <button type="button" className="btn-outline px-2 py-0.5 text-xs" disabled={i === 0} aria-label={`Move ${c.name.en} up`} onClick={() => run(() => adminApi.moveCategory(c.id, -1), undefined, reload)}>↑</button>{' '}
                    <button type="button" className="btn-outline px-2 py-0.5 text-xs" disabled={i === categories.length - 1} aria-label={`Move ${c.name.en} down`} onClick={() => run(() => adminApi.moveCategory(c.id, 1), undefined, reload)}>↓</button>
                  </td>
                  <td className="td text-xl">{c.icon}</td>
                  <td className="td">{c.name.en}<span className="block text-xs text-slate-500">{c.name.bn}</span></td>
                  <td className="td font-mono text-xs">{c.slug}</td>
                  <td className="td tabular-nums">{productsByCategory[c.id] ?? 0}</td>
                  <td className="td whitespace-nowrap text-right">
                    <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setCategory(structuredClone(c))}>Edit</button>{' '}
                    <button type="button" className="px-2 py-1 text-xs text-red-600 disabled:opacity-40" disabled={!!productsByCategory[c.id]} title={productsByCategory[c.id] ? 'Move its products to another category first' : undefined} onClick={() => removeCategory(c)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">Brands <span className="text-sm font-normal text-slate-500">({brands.length})</span></h2>
          <button type="button" className="btn-primary" onClick={() => setBrand({ id: '', name: { en: '', bn: '' } })}>New brand</button>
        </div>
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="th">Name</th><th className="th">নাম</th><th className="th">Products</th><th className="th" /></tr></thead>
            <tbody>
              {[...brands].sort((a, b) => a.name.en.localeCompare(b.name.en)).map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="td">{b.name.en}</td>
                  <td className="td" lang="bn">{b.name.bn}</td>
                  <td className="td tabular-nums">{productsByBrand[b.id] ?? 0}</td>
                  <td className="td whitespace-nowrap text-right">
                    <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setBrand(structuredClone(b))}>Edit</button>{' '}
                    <button type="button" className="px-2 py-1 text-xs text-red-600 disabled:opacity-40" disabled={!!productsByBrand[b.id]} title={productsByBrand[b.id] ? 'Move its products to another brand first' : undefined} onClick={() => removeBrand(b)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {category && <CategoryForm initial={category} onClose={() => setCategory(null)} onSaved={() => { setCategory(null); reload() }} />}
      {brand && <BrandForm initial={brand} onClose={() => setBrand(null)} onSaved={() => { setBrand(null); reload() }} />}
    </div>
  )
}

function CategoryForm({ initial, onClose, onSaved }: { initial: Category; onClose: () => void; onSaved: () => void }) {
  const run = useAction()
  const [c, setC] = useState(initial)
  const isNew = !initial.id

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    await run(() => adminApi.saveCategory({ ...c, slug: c.slug || toSlug(c.name.en) }), isNew ? 'Category added' : 'Category saved', onSaved)
  }

  return (
    <Modal title={isNew ? 'New category' : `Edit ${initial.name.en}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <label className="block"><span className="label">Name (English)</span><input className="input" value={c.name.en} onChange={(e) => setC({ ...c, name: { ...c.name, en: e.target.value } })} required /></label>
        <label className="block"><span className="label">নাম (বাংলা)</span><input className="input" lang="bn" value={c.name.bn} onChange={(e) => setC({ ...c, name: { ...c.name, bn: e.target.value } })} required /></label>
        <div className="grid grid-cols-[6rem_1fr] gap-3">
          <label><span className="label">Icon</span><input className="input text-center text-lg" value={c.icon} onChange={(e) => setC({ ...c, icon: e.target.value })} placeholder="🛒" required /></label>
          <label><span className="label">Slug (used in the page address)</span><input className="input font-mono" value={c.slug} onChange={(e) => setC({ ...c, slug: e.target.value })} placeholder={toSlug(c.name.en) || 'auto from name'} /></label>
        </div>
        {!isNew && c.slug !== initial.slug && <p className="text-xs text-amber-700">Changing the slug breaks saved links to /c/{initial.slug}.</p>}
        <div className="flex gap-2"><button className="btn-primary">Save</button><button type="button" className="btn-outline" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  )
}

function BrandForm({ initial, onClose, onSaved }: { initial: Brand; onClose: () => void; onSaved: () => void }) {
  const run = useAction()
  const [b, setB] = useState(initial)
  const isNew = !initial.id

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    await run(() => adminApi.saveBrand(b), isNew ? 'Brand added' : 'Brand saved', onSaved)
  }

  return (
    <Modal title={isNew ? 'New brand' : `Edit ${initial.name.en}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <label className="block"><span className="label">Name (English)</span><input className="input" value={b.name.en} onChange={(e) => setB({ ...b, name: { ...b.name, en: e.target.value } })} required /></label>
        <label className="block"><span className="label">নাম (বাংলা)</span><input className="input" lang="bn" value={b.name.bn} onChange={(e) => setB({ ...b, name: { ...b.name, bn: e.target.value } })} required /></label>
        <div className="flex gap-2"><button className="btn-primary">Save</button><button type="button" className="btn-outline" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  )
}
