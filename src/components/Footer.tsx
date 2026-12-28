import { useBusiness } from '../business';
import React from 'react';
import { AppView } from '../types';
import { Logo } from './Logo';
import { Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';

interface FooterProps {
  onNavigate: (view: AppView) => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  const { profile, locations, canManage, authRequired } = useBusiness();
  const showStaffPortal = Boolean(canManage || authRequired);
  return (
    <footer data-reveal="page" className="bg-[#173E34] text-white mt-[clamp(64px,7vw,112px)] w-full">
      <div className="frame py-16 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1.2fr_1.2fr] gap-10">
        <div className="space-y-4">
          <Logo dark />
          <p className="text-[15px] leading-relaxed text-[#D5E0DA] max-w-xs">
            {profile.footer}
          </p>
        </div>

        <div>
          <h4 className="text-[16px] font-semibold text-white mb-4">
            Explore
          </h4>
          <ul className="space-y-2.5 text-[15px] text-[#D5E0DA]">
            <li>
              <button onClick={() => onNavigate('booking')} className="hover:text-white cursor-pointer">
                Browse the catalog
              </button>
            </li>
            <li>
              <button onClick={() => onNavigate('how-it-works')} className="hover:text-white cursor-pointer">
                How it works
              </button>
            </li>
            <li>
              <button onClick={() => onNavigate('locations')} className="hover:text-white cursor-pointer">
                Our locations
              </button>
            </li>
            <li>
              <button onClick={() => onNavigate('about')} className="hover:text-white cursor-pointer">
                About
              </button>
            </li>
            <li>
              <button onClick={() => onNavigate('my-bookings')} className="hover:text-white cursor-pointer">
                My bookings
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="text-[16px] font-semibold text-white mb-4">
            Contact
          </h4>
          <ul className="space-y-2.5 text-[15px] text-[#D5E0DA]">
            <li className="flex items-center gap-2">
              <Phone className="w-4 h-4 text-[#B9CBC2] shrink-0" />
              <a href={'tel:' + profile.phone}>{profile.phone}</a>
            </li>
            <li className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#B9CBC2] shrink-0" />
              <a href={'mailto:' + profile.email}>{profile.email}</a>
            </li>
            <li className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-[#B9CBC2] shrink-0 mt-0.5" />
              {[...new Set(locations.map(l => l.city))].join(' \u00b7 ')}
            </li>
          </ul>
        </div>

        <div className="space-y-4">
          <h4 className="text-[16px] font-semibold text-white">
            Rental services
          </h4>
          <p className="text-[15px] text-[#D5E0DA] leading-relaxed">
            {profile.deliveryNote}
          </p>
          {showStaffPortal && <button
            onClick={() => onNavigate('admin')}
            data-testid="footer-staff-portal-btn"
            className="inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 px-4 py-2 text-[15px] font-medium text-white transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            Staff portal
          </button>}
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="frame py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[15px] text-[#B9CBC2]">
          <span>© {new Date().getFullYear()} {profile.name}</span>
          <span>{profile.approvalNote}</span>
        </div>
      </div>
    </footer>
  );
};
