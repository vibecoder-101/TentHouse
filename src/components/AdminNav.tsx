import { useState } from 'react';
import { ArrowLeft, KeyRound, LogOut, Menu, X } from 'lucide-react';
import type { AdminTab } from '../types';
import { Sheet } from './Sheet';

export interface AdminNavItem {
  id: AdminTab;
  label: string;
  /** Used where the full label does not fit: the phone header and tab bar. */
  short?: string;
  icon: React.ElementType;
  badge?: number;
}

/** The daily jobs, one tap away. Everything else is under More. */
const PRIMARY: AdminTab[] = ['dashboard', 'bookings', 'inventory', 'catalog'];

export function AdminNav({ items, tab, onOpen, account, connection, onChangePassword, onSignOut, onExit }: {
  items: AdminNavItem[];
  tab: AdminTab;
  onOpen: (tab: AdminTab) => void;
  account: { name: string; detail: string };
  connection: string;
  onChangePassword?: () => void;
  onSignOut?: () => void;
  onExit: () => void;
}) {
  const [more, setMore] = useState(false);
  const primary = PRIMARY.flatMap((id) => items.find((item) => item.id === id) ?? []);
  const rest = items.filter((item) => !PRIMARY.includes(item.id));
  const restActive = rest.some((item) => item.id === tab);
  const attention = rest.some((item) => item.badge);
  const choose = (action: () => void) => {
    setMore(false);
    action();
  };

  return (
    <>
      <nav className="tabbar" aria-label="Staff portal">
        {primary.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`admin-tab-${item.id}`}
            aria-current={tab === item.id ? 'page' : undefined}
            onClick={() => onOpen(item.id)}
          >
            <span className="tabbar-icon">
              <item.icon size={21} />
              {/* The catalog badge is a total, not something waiting for attention. */}
              {!!item.badge && item.id !== 'catalog' && <b>{item.badge > 99 ? '99+' : item.badge}</b>}
            </span>
            {item.short || item.label}
          </button>
        ))}
        <button
          type="button"
          data-testid="admin-tab-more"
          aria-haspopup="dialog"
          aria-current={restActive ? 'page' : undefined}
          onClick={() => setMore(true)}
        >
          <span className="tabbar-icon">
            <Menu size={21} />
            {attention && <i />}
          </span>
          More
        </button>
      </nav>

      {more && (
        <Sheet dismissable onClose={() => setMore(false)} aria-label="More sections" data-testid="admin-more-sheet">
          <div className="more">
            <header>
              <div className="min-w-0">
                <strong>{account.name}</strong>
                <span>{account.detail}</span>
              </div>
              <button type="button" aria-label="Close menu" onClick={() => setMore(false)}>
                <X size={20} />
              </button>
            </header>
            <div className="more-grid">
              {rest.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`admin-more-${item.id}`}
                  aria-current={tab === item.id ? 'page' : undefined}
                  onClick={() => choose(() => onOpen(item.id))}
                >
                  <item.icon size={20} />
                  {item.short || item.label}
                  {!!item.badge && <b>{item.badge}</b>}
                </button>
              ))}
            </div>
            <div className="more-list">
              <button type="button" onClick={() => choose(onExit)}>
                <ArrowLeft size={18} /> Back to website
              </button>
              {onChangePassword && (
                <button type="button" onClick={() => choose(onChangePassword)}>
                  <KeyRound size={18} /> Change password
                </button>
              )}
              {onSignOut && (
                <button type="button" className="danger" onClick={() => choose(onSignOut)}>
                  <LogOut size={18} /> Sign out
                </button>
              )}
            </div>
            <p>{connection}</p>
          </div>
        </Sheet>
      )}
    </>
  );
}
