import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ImagePlus, X } from 'lucide-react';
import type { Business, Profile } from '../business';
import type { Location, RentalCategory, RentalItem } from '../types';
import './editors.css';

type Change<T> = (value: T) => void;

function Field({label, value, change, type = 'text', optional = false}: {
  label: string; value: string; change: Change<string>; type?: string; optional?: boolean;
}) {
  const props = { value, required: !optional, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value) };
  return <label className="field">{label}
    {type === 'textarea' ? <textarea rows={3} {...props}/> : <input type={type} {...props}/>}
  </label>;
}

function Amount({ label, value, change }: { label: string; value: number; change: Change<number> }) {
  return <label className="field">{label}
    <input type="number" min={0} step={1} required value={Number.isNaN(value) ? '' : value}
      onChange={e => change(e.target.valueAsNumber)} />
  </label>;
}

function Check({ label, value, change }: { label: string; value: boolean; change: Change<boolean> }) {
  return <label className="flex gap-2 items-center text-sm cursor-pointer">
    <input type="checkbox" className="size-4 accent-[#173e34]" checked={value} onChange={e => change(e.target.checked)} />{label}
  </label>;
}

async function readPhoto(file: File) {
  if (file.size > 12_000_000) throw new Error('Choose an image under 12 MB.');
  const img = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1920 / Math.max(img.width, img.height));
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  const result = canvas.toDataURL('image/webp', .84);
  if (result.length > 2_000_000) throw new Error('Choose a smaller photo.');
  return result;
}

function Photo({ label, value, change, optional = false }: {
  label: string; value: string; change: Change<string>; optional?: boolean;
}) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const latest = useRef(change);
  latest.current = change;
  const uploaded = value.startsWith('data:');
  return <div className="col-span-full flex gap-4 items-center">
    {value && <img className="size-20 rounded-lg object-cover bg-stone-100" src={value} alt={label} />}
    <div className="flex-1 min-w-0">
      <label className="field">{label}
        <input type="text" required={!optional && !uploaded} placeholder={uploaded ? 'Uploaded photo' : 'https://… or /images/…'}
          value={uploaded ? '' : value} onChange={e => change(e.target.value)} disabled={loading}/>
      </label>
      <div className="flex gap-4 items-center mt-2 text-xs font-semibold">
        <label className="flex gap-1 items-center cursor-pointer relative focus-within:underline">
          <ImagePlus size={16}/>{loading ? 'Processing…' : 'Upload photo'}
          <input aria-label={'Upload ' + label} type="file" accept="image/jpeg,image/webp,image/png" disabled={loading}
            className="absolute inset-0 w-full opacity-0 cursor-pointer"
            onChange={async e => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = '';
              setLoading(true);
              setError('');
              try { latest.current(await readPhoto(file)); }
              catch (err) { setError(err instanceof Error ? err.message : 'Choose a JPEG, PNG or WebP file.'); }
              finally { setLoading(false); }
            }}/>
        </label>
        {optional && value && <button type="button" onClick={() => change('')}>Remove</button>}
      </div>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
    </div>
  </div>;
}

function Panel({title, children, open = false}: {title: string; children: React.ReactNode; open?: boolean}) {
  return <details className="editor-panel" open={open}>
    <summary>{title}<ChevronDown size={18}/></summary>
    <div className="fields">{children}</div>
  </details>;
}

function Order({ index, count, update }: { index: number; count: number; update: (action: 'up' | 'remove') => void }) {
  return <div className="flex gap-4 text-xs font-semibold items-center">
    {index > 0 && <button type="button" onClick={() => update('up')}>Move up</button>}
    {count > 1 && <button type="button" className="text-red-700" onClick={() => update('remove')}>Remove</button>}
  </div>;
}

function reorder<T>(rows: T[], index: number, action: 'up' | 'remove') {
  const next = [...rows];
  const [row] = next.splice(index, 1);
  if (action === 'up') next.splice(index - 1, 0, row);
  return next;
}

export function WebsiteEditor({ profile: p, change }: { profile: Profile; change: Change<Profile> }) {
  const update = (fields: Partial<Profile>) => change({ ...p, ...fields });
  const field = (key: keyof Profile, label: string, type?: string) =>
    <Field label={label} type={type} value={String(p[key])} change={v => update({ [key]: v })} />;
  return <div className="editor space-y-4 max-w-5xl">
    <Panel title="Business & contact" open>
      {field('name', 'Business name')}{field('tagline', 'Tagline')}
      {field('phone', 'Phone', 'tel')}{field('email', 'Email', 'email')}
      <Photo label="Logo" optional value={p.logo} change={logo => update({logo})}/>
      {field('footer', 'Footer introduction', 'textarea')}{field('deliveryNote', 'Rental services', 'textarea')}
    </Panel>
    <Panel title="Homepage & gallery">
      {field('intro', 'Heading label')}{field('heroTitle', 'Main headline')}
      {field('heroAccent', 'Accent line')}{field('heroBody', 'Introduction', 'textarea')}
      {p.gallery.map((scene, i) => {
        const set = (patch: Partial<typeof scene>) => update({gallery: p.gallery.map((s,j) => i === j ? {...s,...patch} : s)});
        return <div key={i} className="col-span-full border-t border-stone-200 pt-4 space-y-3">
          <div className="flex justify-between"><strong>Slide {i+1}</strong>
            <Order index={i} count={p.gallery.length} update={action => update({gallery: reorder(p.gallery,i,action)})}/>
          </div>
          <Photo label={'Slide ' + (i+1) + ' image'} value={scene.image} change={image => set({image})}/>
          <Field label="Image description" value={scene.alt} change={alt => set({alt})}/>
        </div>;
      })}
      {p.gallery.length < 12 && <button className="secondary" onClick={() => update({gallery: [...p.gallery,{image:'',alt:''}]})}>Add slide</button>}
    </Panel>
    <Panel title="About page">
      {field('aboutTitle', 'Page heading')}{field('aboutBody', 'Our story', 'textarea')}
      <Photo label="About photo" value={p.aboutPhoto} change={aboutPhoto => update({aboutPhoto})}/>
    </Panel>
    <Panel title="Delivery fees & booking notes">
      <Amount label="Venue delivery (₹)" value={p.deliveryFee} change={deliveryFee => update({deliveryFee})}/>
      <Amount label="Extra for collection after delivery (₹)" value={p.collectionFee} change={collectionFee => update({collectionFee})}/>
      {field('estimateNote', 'Estimate note', 'textarea')}{field('approvalNote', 'Approval policy', 'textarea')}
    </Panel>
    <Panel title="How it works">
      {p.steps.map((step, i) => {
        const set = (patch: Partial<typeof step>) => update({steps: p.steps.map((s,j) => i === j ? {...s,...patch} : s)});
        return <div key={i} className="col-span-full space-y-3">
          <Order index={i} count={p.steps.length} update={action => update({steps: reorder(p.steps,i,action)})}/>
          <Field label={'Step ' + (i+1)} value={step.title} change={title => set({title})}/>
          <Field label="Instructions" type="textarea" value={step.body} change={body => set({body})}/>
        </div>;
      })}
      {p.steps.length < 12 && <button className="secondary" onClick={() => update({steps: [...p.steps,{title:'',body:''}]})}>Add step</button>}
    </Panel>
  </div>;
}

export type EditorTarget = { kind: 'categories' | 'items' | 'locations'; id?: string };

export function RecordEditor({target, data, close, apply}: {
  target: EditorTarget; data: Business; close: () => void; apply: Change<Business>;
}) {
  const {kind, id} = target;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const [error, setError] = useState('');
  const [row, setRow] = useState<Location | RentalItem | RentalCategory>(() => {
    const existing = data[kind].find(r => r.id === id);
    if (existing) return existing;
    const base = { id: crypto.randomUUID(), name:'', code:'', active:true };
    if (kind === 'locations') return {...base, address:'', city:'', phone:data.profile.phone, email:data.profile.email,
      badge:'Branch', hours:'', timeZone:'Asia/Kolkata', supportsDelivery:true, supportsPickup:true};
    const category = {...base, shortDesc:'', image:''};
    if (kind === 'categories') return category;
    return {...category, categoryId:data.categories[0]?.id || '', unit:'pcs', material:'', description:'', dailyRate:0, hourlyRate:0};
  });
  const [stock, setStock] = useState<Record<string, number>>({});
  const set = (patch: Partial<Location & RentalItem>) => setRow(old => ({...old,...patch}));
  const title = (id ? 'Edit ' : 'Add ') + ({items:'rental item', categories:'category', locations:'branch'}[kind]);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (dialog.current?.querySelector('input[type=file]:disabled')) return setError('Wait for the photo to finish processing.');
    if (!row.name.trim() || !row.code.trim()) return setError('Enter a name and code.');
    if (data[kind].some(r => r.id !== id && r.code.toUpperCase() === row.code.trim().toUpperCase()))
      return setError('That code is already in use.');
    if ('city' in row && !(row.supportsPickup || row.supportsDelivery)) return setError('Choose pickup or delivery.');
    if (kind === 'locations' && !row.active && !data.locations.some(l => l.id !== id && l.active))
      return setError('Keep at least one active branch.');
    const next = {...data};
    const upsert = <T extends {id: string},>(rows: T[], value: T) =>
      id ? rows.map(r => r.id === id ? value : r) : [...rows,value];
    const addStock = (locationId: string, itemId: string) => ({
      locationId, itemId, onHandQty: stock[locationId] ?? 0, maintenanceQty:0, adminBlockQty:0,
    });
    if ('city' in row) {
      next.locations = upsert(data.locations,row);
      if (!id) next.inventory = [...data.inventory,...data.items.map(i => addStock(row.id,i.id))];
    } else if ('unit' in row) {
      next.items = upsert(data.items,row);
      if (!id) next.inventory = [...data.inventory,...data.locations.map(l => addStock(l.id,row.id))];
    } else next.categories = upsert(data.categories,row);
    apply(next);
    close();
  }
  return <dialog ref={dialog} className="editor record" onCancel={close}>
    <form onSubmit={submit}>
      <header className="flex justify-between items-center"><h2>{title}</h2>
        <button type="button" aria-label="Close editor" onClick={close}><X size={20}/></button>
      </header>
      <div className="fields">
        <Field label="Name" value={row.name} change={name => set({name})}/>
        <Field label="Code" value={row.code} change={code => set({code:code.toUpperCase()})}/>
        {'city' in row ? <>
          <Field label="City" value={row.city} change={city => set({city})}/>
          <Field label="Branch label" value={row.badge} change={badge => set({badge})}/>
          <Field label="Address" value={row.address} change={address => set({address})}/>
          <Field label="Opening hours" value={row.hours} change={hours => set({hours})}/>
          <Field label="Phone" value={row.phone} change={phone => set({phone})}/>
          <Field label="Email" type="email" value={row.email} change={email => set({email})}/>
          <Check label="Customer pickup" value={row.supportsPickup} change={supportsPickup => set({supportsPickup})}/>
          <Check label="Venue delivery" value={row.supportsDelivery} change={supportsDelivery => set({supportsDelivery})}/>
          {!id && <p className="col-span-full text-sm">New branches start with zero stock. Add quantities under Branch Stock before publishing.</p>}
        </> : <>
          <Photo label="Photo" optional value={row.image} change={image => set({image})}/>
          <Field label="Short description" optional value={row.shortDesc} change={shortDesc => set({shortDesc})}/>
          {'unit' in row && <>
            <Field label="Material" optional value={row.material} change={material => set({material})}/>
            <label className="field">Category<select required value={row.categoryId} onChange={e => set({categoryId:e.target.value})}>
              {data.categories.map(c => <option key={c.id} value={c.id}>{c.name}{!c.active && ' (hidden)'}</option>)}
            </select></label>
            <label className="field">Unit<select value={row.unit} onChange={e => set({unit:e.target.value as RentalItem['unit']})}>
              {['pcs','sqft','sets','units'].map(unit => <option key={unit}>{unit}</option>)}
            </select></label>
            <Amount label="Daily rate (₹)" value={row.dailyRate} change={dailyRate => set({dailyRate})}/>
            <Amount label="Hourly rate (₹)" value={row.hourlyRate} change={hourlyRate => set({hourlyRate})}/>
            <Field label="Full description" type="textarea" optional value={row.description} change={description => set({description})}/>
            <Check label="Feature in Popular rentals" value={!!row.popular} change={popular => set({popular})}/>
            {!id && data.locations.map(l => <Amount key={l.id} label={'Stock at ' + l.name} value={stock[l.id] ?? 0}
              change={v => setStock({...stock,[l.id]:v})}/>)}
          </>}
        </>}
        <Check label="Visible on website" value={row.active} change={active => set({active})}/>
      </div>
      {error && <p role="alert" className="text-red-700 px-6">{error}</p>}
      <footer className="flex justify-end gap-4">
        <button type="button" onClick={close}>Cancel</button>
        <button className="primary">Apply to draft</button>
      </footer>
    </form>
  </dialog>;
}
