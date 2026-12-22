import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { LOCATIONS } from '../data/mockData';
import { LocationInventoryRecord, RentalCategory, RentalItem } from '../types';

interface LocationsViewProps {
  inventory: LocationInventoryRecord[];
  categories: RentalCategory[];
  items: RentalItem[];
  onSelectLocation: (locationId: string) => void;
}

export const LocationsView: React.FC<LocationsViewProps> = ({
  inventory,
  categories,
  items,
  onSelectLocation,
}) => (
  <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-12 space-y-10">
    <div>
      <p className="text-[11.5px] font-semibold tracking-[0.2em] uppercase text-[#5B6877] mb-1.5">
        Independent Warehouses
      </p>
      <h1 className="text-[32px] sm:text-[38px] font-bold tracking-tight text-[#14243A]">
        Our 3 Rental Locations
      </h1>
      <p className="mt-2 text-[15.5px] text-[#5B6877] max-w-2xl">
        Each branch maintains its own independent inventory of tents, chairs, tables,
        lighting, vessels, and stage equipment.
      </p>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {LOCATIONS.map((loc) => {
        const activeItemsCount = items.filter((i) => i.active).length;
        const activeCatsCount = categories.filter((c) => c.active).length;
        const hasStock = inventory.some((r) => r.locationId === loc.id && r.onHandQty > 0);
        return (
          <div
            key={loc.id}
            className="bg-white rounded-[22px] border border-[#EAE5DC] p-7 flex flex-col justify-between card-hover"
          >
            <div>
              <div className="flex items-center justify-between mb-4">
                <span className="px-3 py-1 rounded-full bg-[#315F91]/10 text-[#315F91] text-[12px] font-semibold uppercase tracking-wider">
                  {loc.code} · {loc.badge}
                </span>
                <span className="text-[12.5px] font-semibold text-[#1F7A52] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#1F7A52]" />
                  {hasStock ? 'Active' : 'Setup'}
                </span>
              </div>
              <h2 className="text-[24px] font-bold text-[#14243A]">{loc.name}</h2>
              <div className="mt-4 space-y-2.5 text-[13.5px] text-[#4A5568]">
                <p className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-[#5B6877] shrink-0 mt-0.5" />
                  {loc.address}
                </p>
                <p className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-[#5B6877] shrink-0" />
                  {loc.hours}
                </p>
                <p className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-[#5B6877] shrink-0" />
                  {loc.phone}
                </p>
                <p className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-[#5B6877] shrink-0" />
                  {loc.email}
                </p>
              </div>
              <div className="mt-5 pt-4 border-t border-[#F3EFE9] flex items-center justify-between text-[13px]">
                <span className="text-[#5B6877]">Active Categories</span>
                <span className="font-bold text-[#14243A] tabular-nums">{activeCatsCount}</span>
              </div>
              <div className="mt-2 flex items-center justify-between text-[13px]">
                <span className="text-[#5B6877]">Available Catalog Items</span>
                <span className="font-bold text-[#14243A] tabular-nums">{activeItemsCount}</span>
              </div>
            </div>

            <button
              onClick={() => onSelectLocation(loc.id)}
              className="mt-6 w-full h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#14243A] hover:bg-[#1D3553] text-white text-[14px] font-semibold cursor-pointer"
            >
              Browse {loc.name} Stock
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  </div>
);

export const HowItWorksView: React.FC<{ onBookNow: () => void }> = ({ onBookNow }) => (
  <div className="w-full max-w-[1280px] mx-auto px-6 sm:px-10 lg:px-14 py-14 space-y-12">
    <div className="text-center">
      <p className="text-[11.5px] font-semibold tracking-[0.2em] uppercase text-[#5B6877] mb-2">
        Reliable Process
      </p>
      <h1 className="text-[32px] sm:text-[40px] font-bold tracking-tight text-[#14243A]">
        How Mandap &amp; More Works
      </h1>
      <p className="mt-3 text-[16px] text-[#5B6877] max-w-xl mx-auto">
        Every event booking follows an inventory-protected workflow with dedicated branch
        approval so nothing you need for your celebration is oversold.
      </p>
    </div>

    <div className="space-y-4">
      {[
        {
          n: '01',
          title: 'Choose one branch & rental mode',
          body: 'Select Vijayawada, Guntur, or Hyderabad. Pick either Full Day (inclusive calendar dates) or By the Hour (exact start and end times).',
          icon: MapPin,
        },
        {
          n: '02',
          title: 'Mix any tent house items in one request',
          body: 'Combine tents, shamiyanas (sq.ft.), chairs, round tables, lighting sets, cooking vessels, and stage backdrops—availability is checked per item and unit.',
          icon: CheckCircle2,
        },
        {
          n: '03',
          title: 'Separate outbound & return options',
          body: 'Pick venue delivery & setup or warehouse pickup, and choose shop collection or customer return independently.',
          icon: Truck,
        },
        {
          n: '04',
          title: 'Admin approval confirms your reservation',
          body: 'Submitting creates a temporary hold marked Awaiting Approval. Our branch manager reviews and confirms (or sends a revised offer if stock shifts).',
          icon: ShieldCheck,
        },
      ].map((step) => (
        <div
          key={step.n}
          className="bg-white rounded-2xl border border-[#EAE5DC] p-6 flex items-start gap-5"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#FAF8F5] border border-[#EAE5DC] flex items-center justify-center shrink-0 text-[#14243A]">
            <step.icon className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11.5px] font-bold tracking-widest text-[#315F91] uppercase">
              Step {step.n}
            </span>
            <h2 className="text-[19px] font-bold text-[#14243A] mt-0.5">{step.title}</h2>
            <p className="text-[14.5px] text-[#5B6877] mt-1.5 leading-relaxed">{step.body}</p>
          </div>
        </div>
      ))}
    </div>

    <div className="text-center">
      <button
        onClick={onBookNow}
        className="inline-flex items-center gap-2 rounded-full bg-[#14243A] hover:bg-[#1D3553] text-white px-7 py-3.5 text-[15px] font-semibold cursor-pointer shadow-sm"
      >
        Start a Rental Request
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  </div>
);

export const AboutView: React.FC<{ onBookNow: () => void; categoryCount: number; itemCount: number }> = ({
  onBookNow,
  categoryCount,
  itemCount,
}) => (
  <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-14 space-y-12">
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
      <div>
        <p className="text-[11.5px] font-semibold tracking-[0.2em] uppercase text-[#5B6877] mb-2">
          About Mandap &amp; More
        </p>
        <h1 className="text-[32px] sm:text-[38px] font-bold tracking-tight text-[#14243A] leading-tight">
          Complete Tent House Equipment, Managed with Precision
        </h1>
        <p className="mt-4 text-[15.5px] leading-relaxed text-[#4A5568]">
          From waterproof German tents and shamiyanas to banquet chairs, buffet linens,
          catering vessels, lighting, and floral stages—our admin-configurable platform lets
          us expand our catalog as our warehouse grows, while keeping every branch&apos;s stock
          accurate.
        </p>
        <div className="mt-6 grid grid-cols-3 gap-4">
          {[
            { num: '3', label: 'Active Warehouses' },
            { num: `${categoryCount}`, label: 'Rental Categories' },
            { num: `${itemCount}`, label: 'Active Items' },
          ].map((s) => (
            <div key={s.label} className="bg-white rounded-2xl border border-[#EAE5DC] p-4">
              <div className="text-[26px] font-extrabold text-[#14243A] tabular-nums">
                {s.num}
              </div>
              <div className="text-[12px] text-[#5B6877] mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>
        <button
          onClick={onBookNow}
          className="mt-7 inline-flex items-center gap-2 rounded-full bg-[#14243A] hover:bg-[#1D3553] text-white px-6 py-3 text-[14px] font-semibold cursor-pointer"
        >
          Browse Full Catalog
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
      <div className="rounded-[24px] overflow-hidden border border-[#EAE5DC] shadow-md aspect-[4/3]">
        <img
          src="/images/hero-wedding-chairs.jpg"
          alt="Tent house wedding setup"
          className="w-full h-full object-cover"
        />
      </div>
    </div>
  </div>
);
