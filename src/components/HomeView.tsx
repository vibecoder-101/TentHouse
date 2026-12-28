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
  // The other slides wait for the first photo, so it never competes for bandwidth.
  const [heroReady, setHeroReady] = useState(false);
  const shown = categories.filter(cat => cat.active);
  const popular = items.filter(item => item.active && item.popular);
  const timed = search.rentalMode === 'TIMED';
  const invalidTime = timed && search.fromDate === search.toDate && search.fromTime >= search.toTime;

  return (
    <div className="storefront">
      <section className="showcase" aria-label="Rental equipment">
        <div className="scenes">
          {scenes.map((photo, i) => (i === scene || heroReady) && (
            <img key={i} onLoad={() => setHeroReady(true)} className={i === scene ? 'is-on' : undefined} src={photo.image}
              alt={photo.alt} aria-hidden={i !== scene} />
          ))}
        </div>
        <div className="frame">
          <div className="eyebrow">{profile.intro}</div>
          <h1>{profile.heroTitle}<br /><em>{profile.heroAccent}</em></h1>
          <p>{profile.heroBody}</p>
          <button className="cities" onClick={() => onNavigate('locations')}>
            <MapPin size={17} /> {[...new Set(LOCATIONS.map(loc => loc.city))].join('   ·   ')}
          </button>
          {scenes.length > 1 && <div className="gallery">
            <span aria-live="polite">{String(scene + 1).padStart(2, '0')} <i style={{ '--at': (scene + 1) / scenes.length } as React.CSSProperties} /> {String(scenes.length).padStart(2, '0')}</span>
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
          <div className="mosaic" data-count={shown.length}>
            {shown.map(cat => (
              <button data-reveal="page" className="tile" key={cat.id} onClick={() => onSelectCategory(cat.id)}>
                <div><ItemMedia categoryId={cat.id} src={cat.image} alt="" /></div>
                <span><strong>{cat.name}</strong><small>{cat.shortDesc}</small></span>
                <ArrowRight />
              </button>
            ))}
          </div>
        </section>

        {!!popular.length && <section>
          <div data-reveal="page" className="section-title">
            <h2>Popular rentals</h2>
          </div>
          <div className="shelf">
            {popular.map(item => (
              <button data-reveal="page" className="product" key={item.id} onClick={() => onSelectCategory(item.categoryId)}>
                <div><ItemMedia src={item.image} alt="" categoryId={item.categoryId} /></div>
                <h3>{item.name}</h3>
                <p><b>{formatCurrency(item.dailyRate)}</b> / {UNIT_LABELS[item.unit].short} per day</p>
              </button>
            ))}
          </div>
        </section>}
      </div>

      <section className="process">
        <div className="frame">
          <div data-reveal="page" className="section-title">
            <h2>How it works</h2>
            <button onClick={() => onNavigate('how-it-works')}>See the steps <ArrowRight /></button>
          </div>
          <ol>
            {profile.steps.map((step, i) => (
              <li data-reveal="page" key={i}>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div className="frame">
        <section data-reveal="page" className="story">
          <div>
            <h2>{profile.aboutTitle}</h2>
            <p>{profile.aboutBody}</p>
            <button onClick={() => onNavigate('booking')}>Browse the catalog <ArrowRight size={18} /></button>
          </div>
          <div className="story-photo"><img src={profile.aboutPhoto} alt="" loading="lazy" /></div>
        </section>

        <section>
          <div data-reveal="page" className="section-title">
            <h2>Our branches</h2>
            <button onClick={() => onNavigate('locations')}>Branch details <ArrowRight /></button>
          </div>
          <div className="branches">
            {LOCATIONS.map(loc => (
              <button data-reveal="page" key={loc.id} className="branch" onClick={() => onSelectLocation(loc.id)}>
                <strong>{loc.name}<ArrowRight size={20} /></strong>
                <span>{loc.address}</span>
                <span>{loc.hours}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
