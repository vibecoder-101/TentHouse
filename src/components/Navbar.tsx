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
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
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
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      setScrollProgress(docHeight > 0 ? Math.min(100, (y / docHeight) * 100) : 0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [activeView]);

  return (
    <header
      className={`sticky top-0 z-40 transition-all duration-300 ${
        scrolled
          ? 'bg-white/92 backdrop-blur-lg border-b border-[#EAE5DC] shadow-[0_6px_24px_-14px_rgba(20,36,58,0.12)]'
          : 'bg-[#FAF8F5]/95 backdrop-blur-md border-b border-[#EAE5DC]/70'
      }`}
    >
      <div
        className="absolute top-0 left-0 h-[2.5px] bg-gradient-to-r from-[#14243A] via-[#315F91] to-[#0F766E] transition-[width] duration-150 ease-out"
        style={{ width: `${scrollProgress}%` }}
        aria-hidden="true"
      />

      <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-16 2xl:px-24 h-[74px] flex items-center justify-between gap-4">
        <button
          onClick={() => onNavigate('home')}
          className="cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14243A] rounded-lg"
          aria-label="Mandap & More Home"
        >
          <Logo />
        </button>

        {/* Desktop Nav */}
        <nav className="hidden lg:flex items-center gap-9 text-[14.5px] font-medium text-[#14243A]">
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setDropdownOpen((v) => !v)}
              className="inline-flex items-center gap-1 hover:text-[#315F91] transition-colors cursor-pointer py-2"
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
                    className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[#FAF8F5] transition-colors text-left cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-lg overflow-hidden bg-[#FAF8F5] border border-[#EAE5DC] shrink-0">
                      <ItemMedia
                        src={cat.image}
                        alt={cat.name}
                        categoryId={cat.id}
                        iconSize={18}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#14243A]">
                        {cat.name}
                      </div>
                      <div className="text-[12px] text-[#5B6877] truncate">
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
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-semibold text-[#14243A] hover:bg-[#FAF8F5] cursor-pointer btn-arrow-slide"
                  >
                    Browse Full Catalog
                    <ArrowRight className="w-4 h-4 arrow-icon" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => onNavigate('how-it-works')}
            className={`hover:text-[#315F91] transition-colors cursor-pointer ${
              activeView === 'how-it-works' ? 'text-[#315F91] font-semibold' : ''
            }`}
          >
            How it Works
          </button>
          <button
            onClick={() => onNavigate('locations')}
            className={`hover:text-[#315F91] transition-colors cursor-pointer ${
              activeView === 'locations' ? 'text-[#315F91] font-semibold' : ''
            }`}
          >
            Locations
          </button>
          <button
            onClick={() => onNavigate('about')}
            className={`hover:text-[#315F91] transition-colors cursor-pointer ${
              activeView === 'about' ? 'text-[#315F91] font-semibold' : ''
            }`}
          >
            About
          </button>
        </nav>

        {/* Right Actions */}
        <div className="hidden sm:flex items-center gap-3">
          <button
            onClick={() => onNavigate('my-bookings')}
            className={`inline-flex items-center gap-2 rounded-full border px-4.5 py-2 text-[13.5px] font-medium transition-all cursor-pointer ${
              activeView === 'my-bookings'
                ? 'border-[#14243A] bg-[#14243A]/5 text-[#14243A]'
                : 'border-[#CFC9BE] bg-white/90 text-[#14243A] hover:border-[#14243A] hover:shadow-xs'
            }`}
          >
            <User className="w-4 h-4" />
            My Bookings
            {pendingCount > 0 && (
              <span className="ml-0.5 inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold tabular-nums">
                {pendingCount}
              </span>
            )}
          </button>
          <button
            onClick={() => onNavigate('booking')}
            className="inline-flex items-center gap-2 rounded-full bg-[#14243A] hover:bg-[#1D3553] text-white px-5.5 py-2.5 text-[13.5px] font-semibold transition-all shadow-sm hover:shadow-md cursor-pointer btn-arrow-slide"
          >
            Book Now
            <ArrowRight className="w-4 h-4 arrow-icon" />
          </button>
        </div>

        <button
          onClick={() => setMobileOpen((v) => !v)}
          className="lg:hidden p-2 rounded-xl border border-[#EAE5DC] bg-white text-[#14243A] cursor-pointer"
          aria-label="Toggle menu"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="lg:hidden bg-white border-t border-[#EAE5DC] px-6 py-4 space-y-2 shadow-lg">
          {[
            { label: 'Home', view: 'home' as AppView },
            { label: 'Browse Rentals', view: 'booking' as AppView },
            { label: 'How it Works', view: 'how-it-works' as AppView },
            { label: 'Locations', view: 'locations' as AppView },
            { label: 'About', view: 'about' as AppView },
            { label: 'My Bookings', view: 'my-bookings' as AppView },
            { label: 'Admin Console (Manage Items)', view: 'admin' as AppView },
          ].map((item) => (
            <button
              key={item.view}
              onClick={() => {
                setMobileOpen(false);
                onNavigate(item.view);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-[14.5px] font-medium cursor-pointer ${
                activeView === item.view
                  ? 'bg-[#FAF8F5] text-[#14243A] font-semibold'
                  : 'text-[#4A5568] hover:bg-[#FAF8F5]'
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
