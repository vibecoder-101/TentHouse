import { useBusiness } from '../business';
import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronDown, Clock3, MapPin, Search } from 'lucide-react';
import { AppView, AvailabilitySearchState, RentalCategory, RentalItem } from '../types';
import { formatCurrency, UNIT_LABELS } from '../utils/availability';
import { ItemMedia } from './ItemMedia';
import './home.css';

interface HomeViewProps {
  search: AvailabilitySearchState;
  categories: RentalCategory[];
  items: RentalItem[];
  onChangeSearch: (next: AvailabilitySearchState) => void;
  onCheckAvailability: () => void;
  onSelectCategory: (categoryId: string) => void;
  onSelectLocation: (locationId: string) => void;
  onNavigate: (view: AppView) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  search, categories, items, onChangeSearch, onCheckAvailability,
  onSelectCategory, onSelectLocation, onNavigate,
}) => {
  const { profile, locations: LOCATIONS } = useBusiness();
  const scenes = profile.gallery;
  const [scene, setScene] = useState(0);
  const popular = items.filter(item => item.active && item.popular);
  const timed = search.rentalMode === 'TIMED';
  const invalidTime = timed && search.fromDate === search.toDate && search.fromTime >= search.toTime;

  return (
    <div className="storefront">
      <section className="showcase" aria-label="Rental equipment">
        <img key={scene} src={scenes[scene].image} alt={scenes[scene].alt} />
        <div className="frame">
          <div className="eyebrow">{profile.intro}</div>
          <h1>{profile.heroTitle}<br /><em>{profile.heroAccent}</em></h1>
          <p>{profile.heroBody}</p>
          <button className="cities" onClick={() => onNavigate('locations')}>
            <MapPin size={17} /> {[...new Set(LOCATIONS.map(loc => loc.city))].join('   ·   ')}
          </button>
          {scenes.length > 1 && <div className="gallery">
            <span aria-live="polite">{String(scene + 1).padStart(2, '0')} <i /> {String(scenes.length).padStart(2, '0')}</span>
            <button aria-label="Previous rental photo" onClick={() => setScene((scene + scenes.length - 1) % scenes.length)}><ArrowLeft /></button>
            <button aria-label="Next rental photo" onClick={() => setScene((scene + 1) % scenes.length)}><ArrowRight /></button>
          </div>}
        </div>
      </section>

      <div className="frame">
        <form className="finder" onSubmit={e => {
          e.preventDefault();
          if (!invalidTime) onCheckAvailability();
        }}>
          <label>
            <span><MapPin /> Location</span>
            <select value={search.locationId} onChange={e => onChangeSearch({ ...search, locationId: e.target.value })}>
              {LOCATIONS.map(loc => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
            </select>
            <ChevronDown />
          </label>
          <label>
            <span><Clock3 /> Rental type</span>
            <select value={search.rentalMode} onChange={e => onChangeSearch({ ...search, rentalMode: e.target.value as AvailabilitySearchState['rentalMode'] })}>
              <option value="FULL_DAY">Full day</option>
              <option value="TIMED">By the hour</option>
            </select>
            <ChevronDown />
          </label>
          {(['from', 'to'] as const).map(side => {
            const start = side === 'from';
            return (
              <div key={side}>
                <label>
                  <span><CalendarDays /> {start ? 'Start date' : 'End date'}</span>
                  <input type="date" required min={start ? undefined : search.fromDate}
                    value={start ? search.fromDate : search.toDate}
                    onChange={({target: {value}}) => onChangeSearch(start
                      ? { ...search, fromDate: value, toDate: value > search.toDate ? value : search.toDate }
                      : { ...search, toDate: value })} />
                  <ChevronDown />
                </label>
                {timed && <input type="time" required aria-label={start ? 'Start time' : 'End time'}
                  value={start ? search.fromTime : search.toTime}
                  onChange={e => onChangeSearch({ ...search, [start ? 'fromTime' : 'toTime']: e.target.value })} />}
              </div>
            );
          })}
          <button type="submit"><Search size={19} /> Check availability</button>
          {invalidTime && <p role="alert">Choose an end time after the start time.</p>}
        </form>

        <section>
          <div data-reveal="page" className="section-title">
            <h2>Browse by category</h2>
            <button onClick={onCheckAvailability}>View all rentals <ArrowRight /></button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-6">
            {categories.filter(cat => cat.active).map(cat => (
              <button data-reveal="page" className="collection" key={cat.id} onClick={() => onSelectCategory(cat.id)}>
                <div className="aspect-[1.25] overflow-hidden rounded-xl">
                  <ItemMedia categoryId={cat.id} src={cat.image} alt="" />
                </div>
                <h3>{cat.name}</h3>
              </button>
            ))}
          </div>
        </section>

        {!!popular.length && <section>
          <div data-reveal="page" className="section-title">
            <h2>Popular rentals</h2>
            <button onClick={() => onNavigate('how-it-works')}>How it works <ArrowRight /></button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
            {popular.map(item => (
              <button data-reveal="page" className="collection text-left" key={item.id} onClick={() => onSelectCategory(item.categoryId)}>
                <div className="aspect-[1.5] bg-[#f3efe9] overflow-hidden rounded-xl">
                  <ItemMedia src={item.image} alt="" categoryId={item.categoryId} />
                </div>
                <h3>{item.name}</h3>
                <p className="text-sm mt-1">{formatCurrency(item.dailyRate)} / {UNIT_LABELS[item.unit].short} per day</p>
              </button>
            ))}
          </div>
        </section>}

        <section>
          <div data-reveal="page" className="section-title">
            <h2>Our branches</h2>
            <button onClick={() => onNavigate('locations')}>Branch details <ArrowRight /></button>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {LOCATIONS.map(loc => (
              <button data-reveal="page" key={loc.id} className="text-left border-t border-black/15 pt-4 hover:underline" onClick={() => onSelectLocation(loc.id)}>
                <strong className="flex justify-between">{loc.name}<ArrowRight size={19} /></strong>
                <span className="block text-sm mt-2">{loc.address}</span>
                <span className="block text-sm mt-1">{loc.hours}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
