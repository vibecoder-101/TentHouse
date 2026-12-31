import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, ImagePlus, Plus, X } from 'lucide-react';
import type { Business, Profile } from '../business';
import type { Location, RentalCategory, RentalItem } from '../types';
import './editors.css';

type Change<T> = (value: T) => void;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Field({label, value, change, type = 'text', optional = false, placeholder, inputRef, invalid, testId}: {
  label: string; value: string; change: Change<string>; type?: string; optional?: boolean;
  placeholder?: string; inputRef?: React.RefObject<HTMLInputElement>; invalid?: boolean; testId?: string;
}) {
  const props = {
    value,
    required: !optional,
    placeholder,
    'aria-invalid': invalid || undefined,
    'data-testid': testId,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value),
  };
  return <label className="field">{label}
    {type === 'textarea' ? <textarea rows={3} {...props}/> : <input ref={inputRef} type={type} {...props}/>}
  </label>;
}

function Amount({ label, value, change, invalid, testId }: {
  label: string; value: number; change: Change<number>; invalid?: boolean; testId?: string;
}) {
  return <label className="field">{label}
    <input type="number" min={0} step={1} required value={Number.isNaN(value) ? '' : value}
      aria-invalid={invalid || undefined} data-testid={testId}
      onChange={e => change(e.target.value === '' ? Number.NaN : e.target.valueAsNumber)} />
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
  return <div className="flex gap-4 text-xs font-semibold items-center max-md:text-[13px] max-md:[&>button]:min-h-10">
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
    <Panel title="Booking notes & policy">
      <div className="col-span-full rounded-xl bg-[#F7F9F5] border border-[#DDE3DC] px-4 py-3 text-[13px] text-[#45544C]">
        Online estimates count item rentals only. Any delivery or collection charge is confirmed separately by the branch based on distance.
      </div>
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

function makeBlankRecord(
  kind: EditorTarget['kind'],
  data: Business,
  keep?: { categoryId?: string; unit?: RentalItem['unit'] }
): Location | RentalItem | RentalCategory {
  const base = { id: crypto.randomUUID(), name: '', code: '', active: true };
  if (kind === 'locations') {
    return {
      ...base,
      address: '',
      city: '',
      phone: data.profile.phone,
      email: data.profile.email,
      badge: 'Branch',
      hours: '',
      timeZone: 'Asia/Kolkata',
      supportsDelivery: true,
      supportsPickup: true,
    };
  }
  const category = { ...base, shortDesc: '', image: '' };
  if (kind === 'categories') return category;
  return {
    ...category,
    categoryId: keep?.categoryId || data.categories[0]?.id || '',
    unit: keep?.unit || 'pcs',
    material: '',
    description: '',
    dailyRate: 0,
    hourlyRate: 0,
  };
}

export function RecordEditor({target, data, close, apply}: {
  target: EditorTarget; data: Business; close: () => void; apply: Change<Business>;
}) {
  const {kind, id} = target;
  const canAddMultiple = !id && (kind === 'categories' || kind === 'items');
  const dialog = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [addedCount, setAddedCount] = useState(0);
  const [formKey, setFormKey] = useState(0);
  const [invalidField, setInvalidField] = useState<string>('');
  const [row, setRow] = useState<Location | RentalItem | RentalCategory>(() => {
    const existing = data[kind].find(r => r.id === id);
    return existing || makeBlankRecord(kind, data);
  });
  const [stock, setStock] = useState<Record<string, number>>({});
  const set = (patch: Partial<Location & RentalItem>) => {
    setRow(old => ({...old, ...patch}));
    if (error) { setError(''); setInvalidField(''); }
  };
  // The field to fix may be scrolled out of sight on a small screen.
  useEffect(() => {
    if (invalidField) dialog.current?.querySelector('[aria-invalid=true]')?.scrollIntoView({ block: 'center' });
  }, [invalidField, error]);
  const title = (id ? 'Edit ' : 'Add ') + ({items:'rental item', categories:'category', locations:'branch'}[kind]);

  function save(addAnother: boolean) {
    setNotice('');
    if (dialog.current?.querySelector('input[type=file]:disabled')) {
      setError('Wait for the photo to finish processing.');
      return;
    }
    const trimmedName = row.name.trim();
    const trimmedCode = row.code.trim().toUpperCase();
    if (!trimmedName) {
      setInvalidField('name');
      setError('Enter a name.');
      nameRef.current?.focus();
      return;
    }
    if (!trimmedCode) {
      setInvalidField('code');
      setError('Enter a unique code.');
      return;
    }
    if (data[kind].some(r => r.id !== id && r.code.trim().toUpperCase() === trimmedCode)) {
      setInvalidField('code');
      setError(`Code "${trimmedCode}" is already in use. Choose a different code.`);
      return;
    }

    let cleanedRow: Location | RentalItem | RentalCategory;
    if ('city' in row) {
      if (!row.city.trim()) { setInvalidField('city'); setError('Enter a city.'); return; }
      if (!row.badge.trim()) { setInvalidField('badge'); setError('Enter a branch label.'); return; }
      if (!row.address.trim()) { setInvalidField('address'); setError('Enter an address.'); return; }
      if (!row.hours.trim()) { setInvalidField('hours'); setError('Enter opening hours.'); return; }
      if (!row.phone.trim()) { setInvalidField('phone'); setError('Enter a phone number.'); return; }
      if (!EMAIL_RE.test(row.email.trim())) { setInvalidField('email'); setError('Enter a valid branch email address.'); return; }
      if (!(row.supportsPickup || row.supportsDelivery)) { setError('Enable customer pickup, venue delivery, or both.'); return; }
      if (!row.active && !data.locations.some(l => l.id !== id && l.active)) {
        setError('Keep at least one active branch.');
        return;
      }
      cleanedRow = {
        ...row,
        name: trimmedName,
        code: trimmedCode,
        city: row.city.trim(),
        badge: row.badge.trim(),
        address: row.address.trim(),
        hours: row.hours.trim(),
        phone: row.phone.trim(),
        email: row.email.trim(),
      };
    } else if ('unit' in row) {
      if (!row.categoryId || !data.categories.some(c => c.id === row.categoryId)) {
        setInvalidField('categoryId');
        setError('Create and select a category before adding items.');
        return;
      }
      if (!Number.isInteger(row.dailyRate) || row.dailyRate < 0) {
        setInvalidField('dailyRate');
        setError('Daily rate must be a whole number 0 or higher.');
        return;
      }
      if (!Number.isInteger(row.hourlyRate) || row.hourlyRate < 0) {
        setInvalidField('hourlyRate');
        setError('Hourly rate must be a whole number 0 or higher.');
        return;
      }
      if (!id) {
        for (const loc of data.locations) {
          const val = stock[loc.id] ?? 0;
          if (!Number.isInteger(val) || val < 0) {
            setInvalidField(`stock-${loc.id}`);
            setError(`Opening stock at ${loc.name} must be a whole number 0 or higher.`);
            return;
          }
        }
      }
      cleanedRow = {
        ...row,
        name: trimmedName,
        code: trimmedCode,
        shortDesc: row.shortDesc.trim(),
        material: row.material.trim(),
        description: row.description.trim(),
      };
    } else {
      cleanedRow = {
        ...row,
        name: trimmedName,
        code: trimmedCode,
        shortDesc: row.shortDesc.trim(),
      };
    }

    const next = { ...data };
    const upsert = <T extends {id: string},>(rows: T[], value: T) =>
      id ? rows.map(r => r.id === id ? value : r) : [...rows, value];
    const addStock = (locationId: string, itemId: string) => ({
      locationId,
      itemId,
      onHandQty: stock[locationId] ?? 0,
      maintenanceQty: 0,
      adminBlockQty: 0,
    });
    if ('city' in cleanedRow) {
      next.locations = upsert(data.locations, cleanedRow);
      if (!id) next.inventory = [...data.inventory, ...data.items.map(i => addStock(cleanedRow.id, i.id))];
    } else if ('unit' in cleanedRow) {
      next.items = upsert(data.items, cleanedRow);
      if (!id) next.inventory = [...data.inventory, ...data.locations.map(l => addStock(l.id, cleanedRow.id))];
    } else {
      next.categories = upsert(data.categories, cleanedRow);
    }

    apply(next);
    setError('');
    setInvalidField('');

    if (addAnother && canAddMultiple) {
      const count = addedCount + 1;
      setAddedCount(count);
      setNotice(`Added "${trimmedName}" (${trimmedCode}) to draft (${count} added). Ready for the next one.`);
      setRow(makeBlankRecord(kind, next, 'unit' in cleanedRow ? { categoryId: cleanedRow.categoryId, unit: cleanedRow.unit } : undefined));
      setStock({});
      setFormKey(k => k + 1);
      requestAnimationFrame(() => nameRef.current?.focus());
      return;
    }
    close();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    save(false);
  }

  return <dialog ref={dialog} className="editor record" data-testid="record-editor-dialog" onClose={close}>
    <form onSubmit={submit} noValidate>
      <header className="flex justify-between items-center">
        <div>
          <h2>{title}</h2>
          {canAddMultiple && (
            <p className="text-[12px] font-normal text-[#5B6A62] mt-0.5">
              Use &ldquo;Save &amp; add another&rdquo; to batch-add several {kind === 'categories' ? 'categories' : 'items'} before publishing.
            </p>
          )}
        </div>
        <button type="button" aria-label="Close editor" onClick={close}><X size={20}/></button>
      </header>
      {notice && (
        <div role="status" data-testid="record-editor-success"
          className="mx-6 mt-4 flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-[13px] text-emerald-900 font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{notice}</span>
        </div>
      )}
      <div className="fields">
        <Field label="Name" value={row.name} change={name => set({name})}
          inputRef={nameRef} invalid={invalidField === 'name'} testId="record-field-name"
          placeholder={kind === 'categories' ? 'e.g., Stage & Decor' : kind === 'items' ? 'e.g., Folding Banquet Table' : 'e.g., Visakhapatnam'} />
        <Field label="Code" value={row.code} change={code => set({code: code.toUpperCase()})}
          invalid={invalidField === 'code'} testId="record-field-code"
          placeholder={kind === 'categories' ? 'e.g., STG' : kind === 'items' ? 'e.g., FBT-01' : 'e.g., VIZ'} />
        {'city' in row ? <>
          <Field label="City" value={row.city} change={city => set({city})} invalid={invalidField === 'city'} />
          <Field label="Branch label" value={row.badge} change={badge => set({badge})} invalid={invalidField === 'badge'} />
          <Field label="Address" value={row.address} change={address => set({address})} invalid={invalidField === 'address'} />
          <Field label="Opening hours" value={row.hours} change={hours => set({hours})} invalid={invalidField === 'hours'} />
          <Field label="Phone" value={row.phone} change={phone => set({phone})} invalid={invalidField === 'phone'} />
          <Field label="Email" type="email" value={row.email} change={email => set({email})} invalid={invalidField === 'email'} />
          <Check label="Customer pickup" value={row.supportsPickup} change={supportsPickup => set({supportsPickup})}/>
          <Check label="Venue delivery" value={row.supportsDelivery} change={supportsDelivery => set({supportsDelivery})}/>
          {!id && <p className="col-span-full text-sm text-[#5B6A62]">New branches start with zero stock. Add quantities under Branch Stock before publishing.</p>}
        </> : <>
          <Photo key={formKey} label="Photo" optional value={row.image} change={image => set({image})}/>
          <Field label="Short description" optional value={row.shortDesc} change={shortDesc => set({shortDesc})} testId="record-field-short-desc"/>
          {'unit' in row && <>
            <Field label="Material" optional value={row.material} change={material => set({material})} testId="record-field-material"/>
            <label className="field">Category
              <select required value={row.categoryId} data-testid="record-field-category"
                aria-invalid={invalidField === 'categoryId' || undefined}
                onChange={e => set({categoryId: e.target.value})}>
                {data.categories.length === 0 && <option value="">No categories yet</option>}
                {data.categories.map(c => <option key={c.id} value={c.id}>{c.name}{!c.active && ' (hidden)'}</option>)}
              </select>
            </label>
            <label className="field">Unit
              <select value={row.unit} data-testid="record-field-unit"
                onChange={e => set({unit: e.target.value as RentalItem['unit']})}>
                {['pcs','sqft','sets','units'].map(unit => <option key={unit}>{unit}</option>)}
              </select>
            </label>
            <Amount label="Daily rate (₹)" value={row.dailyRate} change={dailyRate => set({dailyRate})}
              invalid={invalidField === 'dailyRate'} testId="record-field-daily-rate"/>
            <Amount label="Hourly rate (₹)" value={row.hourlyRate} change={hourlyRate => set({hourlyRate})}
              invalid={invalidField === 'hourlyRate'} testId="record-field-hourly-rate"/>
            <Field label="Full description" type="textarea" optional value={row.description} change={description => set({description})} testId="record-field-description"/>
            <div className="col-span-full flex items-center">
              <Check label="Feature in Popular rentals" value={!!row.popular} change={popular => set({popular})}/>
            </div>
            {!id && (
              <div className="col-span-full rounded-xl bg-[#F7F9F5] border border-[#DDE3DC] p-4 space-y-3">
                <div>
                  <h3 className="text-[13px] font-semibold text-[#173E34]">Opening stock per branch</h3>
                  <p className="text-[12px] text-[#5B6A62]">Each branch maintains its own independent stock ledger.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {data.locations.map(l => (
                    <Amount key={l.id} label={`${l.name} (${l.code})`} value={stock[l.id] ?? 0}
                      invalid={invalidField === `stock-${l.id}`}
                      testId={`record-stock-${l.id}`}
                      change={v => {
                        setStock(prev => ({...prev, [l.id]: v}));
                        if (invalidField === `stock-${l.id}`) { setInvalidField(''); setError(''); }
                      }}/>
                  ))}
                </div>
              </div>
            )}
          </>}
        </>}
        <div className="col-span-full">
          <Check label="Visible on website" value={row.active} change={active => set({active})}/>
        </div>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-3">
        {error && (
          <p role="alert" data-testid="record-editor-error"
            className="w-full rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-[13px] font-medium text-rose-800">
            {error}
          </p>
        )}
        <button type="button" onClick={close} className="record-cancel mr-auto px-3 py-2 text-[14px] font-medium text-[#5B6A62] hover:text-[#173E34]">
          {addedCount > 0 ? 'Done' : 'Cancel'}
        </button>
        {canAddMultiple && (
          <button type="button" className="secondary inline-flex items-center gap-1.5"
            data-testid="record-save-and-another"
            onClick={() => save(true)}>
            <Plus className="w-4 h-4" />
            Save &amp; add another
          </button>
        )}
        <button type="submit" className="primary" data-testid="record-save-draft">
          Apply to draft
        </button>
      </footer>
    </form>
  </dialog>;
}
