import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Navbar from './Navbar';
import MobileBottomNav from './MobileBottomNav';
import Footer from './Footer';
import SocialContactLinks from './SocialContactLinks';

export default function Layout() {
  const { pathname } = useLocation();
  const isHomePage = pathname === '/';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 overflow-x-clip">
      <div className="sticky top-0 z-40 w-full">
        <div
          role="region"
          aria-label="Contact Bar"
          className="w-full bg-slate-900 text-slate-100 border-b border-slate-800"
        >
          <div className="mx-auto flex max-w-7xl items-center justify-end px-4 py-1.5 sm:px-6 lg:px-8">
            <SocialContactLinks variant="dark" />
          </div>
        </div>

        <Navbar />
      </div>

      <main className={`flex-1 w-full ${isHomePage ? 'pb-8 md:pb-12' : 'pb-24 md:pb-12'}`}>
        <Outlet />
      </main>

      {isHomePage && (
        <div className="pb-20 md:pb-0">
          <Footer />
        </div>
      )}

      <MobileBottomNav />
    </div>
  );
}
