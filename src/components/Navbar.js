import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  ShoppingBag,
  LogOut,
  User,
  Menu,
  X,
  FileUp,
  Package,
  Home,
} from 'lucide-react';
import BrandLogo from './BrandLogo';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

const NAV_LINKS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/quote', label: 'Instant Quote', icon: FileUp },
  { to: '/orders', label: 'Orders', icon: Package },
];

export default function Navbar() {
  const { user, logout } = useAuth();
  const { cartCount } = useCart();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleLogout = async () => {
    setDrawerOpen(false);
    await logout();
    navigate('/');
  };

  return (
    <header className="w-full glass-nav">
      <div className="mx-auto flex min-h-[70px] sm:min-h-[86px] max-w-7xl items-center justify-between px-4 py-1 sm:px-6 lg:px-8">
        <Link
          to="/"
          onClick={() => setDrawerOpen(false)}
          className="flex min-h-[44px] items-center focus:outline-none"
          aria-label="Vision2Print Home"
        >
          <BrandLogo />
        </Link>

        {/* Desktop navigation */}
        <nav className="hidden md:flex items-center gap-1" aria-label="Primary Navigation">
          {NAV_LINKS.map(({ to, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `min-h-[44px] inline-flex items-center rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
                  isActive
                    ? 'bg-orange-50 text-orange-700 border border-orange-200'
                    : 'text-slate-600 hover:bg-zinc-100 hover:text-slate-900'
                }`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>

        {/* Right controls: Cart, Logout (outside mobile 3-dash menu), and Mobile Drawer Toggle */}
        <div className="flex items-center gap-2">
          <Link
            to="/cart"
            className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-lg bg-white px-3 text-sm font-semibold text-slate-800 border border-slate-300 hover:border-slate-900 transition-colors"
            aria-label={`Cart with ${cartCount} items`}
          >
            <ShoppingBag className="h-4 w-4 text-orange-600" />
            <span className="hidden sm:inline">Cart</span>
            {cartCount > 0 && (
              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-orange-600 px-1.5 text-[11px] font-bold text-white tabular-nums">
                {cartCount}
              </span>
            )}
          </Link>

          {user ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold text-slate-700 border border-slate-300 hover:bg-red-50 hover:text-red-700 hover:border-red-300 transition-colors"
              title="Log out"
              aria-label="Log out"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden md:inline">Log out</span>
            </button>
          ) : (
            <Link to="/login" className="hidden md:inline-flex btn-primary">
              <User className="h-4 w-4" />
              <span>Sign In</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className="md:hidden inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-white border border-slate-300 text-slate-700 hover:border-slate-900"
            aria-label={drawerOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={drawerOpen}
          >
            {drawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Drawer */}
      {drawerOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white/95 backdrop-blur-md px-4 py-4">
          <div className="flex flex-col gap-1.5">
            {NAV_LINKS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setDrawerOpen(false)}
                className={({ isActive }) =>
                  `flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                    isActive
                      ? 'bg-orange-600 text-white'
                      : 'text-slate-700 hover:bg-zinc-100'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </NavLink>
            ))}

            {!user && (
              <>
                <div className="my-2 h-px bg-slate-200" />
                <Link
                  to="/login"
                  onClick={() => setDrawerOpen(false)}
                  className="btn-primary w-full justify-center"
                >
                  <User className="h-4 w-4" />
                  <span>Sign In / Register</span>
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
