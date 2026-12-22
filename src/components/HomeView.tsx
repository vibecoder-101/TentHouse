import React from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Layers,
  MapPin,
  ShieldCheck,
  Sparkles,
  Truck,
} from 'lucide-react';
import {
  AppView,
  AvailabilitySearchState,
  RentalCategory,
  RentalItem,
} from '../types';
import { LOCATIONS } from '../data/mockData';
import { formatCurrency, UNIT_LABELS } from '../utils/availability';
import { ScrollReveal } from './ScrollReveal';
import { ItemMedia } from './ItemMedia';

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
  search,
  categories,
  items,
  onChangeSearch,
  onCheckAvailability,
  onSelectCategory,
  onSelectLocation,
  onNavigate,
}) => {
  const activeCategories = categories.filter((c) => c.active);
  const activeItems = items.filter((i) => i.active);
  const popularItems = activeItems.filter((i) => i.popular).slice(0, 4);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCheckAvailability();
  };

  return (
    <div className="bg-[#FAF8F5] w-full">
      {/* FULL-WIDTH HERO SECTION */}
      <section className="relative w-full overflow-hidden bg-[#FAF8F5]">
        <div className="hidden lg:block absolute top-0 right-0 bottom-8 w-[52%] xl:w-[53%] z-0">
          <div className="w-full h-full hero-mask-desktop overflow-hidden">
            <img
              src="/images/hero-wedding-chairs.jpg"
              alt="Outdoor tent house event setup with draped wedding seating"
              className="w-full h-full object-cover object-center animate-hero-image"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#14243A]/15 via-transparent to-transparent pointer-events-none" />
          </div>
        </div>

        <div className="relative z-10 w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 pt-10 lg:pt-14 pb-10 lg:pb-24">
          <div className="max-w-[600px] xl:max-w-[640px]">
            <div
              className="flex items-center gap-4 mb-5 animate-hero-up"
              style={{ animationDelay: '60ms' }}
            >
              <span className="text-[12px] font-semibold tracking-[0.22em] uppercase text-[#14243A]/85 whitespace-nowrap">
                Tent House &amp; Event Rentals
              </span>
              <span
                className="h-[1px] flex-1 max-w-[160px] bg-[#CFC9BE] animate-hero-line"
                aria-hidden="true"
              />
            </div>

            <h1
              className="text-[40px] sm:text-[52px] xl:text-[62px] 2xl:text-[66px] font-extrabold leading-[1.04] tracking-[-0.03em] text-[#14243A] animate-hero-up"
              style={{ animationDelay: '140ms' }}
            >
              Everything You Need
              <br className="hidden sm:block" /> for Every Event
            </h1>

            <p
              className="mt-5 text-[16.5px] sm:text-[18px] leading-[1.58] text-[#4A5568] max-w-[500px] animate-hero-up"
              style={{ animationDelay: '220ms' }}
            >
              Rent tents, shamiyanas, chairs, tables, lighting, catering vessels, and stage
              decor across 3 independent branches.
            </p>

            <div
              className="mt-8 flex flex-wrap items-center gap-y-3 gap-x-6 text-[13.5px] font-semibold text-[#14243A] animate-hero-up"
              style={{ animationDelay: '300ms' }}
            >
              <div className="inline-flex items-center gap-2 whitespace-nowrap">
                <span className="w-8 h-8 rounded-full bg-white border border-[#EAE5DC] flex items-center justify-center shadow-xs">
                  <Truck className="w-4 h-4 stroke-[1.8] text-[#14243A]" />
                </span>
                Pickup or Delivery
              </div>
              <span className="hidden sm:block h-5 w-[1px] bg-[#D9D2C5]" aria-hidden="true" />
              <div className="inline-flex items-center gap-2 whitespace-nowrap">
                <span className="w-8 h-8 rounded-full bg-white border border-[#EAE5DC] flex items-center justify-center shadow-xs">
                  <ShieldCheck className="w-4 h-4 stroke-[1.8] text-[#14243A]" />
                </span>
                Admin Approved
              </div>
              <span className="hidden sm:block h-5 w-[1px] bg-[#D9D2C5]" aria-hidden="true" />
              <div className="inline-flex items-center gap-2 whitespace-nowrap">
                <span className="w-8 h-8 rounded-full bg-white border border-[#EAE5DC] flex items-center justify-center shadow-xs">
                  <MapPin className="w-4 h-4 stroke-[1.8] text-[#14243A]" />
                </span>
                {activeCategories.length} Categories · 3 Hubs
              </div>
            </div>
          </div>

          <div className="lg:hidden mt-8 rounded-2xl overflow-hidden shadow-md aspect-[16/10]">
            <img
              src="/images/hero-wedding-chairs.jpg"
              alt="Outdoor tent house event setup"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* FLOATING BOOKING AVAILABILITY BAR */}
      <section
        className="relative z-20 w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 -mt-3 lg:-mt-16 animate-hero-up"
        style={{ animationDelay: '360ms' }}
      >
        <form
          onSubmit={handleSubmit}
          className="w-full bg-white rounded-[22px] booking-bar-shadow p-4 sm:p-5 lg:p-6"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 lg:gap-0 items-end">
            <div className="lg:col-span-2 lg:pr-5 lg:border-r lg:border-[#EAE5DC]">
              <label
                htmlFor="hero-location"
                className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#5B6877] mb-2"
              >
                <MapPin className="w-3.5 h-3.5 text-[#315F91]" />
                Location
              </label>
              <select
                id="hero-location"
                value={search.locationId}
                onChange={(e) => onChangeSearch({ ...search, locationId: e.target.value })}
                className="w-full h-[48px] rounded-xl border border-[#DDD7CC] bg-white px-3.5 text-[14px] font-semibold text-[#14243A] focus:outline-none focus:ring-2 focus:ring-[#14243A]/15 focus:border-[#14243A] cursor-pointer"
              >
                {LOCATIONS.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3 lg:px-5 lg:border-r lg:border-[#EAE5DC]">
              <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#5B6877] mb-2">
                <Layers className="w-3.5 h-3.5 text-[#315F91]" />
                Rental Type
              </span>
              <div className="h-[48px] grid grid-cols-2 p-1 rounded-xl bg-[#F3EFE9] border border-[#EAE5DC]">
                <button
                  type="button"
                  onClick={() => onChangeSearch({ ...search, rentalMode: 'FULL_DAY' })}
                  className={`rounded-lg text-[13.5px] font-semibold transition-all duration-200 cursor-pointer ${
                    search.rentalMode === 'FULL_DAY'
                      ? 'bg-[#14243A] text-white shadow-sm'
                      : 'text-[#4A5568] hover:text-[#14243A]'
                  }`}
                >
                  Full Day
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSearch({ ...search, rentalMode: 'TIMED' })}
                  className={`rounded-lg text-[13.5px] font-semibold transition-all duration-200 cursor-pointer ${
                    search.rentalMode === 'TIMED'
                      ? 'bg-[#14243A] text-white shadow-sm'
                      : 'text-[#4A5568] hover:text-[#14243A]'
                  }`}
                >
                  By the Hour
                </button>
              </div>
            </div>

            <div className="lg:col-span-2 lg:px-4">
              <label
                htmlFor="hero-from-date"
                className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#5B6877] mb-2"
              >
                <Calendar className="w-3.5 h-3.5 text-[#315F91]" />
                {search.rentalMode === 'FULL_DAY' ? 'From Date' : 'From Date & Time'}
              </label>
              <div className="flex gap-1.5">
                <input
                  id="hero-from-date"
                  type="date"
                  value={search.fromDate}
                  onChange={(e) => onChangeSearch({ ...search, fromDate: e.target.value })}
                  className="w-full h-[48px] rounded-xl border border-[#DDD7CC] bg-white px-3 text-[13.5px] font-medium text-[#14243A] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#14243A]/15"
                />
                {search.rentalMode === 'TIMED' && (
                  <input
                    type="time"
                    value={search.fromTime}
                    onChange={(e) => onChangeSearch({ ...search, fromTime: e.target.value })}
                    className="w-[98px] shrink-0 h-[48px] rounded-xl border border-[#DDD7CC] bg-white px-2 text-[12.5px] font-medium text-[#14243A] tabular-nums"
                  />
                )}
              </div>
            </div>

            <div className="lg:col-span-2 lg:px-4 lg:border-r lg:border-[#EAE5DC]">
              <label
                htmlFor="hero-to-date"
                className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#5B6877] mb-2"
              >
                <Calendar className="w-3.5 h-3.5 text-[#315F91]" />
                {search.rentalMode === 'FULL_DAY' ? 'To Date (Inclusive)' : 'To Date & Time'}
              </label>
              <div className="flex gap-1.5">
                <input
                  id="hero-to-date"
                  type="date"
                  value={search.toDate}
                  min={search.fromDate}
                  onChange={(e) => onChangeSearch({ ...search, toDate: e.target.value })}
                  className="w-full h-[48px] rounded-xl border border-[#DDD7CC] bg-white px-3 text-[13.5px] font-medium text-[#14243A] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#14243A]/15"
                />
                {search.rentalMode === 'TIMED' && (
                  <input
                    type="time"
                    value={search.toTime}
                    onChange={(e) => onChangeSearch({ ...search, toTime: e.target.value })}
                    className="w-[98px] shrink-0 h-[48px] rounded-xl border border-[#DDD7CC] bg-white px-2 text-[12.5px] font-medium text-[#14243A] tabular-nums"
                  />
                )}
              </div>
            </div>

            <div className="lg:col-span-3 lg:pl-5">
              <button
                type="submit"
                className="w-full h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#14243A] hover:bg-[#1D3553] text-white text-[14.5px] font-semibold transition-all shadow-sm hover:shadow-md cursor-pointer btn-arrow-slide"
              >
                Check Availability
                <ArrowRight className="w-4 h-4 arrow-icon" />
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* DYNAMIC RENTAL CATEGORIES — 6 tent house categories managed by Admin */}
      <section className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 pt-12 lg:pt-14 pb-8">
        <ScrollReveal direction="up">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7">
            <div>
              <p className="text-[11.5px] font-semibold tracking-[0.22em] uppercase text-[#5B6877] mb-1.5">
                Admin-Managed Catalog
              </p>
              <h2 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.025em] text-[#14243A]">
                Rental Categories
              </h2>
            </div>
            <button
              onClick={() => onNavigate('booking')}
              className="inline-flex items-center gap-1.5 text-[14.5px] font-semibold text-[#14243A] hover:text-[#315F91] transition-colors cursor-pointer self-start sm:self-auto btn-arrow-slide"
            >
              Browse All {activeItems.length} Items
              <ArrowRight className="w-4 h-4 arrow-icon" />
            </button>
          </div>
        </ScrollReveal>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 xl:gap-6">
          {activeCategories.map((cat: RentalCategory, idx: number) => {
            const count = activeItems.filter((i) => i.categoryId === cat.id).length;
            return (
              <ScrollReveal key={cat.id} direction="up" delay={idx * 70}>
                <button
                  onClick={() => onSelectCategory(cat.id)}
                  className="group w-full h-full bg-[#FDFCFA] rounded-[22px] border border-[#EAE5DC] p-4.5 flex items-stretch gap-4 text-left card-hover cursor-pointer"
                >
                  <div className="w-28 sm:w-32 shrink-0 rounded-2xl overflow-hidden bg-[#FAF8F5] border border-[#EAE5DC]/70 aspect-square">
                    <ItemMedia
                      src={cat.image}
                      alt={cat.name}
                      categoryId={cat.id}
                      iconSize={34}
                      className="group-hover:scale-105 transition-transform duration-500 ease-out"
                    />
                  </div>
                  <div className="flex-1 flex flex-col justify-between py-1 min-w-0">
                    <div>
                      <span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-[#315F91] mb-1">
                        {count} {count === 1 ? 'item' : 'items'} available
                      </span>
                      <h3 className="text-[17px] font-bold text-[#14243A] leading-snug">
                        {cat.name}
                      </h3>
                      <p className="mt-1.5 text-[13px] xl:text-[13.5px] leading-[1.48] text-[#5B6877]">
                        {cat.shortDesc}
                      </p>
                    </div>
                    <div className="flex items-center justify-end mt-3">
                      <span className="w-9 h-9 rounded-full border border-[#E5DFD5] bg-white flex items-center justify-center text-[#14243A] group-hover:bg-[#14243A] group-hover:text-white group-hover:border-[#14243A] transition-all duration-300">
                        <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </div>
                </button>
              </ScrollReveal>
            );
          })}
        </div>
      </section>

      {/* POPULAR ITEMS SHOWCASE */}
      {popularItems.length > 0 && (
        <section className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-8">
          <ScrollReveal direction="up">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7">
              <div>
                <p className="text-[11.5px] font-semibold tracking-[0.22em] uppercase text-[#5B6877] mb-1.5">
                  Customer Favourites
                </p>
                <h2 className="text-[26px] sm:text-[30px] font-bold tracking-[-0.02em] text-[#14243A]">
                  Popular Event Rentals
                </h2>
              </div>
              <button
                onClick={() => onNavigate('booking')}
                className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#14243A] hover:text-[#315F91] cursor-pointer btn-arrow-slide"
              >
                Build Your Event List
                <ArrowRight className="w-4 h-4 arrow-icon" />
              </button>
            </div>
          </ScrollReveal>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {popularItems.map((item, idx) => (
              <ScrollReveal key={item.id} direction="up" delay={idx * 75}>
                <button
                  onClick={() => onSelectCategory(item.categoryId)}
                  className="group w-full h-full bg-white rounded-2xl border border-[#EAE5DC] overflow-hidden flex flex-col text-left card-hover cursor-pointer"
                >
                  <div className="h-44 bg-[#FAF8F5] border-b border-[#EAE5DC]/70 overflow-hidden">
                    <ItemMedia
                      src={item.image}
                      alt={item.name}
                      categoryId={item.categoryId}
                      iconSize={40}
                      className="group-hover:scale-105 transition-transform duration-500 ease-out"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="text-[16px] font-bold text-[#14243A]">{item.name}</h3>
                      <p className="text-[12.5px] text-[#5B6877] mt-1 line-clamp-2">
                        {item.shortDesc}
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-[#F3EFE9] flex items-center justify-between">
                      <div>
                        <span className="text-[16px] font-bold text-[#14243A] tabular-nums">
                          {formatCurrency(item.dailyRate)}
                        </span>
                        <span className="text-[12px] text-[#5B6877]">
                          {' '}
                          / {UNIT_LABELS[item.unit].short} · day
                        </span>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#14243A] group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                </button>
              </ScrollReveal>
            ))}
          </div>
        </section>
      )}

      {/* ZERO-OVERSELL & DYNAMIC ADMIN BAND */}
      <section className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-8">
        <ScrollReveal direction="scale">
          <div className="w-full rounded-[28px] bg-[#14243A] text-white overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-center">
            <div className="lg:col-span-7 p-8 sm:p-12 xl:p-16 space-y-5">
              <div className="inline-flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.2em] text-amber-300/90">
                <Sparkles className="w-4 h-4" />
                Built for Real Tent Houses
              </div>
              <h2 className="text-[28px] sm:text-[36px] xl:text-[42px] font-bold tracking-[-0.025em] leading-[1.12]">
                Add Any Rental Item Once. Track Stock Across Every Branch.
              </h2>
              <p className="text-[15.5px] text-slate-300 leading-relaxed max-w-xl">
                Chairs, German tents, shamiyanas in sq.ft., round tables, chafing dishes, or
                lighting sets—admins manage the entire catalog, pricing units, maintenance
                blocks, and approvals from one clean console.
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-6 border-t border-white/10">
                {[
                  { value: `${activeCategories.length}`, label: 'Live Categories' },
                  { value: `${activeItems.length}`, label: 'Active Rental Items' },
                  { value: '100%', label: 'Admin Reviewed' },
                ].map((stat) => (
                  <div key={stat.label} className="pt-3">
                    <div className="text-[30px] font-extrabold tracking-tight tabular-nums">
                      {stat.value}
                    </div>
                    <div className="text-[12.5px] text-slate-300 mt-0.5">{stat.label}</div>
                  </div>
                ))}
                <button
                  onClick={() => onNavigate('admin')}
                  className="mt-3 sm:ml-auto inline-flex items-center gap-2 rounded-full bg-white text-[#14243A] hover:bg-[#FAF8F5] px-5 py-2.5 text-[13.5px] font-semibold cursor-pointer btn-arrow-slide"
                >
                  Try Live Catalog Manager
                  <ArrowRight className="w-4 h-4 arrow-icon" />
                </button>
              </div>
            </div>
            <div className="lg:col-span-5 h-72 lg:h-full min-h-[300px] relative overflow-hidden">
              <img
                src="/images/hero-wedding-chairs.jpg"
                alt="Formal event setup"
                className="w-full h-full object-cover object-center opacity-90"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#14243A] via-[#14243A]/20 to-transparent lg:block hidden" />
            </div>
          </div>
        </ScrollReveal>
      </section>

      {/* HOW IT WORKS */}
      <section className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-14">
        <ScrollReveal direction="up">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-9">
            <div>
              <p className="text-[11.5px] font-semibold tracking-[0.22em] uppercase text-[#5B6877] mb-1.5">
                Simple &amp; Transparent
              </p>
              <h2 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.025em] text-[#14243A]">
                How Booking Works
              </h2>
            </div>
            <button
              onClick={() => onNavigate('how-it-works')}
              className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#14243A] hover:text-[#315F91] cursor-pointer btn-arrow-slide"
            >
              Learn More
              <ArrowRight className="w-4 h-4 arrow-icon" />
            </button>
          </div>
        </ScrollReveal>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 xl:gap-6">
          {[
            {
              step: '01',
              icon: MapPin,
              title: 'Choose Branch & Dates',
              desc: 'Pick one of our 3 warehouses and choose full-day or hourly rental timing.',
            },
            {
              step: '02',
              icon: Layers,
              title: 'Mix Any Event Items',
              desc: 'Combine tents, chairs, tables, lighting, and vessels in one request.',
            },
            {
              step: '03',
              icon: ClipboardCheck,
              title: 'Submit Request',
              desc: 'Choose pickup or venue delivery separately from return collection.',
            },
            {
              step: '04',
              icon: CheckCircle2,
              title: 'Admin Approval & Setup',
              desc: 'Branch manager reviews stock and confirms your complete event hold.',
            },
          ].map((item, idx) => (
            <ScrollReveal key={item.step} direction="up" delay={idx * 90}>
              <div className="h-full bg-white rounded-2xl border border-[#EAE5DC] p-7 flex flex-col gap-3 card-hover">
                <div className="flex items-center justify-between">
                  <div className="w-11 h-11 rounded-xl bg-[#FAF8F5] border border-[#EAE5DC] flex items-center justify-center text-[#14243A]">
                    <item.icon className="w-5 h-5" />
                  </div>
                  <span className="text-[12px] font-bold tracking-wider text-[#94A3B8] tabular-nums">
                    {item.step}
                  </span>
                </div>
                <h3 className="text-[16.5px] font-bold text-[#14243A] mt-2">{item.title}</h3>
                <p className="text-[13.5px] leading-relaxed text-[#5B6877]">{item.desc}</p>
              </div>
            </ScrollReveal>
          ))}
        </div>
      </section>

      {/* LOCATIONS */}
      <section className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 pt-6 pb-8 border-t border-[#EAE5DC]">
        <ScrollReveal direction="up">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-8 pt-6">
            <div>
              <p className="text-[11.5px] font-semibold tracking-[0.22em] uppercase text-[#5B6877] mb-1.5">
                Independent Local Stock
              </p>
              <h2 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.025em] text-[#14243A]">
                Serving 3 Locations
              </h2>
            </div>
            <button
              onClick={() => onNavigate('locations')}
              className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#14243A] hover:text-[#315F91] cursor-pointer btn-arrow-slide"
            >
              View Store Details
              <ArrowRight className="w-4 h-4 arrow-icon" />
            </button>
          </div>
        </ScrollReveal>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {LOCATIONS.map((loc, idx) => (
            <ScrollReveal key={loc.id} direction="up" delay={idx * 100}>
              <div className="h-full bg-white rounded-2xl border border-[#EAE5DC] p-7 flex flex-col justify-between card-hover">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-[#315F91] bg-[#315F91]/8 px-2.5 py-1 rounded-full">
                      {loc.code} · {loc.badge}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#1F7A52]">
                      <span className="w-2 h-2 rounded-full bg-[#1F7A52]" />
                      Open
                    </span>
                  </div>
                  <h3 className="text-[22px] font-bold text-[#14243A]">{loc.name}</h3>
                  <p className="mt-2 text-[14px] text-[#5B6877] leading-relaxed">{loc.address}</p>
                  <p className="mt-2 text-[12.5px] font-medium text-[#4A5568]">{loc.hours}</p>
                </div>
                <div className="mt-6 pt-4 border-t border-[#EAE5DC] flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[12.5px] text-[#5B6877]">
                    <Truck className="w-4 h-4" />
                    Pickup &amp; Delivery
                  </div>
                  <button
                    onClick={() => onSelectLocation(loc.id)}
                    className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-[#14243A] hover:text-[#315F91] cursor-pointer btn-arrow-slide"
                  >
                    Browse Stock
                    <ArrowRight className="w-4 h-4 arrow-icon" />
                  </button>
                </div>
              </div>
            </ScrollReveal>
          ))}
        </div>
      </section>
    </div>
  );
};
