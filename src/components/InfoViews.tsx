import { useBusiness } from '../business';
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
}) => {
  const { profile, locations: LOCATIONS } = useBusiness();
  return (
  <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-12 space-y-10">
    <div>
      <p className="text-[11.5px] font-semibold tracking-[0.2em] uppercase text-[#5B6877] mb-1.5">
        Independent Warehouses
      </p>
      <h1 className="text-[32px] sm:text-[38px] font-bold tracking-tight text-[#173E34]">
        Our rental locations
      </h1>
      <p className="mt-2 text-[15.5px] text-[#5B6877] max-w-2xl">
        Choose a branch to see its rental stock and check availability for your dates.
      </p>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {LOCATIONS.map((loc) => {
        const stocked = inventory.filter(r => r.locationId === loc.id && r.onHandQty > 0);
        const activeItemsCount = stocked.length;
        const activeCatsCount = new Set(stocked.map(r => items.find(i => i.id === r.itemId)?.categoryId)).size;
        const hasStock = stocked.length > 0;
        return (
          <div
            data-reveal="page" key={loc.id}
            className="bg-white rounded-[22px] border border-[#EAE5DC] p-7 flex flex-col justify-between card-hover"
          >
            <div>
              <div className="flex items-center justify-between mb-4">
                <span className="px-3 py-1 rounded-full bg-[#356B55]/10 text-[#356B55] text-[12px] font-semibold uppercase tracking-wider">
                  {loc.code} · {loc.badge}
                </span>
                <span className="text-[12.5px] font-semibold text-[#1F7A52] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#1F7A52]" />
                  {hasStock ? 'Active' : 'Setup'}
                </span>
              </div>
              <h2 className="text-[24px] font-bold text-[#173E34]">{loc.name}</h2>
              <div className="mt-4 space-y-2.5 text-[13.5px] text-[#4A5568]">
                <p className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-[#5B6877] shrink-0 mt-0.5" />
                  {loc.address}
                </p>
                <p className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-[#5B6877] shrink-0" />
                  {loc.hours} &middot; {[loc.supportsPickup && 'Pickup', loc.supportsDelivery && 'Delivery'].filter(Boolean).join(' & ')}
                </p>
                <p className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-[#5B6877] shrink-0" />
                  <a href={'tel:' + loc.phone}>{loc.phone}</a>
                </p>
                <p className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-[#5B6877] shrink-0" />
                  <a href={'mailto:' + loc.email}>{loc.email}</a>
                </p>
              </div>
              <div className="mt-5 pt-4 border-t border-[#F3EFE9] flex items-center justify-between text-[13px]">
                <span className="text-[#5B6877]">Active Categories</span>
                <span className="font-bold text-[#173E34] tabular-nums">{activeCatsCount}</span>
              </div>
              <div className="mt-2 flex items-center justify-between text-[13px]">
                <span className="text-[#5B6877]">Available Catalog Items</span>
                <span className="font-bold text-[#173E34] tabular-nums">{activeItemsCount}</span>
              </div>
            </div>

            <button
              onClick={() => onSelectLocation(loc.id)}
              className="mt-6 w-full h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold cursor-pointer"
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
};

export const HowItWorksView: React.FC<{ onBookNow: () => void }> = ({ onBookNow }) => {
  const { profile, locations: LOCATIONS } = useBusiness();
  return (
  <div className="w-full max-w-[1280px] mx-auto px-6 sm:px-10 lg:px-14 py-14 space-y-12">
    <div className="text-center">
      <p className="text-[11.5px] font-semibold tracking-[0.2em] uppercase text-[#5B6877] mb-2">
        Reliable Process
      </p>
      <h1 className="text-[32px] sm:text-[40px] font-bold tracking-tight text-[#173E34]">
        How {profile.name} Works
      </h1>
      <p className="mt-3 text-[16px] text-[#5B6877] max-w-xl mx-auto">
        {profile.approvalNote}
      </p>
    </div>

    <div className="space-y-4">
      {profile.steps.map((step, index) => {
        const Icon = [MapPin, CheckCircle2, Truck, ShieldCheck][index] || CheckCircle2;
        return (
        <div
          data-reveal="page" key={index}
          className="bg-white rounded-2xl border border-[#EAE5DC] p-6 flex items-start gap-5"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#FBF9F4] border border-[#EAE5DC] flex items-center justify-center shrink-0 text-[#173E34]">
            <Icon className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11.5px] font-bold tracking-widest text-[#356B55] uppercase">
              Step {index + 1}
            </span>
            <h2 className="text-[19px] font-bold text-[#173E34] mt-0.5">{step.title}</h2>
            <p className="text-[14.5px] text-[#5B6877] mt-1.5 leading-relaxed">{step.body}</p>
          </div>
        </div>
      ); })}
    </div>

    <div className="text-center">
      <button
        onClick={onBookNow}
        className="inline-flex items-center gap-2 rounded-full bg-[#173E34] hover:bg-[#235945] text-white px-7 py-3.5 text-[15px] font-semibold cursor-pointer shadow-sm"
      >
        Start a Rental Request
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  </div>
);
};

export const AboutView: React.FC<{ onBookNow: () => void; categoryCount: number; itemCount: number }> = ({
  onBookNow,
  categoryCount,
  itemCount,
}) => {
  const { profile, locations: LOCATIONS } = useBusiness();
  return (
  <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-14 space-y-12">
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
      <div>
        <p className="text-[11.5px] font-semibold tracking-[0.2em] uppercase text-[#5B6877] mb-2">
          About {profile.name}
        </p>
        <h1 className="text-[32px] sm:text-[38px] font-bold tracking-tight text-[#173E34] leading-tight">
          {profile.aboutTitle}
        </h1>
        <p className="mt-4 text-[15.5px] leading-relaxed text-[#4A5568]">
          {profile.aboutBody}
        </p>
        <div className="mt-6 grid grid-cols-3 gap-4">
          {[
            { num: LOCATIONS.length, label: 'Active Warehouses' },
            { num: `${categoryCount}`, label: 'Rental Categories' },
            { num: `${itemCount}`, label: 'Active Items' },
          ].map((s) => (
            <div data-reveal="page" key={s.label} className="bg-white rounded-2xl border border-[#EAE5DC] p-4">
              <div className="text-[26px] font-extrabold text-[#173E34] tabular-nums">
                {s.num}
              </div>
              <div className="text-[12px] text-[#5B6877] mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>
        <button
          onClick={onBookNow}
          className="mt-7 inline-flex items-center gap-2 rounded-full bg-[#173E34] hover:bg-[#235945] text-white px-6 py-3 text-[14px] font-semibold cursor-pointer"
        >
          Browse Full Catalog
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
      <div data-reveal="page" className="rounded-[24px] overflow-hidden border border-[#EAE5DC] shadow-md aspect-[4/3]">
        <img
          src={profile.aboutPhoto}
          alt="Tent house rental equipment"
          className="w-full h-full object-cover"
        />
      </div>
    </div>
  </div>
);
};
