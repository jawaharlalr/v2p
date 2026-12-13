import React from 'react';
import { NavLink } from 'react-router-dom';
import { Home, FileUp, Package, User } from 'lucide-react';

export default function MobileBottomNav() {
  const items = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/quote', label: 'Quote', icon: FileUp, highlight: true },
    { to: '/orders', label: 'Orders', icon: Package },
    { to: '/login', label: 'Account', icon: User },
  ];

  return (
    <nav
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/90 backdrop-blur-md px-2 pb-[env(safe-area-inset-bottom)]"
      aria-label="Mobile Bottom Navigation"
    >
      <div className="mx-auto grid max-w-md grid-cols-4 gap-1 py-1.5">
        {items.map(({ to, label, icon: Icon, end, highlight }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-semibold transition-colors ${
                isActive
                  ? 'text-orange-700 bg-orange-50'
                  : highlight
                  ? 'text-orange-600 hover:bg-zinc-100'
                  : 'text-slate-600 hover:text-slate-900'
              }`
            }
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
