import { adminApi, photoUrl, type Slide } from '@hb/shared'
import { useState, type ChangeEvent, type FormEvent } from 'react'
import { ConfirmDialog, Empty, Modal, PageHeader, Spinner, useAction } from '../components/ui'
import { imageToDataUrl } from '../lib/image'
import { useAsync } from '../lib/useAsync'
import { useToast } from '../state/toast'

/** Uploaded slide images are scaled to this width: wide enough for the home page banner. */
const SLIDE_MAX_SIDE = 1600

const blankSlide = (): Slide => ({ id: '', image: '', title: { en: '', bn: '' }, subtitle: { en: '', bn: '' }, link: '', active: true })

export default function Slides() {
  const { data, reload } = useAsync(() => Promise.all([adminApi.slides(), adminApi.taxonomy()]), [])
  const run = useAction()
  const [editing, setEditing] = useState<Slide | null>(null)
  const [deleting, setDeleting] = useState<Slide | null>(null)

  if (!data) return <Spinner />
  const [slides, { categories }] = data
  const shown = slides.filter((s) => s.active).length

  return (
    <div>
      <PageHeader
        title="Home slider"
        sub="The slides at the top of the storefront home page, in this order. Hidden slides are kept here but not shown. With no slide shown, the home page shows its standard banner."
        actions={<button type="button" className="btn-primary" onClick={() => setEditing(blankSlide())}>New slide</button>}
      />

      <p className="mb-2 text-sm text-slate-600">{shown} of {slides.length} slide(s) shown.</p>
      {slides.length === 0 ? (
        <Empty>No slides yet. Add one with New slide.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="th">Order</th><th className="th">Image</th><th className="th">Title</th><th className="th">Button goes to</th><th className="th">Shown</th><th className="th" /></tr></thead>
            <tbody>
              {slides.map((s, i) => (
                <tr key={s.id} className={`hover:bg-slate-50 ${s.active ? '' : 'opacity-60'}`}>
                  <td className="td whitespace-nowrap">
                    <button type="button" className="btn-outline px-2 py-0.5 text-xs" disabled={i === 0} aria-label={`Move ${s.title.en} up`} onClick={() => run(() => adminApi.moveSlide(s.id, -1), undefined, reload)}>↑</button>{' '}
                    <button type="button" className="btn-outline px-2 py-0.5 text-xs" disabled={i === slides.length - 1} aria-label={`Move ${s.title.en} down`} onClick={() => run(() => adminApi.moveSlide(s.id, 1), undefined, reload)}>↓</button>
                  </td>
                  <td className="td"><img src={photoUrl(s.image)} alt="" className="aspect-video w-32 rounded object-cover ring-1 ring-slate-200" /></td>
                  <td className="td">
                    {s.title.en}
                    <span className="block text-xs text-slate-500" lang="bn">{s.title.bn}</span>
                    {s.subtitle.en && <span className="block text-xs text-slate-500">{s.subtitle.en}</span>}
                  </td>
                  <td className="td font-mono text-xs">{s.link || <span className="font-sans text-slate-400">No button</span>}</td>
                  <td className="td">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={s.active} onChange={() => run(() => adminApi.saveSlide({ ...s, active: !s.active }), s.active ? 'Slide hidden' : 'Slide shown', reload)} />
                      <span className="text-xs">{s.active ? 'Shown' : 'Hidden'}</span>
                    </label>
                  </td>
                  <td className="td whitespace-nowrap text-right">
                    <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setEditing(structuredClone(s))}>Edit</button>{' '}
                    <button type="button" className="px-2 py-1 text-xs text-red-600" onClick={() => setDeleting(s)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <SlideForm
          initial={editing}
          links={['/products', ...categories.map((c) => `/c/${c.slug}`)]}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload() }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this slide?"
          rows={[
            { label: 'Slide', value: deleting.title.en },
            { label: 'Shown now', value: deleting.active ? 'Yes: it disappears from the home page' : 'No', warn: deleting.active },
          ]}
          warning="This cannot be undone. To take it off the home page for now, untick Shown instead."
          confirmLabel="Delete slide"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => run(() => adminApi.deleteSlide(deleting.id), 'Slide deleted', () => { setDeleting(null); reload() })}
        />
      )}
    </div>
  )
}

function SlideForm({ initial, links, onClose, onSaved }: { initial: Slide; links: string[]; onClose: () => void; onSaved: () => void }) {
  const run = useAction()
  const toast = useToast()
  const [s, setS] = useState(initial)
  const [busy, setBusy] = useState(false)
  const isNew = !initial.id

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      setS({ ...s, image: await imageToDataUrl(file, { maxSide: SLIDE_MAX_SIDE }) })
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!s.image) return toast('Upload an image for the slide.', 'error')
    await run(() => adminApi.saveSlide(s), isNew ? 'Slide added' : 'Slide saved', onSaved)
  }

  const text = (key: 'title' | 'subtitle', lang: 'en' | 'bn', value: string) => setS({ ...s, [key]: { ...s[key], [lang]: value } })

  return (
    <Modal title={isNew ? 'New slide' : `Edit ${initial.title.en}`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <div>
          <span className="label">Image</span>
          {s.image ? (
            <img src={photoUrl(s.image)} alt="" className="mb-2 aspect-[16/7] w-full rounded-lg object-cover ring-1 ring-slate-200" />
          ) : (
            <div className="mb-2 grid aspect-[16/7] w-full place-items-center rounded-lg border border-dashed border-slate-300 text-slate-400">No image yet</div>
          )}
          <label className={`btn-outline cursor-pointer px-3 py-1.5 text-xs ${busy ? 'opacity-50' : ''}`}>
            {busy ? 'Uploading…' : s.image ? 'Replace image' : 'Upload image'}
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={upload} />
          </label>
          <p className="mt-1 text-xs text-slate-500">A wide photo works best (16:9 or wider). The sides may be cropped on phones. Images are resized to {SLIDE_MAX_SIDE} px.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Title (English)</span><input className="input" value={s.title.en} onChange={(e) => text('title', 'en', e.target.value)} required /></label>
          <label className="block"><span className="label">শিরোনাম (বাংলা)</span><input className="input" lang="bn" value={s.title.bn} onChange={(e) => text('title', 'bn', e.target.value)} placeholder="Empty: uses English" /></label>
          <label className="block"><span className="label">Subtitle (English, optional)</span><input className="input" value={s.subtitle.en} onChange={(e) => text('subtitle', 'en', e.target.value)} /></label>
          <label className="block"><span className="label">উপশিরোনাম (বাংলা)</span><input className="input" lang="bn" value={s.subtitle.bn} onChange={(e) => text('subtitle', 'bn', e.target.value)} placeholder="Empty: uses English" /></label>
        </div>
        <label className="block">
          <span className="label">Button goes to (optional)</span>
          <input className="input font-mono" list="slide-links" value={s.link} onChange={(e) => setS({ ...s, link: e.target.value })} placeholder="/c/groceries" />
          <datalist id="slide-links">{links.map((l) => <option key={l} value={l} />)}</datalist>
          <span className="mt-1 block text-xs text-slate-500">A page in this shop (starts with /), or a full https:// address. Empty: the slide has no button.</span>
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={s.active} onChange={(e) => setS({ ...s, active: e.target.checked })} /> Show on the home page</label>
        <div className="flex gap-2"><button className="btn-primary" disabled={busy}>Save</button><button type="button" className="btn-outline" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  )
}
