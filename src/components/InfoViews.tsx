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
  <div className="frame py-12 space-y-10">
    <div>
      <h1 className="text-[34px] sm:text-[46px] font-semibold tracking-tight text-[#173E34]">
        Our rental locations
      </h1>
      <p className="mt-2 text-[16px] text-[#5B6A62] max-w-2xl">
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
                <span className="px-3 py-1 rounded-full bg-[#356B55]/10 text-[#356B55] text-[12px] font-semibold ">
                  {loc.badge}
                </span>
                <span className="text-[13px] font-semibold text-[#1F7A52] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#1F7A52]" />
                  {hasStock ? 'Active' : 'Setup'}
                </span>
              </div>
              <h2 className="text-[24px] font-semibold text-[#173E34]">{loc.name}</h2>
              <div className="mt-4 space-y-2.5 text-[14px] text-[#45544C]">
                <p className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-[#5B6A62] shrink-0 mt-0.5" />
                  {loc.address}
                </p>
                <p className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-[#5B6A62] shrink-0" />
                  {loc.hours}
                </p>
                <p className="flex items-center gap-2.5">
                  <Truck className="w-4 h-4 text-[#5B6A62] shrink-0" />
                  {[loc.supportsPickup && 'Pickup', loc.supportsDelivery && 'delivery'].filter(Boolean).join(' and ').replace(/^d/, 'D')}
                </p>
                <p className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-[#5B6A62] shrink-0" />
                  <a href={'tel:' + loc.phone}>{loc.phone}</a>
                </p>
                <p className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-[#5B6A62] shrink-0" />
                  <a href={'mailto:' + loc.email}>{loc.email}</a>
                </p>
              </div>
              <div className="mt-5 pt-4 border-t border-[#F3EFE9] flex items-center justify-between text-[13px]">
                <span className="text-[#5B6A62]">Rental categories</span>
                <span className="font-semibold text-[#173E34] tabular-nums">{activeCatsCount}</span>
              </div>
              <div className="mt-2 flex items-center justify-between text-[13px]">
                <span className="text-[#5B6A62]">Items in stock</span>
                <span className="font-semibold text-[#173E34] tabular-nums">{activeItemsCount}</span>
              </div>
            </div>

            <button
              onClick={() => onSelectLocation(loc.id)}
              className="mt-6 w-full h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#173E34] hover:bg-[#235945] text-white text-[14px] font-semibold cursor-pointer"
            >
              Browse {loc.name} stock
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
      <h1 className="text-[34px] sm:text-[46px] font-semibold tracking-tight text-[#173E34]">
        How {profile.name} works
      </h1>
      <p className="mt-3 text-[16px] text-[#5B6A62] max-w-xl mx-auto">
        {profile.approvalNote}
      </p>
    </div>

    <ol className="max-w-[760px] mx-auto">
      {profile.steps.map((step, index) => {
        const Icon = [MapPin, CheckCircle2, Truck, ShieldCheck][index] || CheckCircle2;
        const last = index === profile.steps.length - 1;
        return (
          <li data-reveal="page" key={index} className="flex gap-5 sm:gap-8">
            <div className="flex flex-col items-center">
              <span className="size-14 rounded-full bg-[#173E34] text-[#FFE2AB] grid place-items-center shrink-0">
                <Icon className="w-6 h-6" />
              </span>
              {!last && <span className="w-0.5 flex-1 bg-[#173E34]/15 my-2" />}
            </div>
            <div className={last ? 'pt-2' : 'pt-2 pb-12'}>
              <h2 className="text-[21px] sm:text-[23px] font-semibold text-[#173E34]">{index + 1}. {step.title}</h2>
              <p className="text-[16px] sm:text-[17px] text-[#45544C] mt-2 leading-relaxed max-w-[56ch]">{step.body}</p>
            </div>
          </li>
        );
      })}
    </ol>

    <div className="text-center">
      <button
        onClick={onBookNow}
        className="inline-flex items-center gap-2 rounded-full bg-[#173E34] hover:bg-[#235945] text-white px-7 py-3.5 text-[15px] font-semibold cursor-pointer shadow-sm"
      >
        Start a rental request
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
  <div className="frame py-14 space-y-12">
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
      <div>
        <h1 className="text-[34px] sm:text-[46px] font-semibold tracking-tight text-[#173E34] leading-tight">
          {profile.aboutTitle}
        </h1>
        <p className="mt-4 text-[16px] leading-relaxed text-[#45544C]">
          {profile.aboutBody}
        </p>
        <div className="mt-6 grid grid-cols-3 gap-4">
          {[
            { num: LOCATIONS.length, label: 'Branches' },
            { num: `${categoryCount}`, label: 'Rental categories' },
            { num: `${itemCount}`, label: 'Items to rent' },
          ].map((s) => (
            <div data-reveal="page" key={s.label} className="bg-white rounded-2xl border border-[#EAE5DC] p-4">
              <div className="text-[26px] font-semibold text-[#173E34] tabular-nums">
                {s.num}
              </div>
              <div className="text-[12px] text-[#5B6A62] mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>
        <button
          onClick={onBookNow}
          className="mt-7 inline-flex items-center gap-2 rounded-full bg-[#173E34] hover:bg-[#235945] text-white px-6 py-3 text-[14px] font-semibold cursor-pointer"
        >
          Browse the catalog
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
