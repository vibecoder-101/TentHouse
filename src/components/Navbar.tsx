import { useBusiness } from '../business';
import React, { useState, useRef, useEffect } from 'react';
import { ArrowRight, ChevronDown, Menu, User, X } from 'lucide-react';
import { AppView, RentalCategory } from '../types';
import { Logo } from './Logo';
import { ItemMedia } from './ItemMedia';

interface NavbarProps {
  activeView: AppView;
  categories: RentalCategory[];
  onNavigate: (view: AppView) => void;
  onSelectCategory: (categoryId: string) => void;
  pendingCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeView,
  categories,
  onNavigate,
  onSelectCategory,
  pendingCount,
}) => {
  const { profile, canManage, authRequired } = useBusiness();
  const showStaffPortal = Boolean(canManage || authRequired);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const activeCategories = categories.filter((c) => c.active);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDropdownOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, []);

  return (
    <header className="sticky top-0 z-40 bg-[#fffdf8] border-b border-[#EAE5DC]">
      <div className="frame h-[68px] lg:h-[82px] flex items-center justify-between gap-4">
        <button
          onClick={() => { setMobileOpen(false); onNavigate('home'); }}
          className="cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#173E34] rounded-lg"
          aria-label={profile.name + ' Home'}
        >
          <Logo />
        </button>

        {/* Desktop Nav */}
        <nav className="hidden lg:flex items-center gap-6 xl:gap-9 text-[16px] font-medium text-[#173E34]">
          <div className="relative" ref={dropdownRef}>
            <button
              aria-expanded={dropdownOpen} onClick={() => setDropdownOpen((v) => !v)}
              className="inline-flex items-center gap-1 hover:text-[#356B55] transition-colors cursor-pointer py-2"
            >
              Rentals
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${
                  dropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {dropdownOpen && (
              <div className="absolute left-0 top-full mt-2 w-80 bg-white rounded-2xl border border-[#EAE5DC] shadow-2xl p-2 z-50 max-h-[420px] overflow-y-auto">
                {activeCategories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => {
                      setDropdownOpen(false);
                      onSelectCategory(cat.id);
                    }}
                    className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[#FBF9F4] transition-colors text-left cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-lg overflow-hidden bg-[#F5F4F0] border border-[#EAE5DC] shrink-0">
                      <ItemMedia
                        src={cat.image}
                        alt={cat.name}
                        categoryId={cat.id}
                        iconSize={18}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[#173E34]">
                        {cat.name}
                      </div>
                      <div className="text-[12px] text-[#5B6A62] truncate">
                        {cat.shortDesc}
                      </div>
                    </div>
                  </button>
                ))}
                <div className="border-t border-[#EAE5DC] mt-1.5 pt-1.5">
                  <button
                    onClick={() => {
                      setDropdownOpen(false);
                      onNavigate('booking');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-semibold text-[#173E34] hover:bg-[#FBF9F4] cursor-pointer btn-arrow-slide"
                  >
                    Browse the full catalog
                    <ArrowRight className="w-4 h-4 arrow-icon" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => onNavigate('how-it-works')}
            className={`hover:text-[#356B55] transition-colors cursor-pointer ${
              activeView === 'how-it-works' ? 'nav-here' : ''
            }`}
          >
            How it works
          </button>
          <button
            onClick={() => onNavigate('locations')}
            className={`hover:text-[#356B55] transition-colors cursor-pointer ${
              activeView === 'locations' ? 'nav-here' : ''
            }`}
          >
            Locations
          </button>
          <button
            onClick={() => onNavigate('about')}
            className={`hover:text-[#356B55] transition-colors cursor-pointer ${
              activeView === 'about' ? 'nav-here' : ''
            }`}
          >
            About
          </button>
        </nav>

        {/* Right Actions */}
        <div className="hidden sm:flex items-center gap-3">
          <button
            onClick={() => onNavigate('my-bookings')}
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2.5 text-[15px] font-medium transition-all cursor-pointer ${
              activeView === 'my-bookings'
                ? 'bg-[#173E34]/7 text-[#173E34]'
                : 'text-[#173E34] hover:bg-[#173E34]/5'
            }`}
          >
            <User className="w-4 h-4" />
            My bookings
            {pendingCount > 0 && (
              <span className="ml-0.5 inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-100 text-amber-800 text-[12px] font-semibold tabular-nums">
                {pendingCount}
              </span>
            )}
          </button>
          <button
            onClick={() => onNavigate('booking')}
            className="inline-flex items-center gap-2 rounded-full bg-[#173E34] hover:bg-[#235945] text-white px-5 py-3 text-[15px] font-semibold transition-all shadow-sm hover:shadow-md cursor-pointer btn-arrow-slide"
          >
            Book now
            <ArrowRight className="w-4 h-4 arrow-icon" />
          </button>
        </div>

        <button
          onClick={() => setMobileOpen((v) => !v)}
          className="lg:hidden p-2 rounded-xl border border-[#EAE5DC] bg-white text-[#173E34] cursor-pointer"
          aria-expanded={mobileOpen} aria-label="Toggle menu"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="lg:hidden bg-white border-t border-[#EAE5DC] px-6 py-4 space-y-2 shadow-lg">
          {[
            { label: 'Home', view: 'home' as AppView },
            { label: 'Browse rentals', view: 'booking' as AppView },
            { label: 'How it works', view: 'how-it-works' as AppView },
            { label: 'Locations', view: 'locations' as AppView },
            { label: 'About', view: 'about' as AppView },
            { label: 'My bookings', view: 'my-bookings' as AppView },
            ...(showStaffPortal ? [{ label: 'Staff portal', view: 'admin' as AppView }] : []),
          ].map((item) => (
            <button
              key={item.view}
              onClick={() => {
                setMobileOpen(false);
                onNavigate(item.view);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-[15px] font-medium cursor-pointer ${
                activeView === item.view
                  ? 'bg-[#FBF9F4] text-[#173E34] font-semibold'
                  : 'text-[#45544C] hover:bg-[#FBF9F4]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
};
