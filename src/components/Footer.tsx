import React from 'react';
import { AppView } from '../types';
import { Logo } from './Logo';
import { Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';

interface FooterProps {
  onNavigate: (view: AppView) => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  return (
    <footer className="bg-[#14243A] text-white mt-16 w-full">
      <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
        <div className="space-y-4">
          <Logo dark />
          <p className="text-[13.5px] leading-relaxed text-slate-300 max-w-xs">
            Complete tent house &amp; event rentals—tents, chairs, tables, lighting, catering
            vessels, and stage setups across Vijayawada, Guntur, and Hyderabad.
          </p>
        </div>

        <div>
          <h4 className="text-[12px] font-semibold uppercase tracking-[0.14em] text-slate-400 mb-4">
            Explore
          </h4>
          <ul className="space-y-2.5 text-[14px] text-slate-200">
            <li>
              <button onClick={() => onNavigate('booking')} className="hover:text-white cursor-pointer">
                Browse Full Catalog
              </button>
            </li>
            <li>
              <button onClick={() => onNavigate('how-it-works')} className="hover:text-white cursor-pointer">
                How It Works
              </button>
            </li>
            <li>
              <button onClick={() => onNavigate('locations')} className="hover:text-white cursor-pointer">
                Our 3 Locations
              </button>
            </li>
            <li>
              <button onClick={() => onNavigate('my-bookings')} className="hover:text-white cursor-pointer">
                My Bookings
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="text-[12px] font-semibold uppercase tracking-[0.14em] text-slate-400 mb-4">
            Contact
          </h4>
          <ul className="space-y-2.5 text-[13.5px] text-slate-300">
            <li className="flex items-center gap-2">
              <Phone className="w-4 h-4 text-slate-400 shrink-0" />
              +91 866 248 9100
            </li>
            <li className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-slate-400 shrink-0" />
              hello@mandapandmore.example
            </li>
            <li className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              Vijayawada · Guntur · Hyderabad
            </li>
          </ul>
        </div>

        <div className="space-y-4">
          <h4 className="text-[12px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Operations &amp; Catalog Admin
          </h4>
          <p className="text-[13px] text-slate-300 leading-relaxed">
            Add new rental categories, items, pricing, and stock per location—changes appear
            live on the customer storefront.
          </p>
          <button
            onClick={() => onNavigate('admin')}
            className="inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 px-4 py-2 text-[13px] font-medium text-white transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            Open Admin Portal
          </button>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[12.5px] text-slate-400">
          <span>© 2026 Mandap &amp; More Tent House Rentals. Interactive frontend demo with live catalog state.</span>
          <span>All bookings require branch approval prior to confirmation.</span>
        </div>
      </div>
    </footer>
  );
};
