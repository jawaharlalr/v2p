import React from 'react';
import { Link } from 'react-router-dom';
import { Mail, MapPin, Phone } from 'lucide-react';
import BrandLogo from './BrandLogo';
import { InstagramIcon, WhatsAppIcon } from './SocialContactLinks';
import {
  extractInstagramHandle,
  formatPhoneDisplay,
  useConfig,
} from '../context/ConfigContext';

export default function Footer() {
  const { storefront } = useConfig();

  const phoneText =
    storefront?.phoneFormatted ||
    formatPhoneDisplay(storefront?.phoneDisplay, storefront?.phoneE164) ||
    '';
  const phoneHref =
    storefront?.telUrl || (storefront?.phoneE164 ? `tel:${storefront.phoneE164}` : '');
  const email = storefront?.email || '';
  const emailHref = storefront?.mailtoUrl || (email ? `mailto:${email}` : '');
  const address = storefront?.address || '';

  const instagramUrl = storefront?.instagramUrl || '';
  const instagramLabel =
    storefront?.instagramHandle ||
    (instagramUrl ? extractInstagramHandle(instagramUrl) : '');
  const whatsappUrl = storefront?.whatsappUrl || '';
  const whatsappLabel =
    storefront?.whatsappDisplay || (whatsappUrl ? 'Chat on WhatsApp' : '');

  const hasContacts = Boolean(phoneText || email || address);
  const hasSocial = Boolean(instagramUrl || whatsappUrl);

  return (
    <footer className="mt-16 border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 sm:grid-cols-2 lg:flex lg:items-start lg:justify-between lg:gap-12">
          <div className="space-y-2.5 lg:max-w-xs">
            <BrandLogo size="sm" />
            <p className="text-xs leading-relaxed text-slate-600">
              Workshop-grade FDM prototyping and batch parts in PLA, PETG, and TPU.
            </p>
          </div>

          {hasContacts && (
            <div className="space-y-3 lg:max-w-sm">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-500">
                Contact
              </h2>
              <ul className="space-y-2.5 text-sm text-slate-700">
                {phoneText && (
                  <li>
                    {phoneHref ? (
                      <a
                        href={phoneHref}
                        aria-label={`Call ${phoneText}`}
                        className="inline-flex min-h-[44px] items-center gap-2.5 font-medium text-slate-800 hover:text-orange-600 transition-colors"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-orange-600">
                          <Phone className="h-4 w-4" />
                        </span>
                        <span className="tabular-nums">{phoneText}</span>
                      </a>
                    ) : (
                      <span className="inline-flex min-h-[44px] items-center gap-2.5 font-medium text-slate-800">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-orange-600">
                          <Phone className="h-4 w-4" />
                        </span>
                        <span className="tabular-nums">{phoneText}</span>
                      </span>
                    )}
                  </li>
                )}

                {email && (
                  <li>
                    <a
                      href={emailHref}
                      className="inline-flex min-h-[44px] items-center gap-2.5 font-medium text-slate-800 hover:text-orange-600 transition-colors break-all"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-orange-600">
                        <Mail className="h-4 w-4" />
                      </span>
                      <span>{email}</span>
                    </a>
                  </li>
                )}

                {address && (
                  <li className="flex items-start gap-2.5 text-slate-700">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-orange-600">
                      <MapPin className="h-4 w-4" />
                    </span>
                    <span className="pt-1 text-xs leading-relaxed text-slate-600">
                      {address}
                    </span>
                  </li>
                )}
              </ul>
            </div>
          )}

          {hasSocial && (
            <div className="space-y-3">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-500">
                Social Media
              </h2>
              <ul className="space-y-2.5 text-sm">
                {whatsappUrl && (
                  <li>
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-2.5 font-medium text-slate-800 hover:text-[#16A34A] transition-colors"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#16A34A]">
                        <WhatsAppIcon className="h-4 w-4" />
                      </span>
                      <span className="flex flex-col leading-tight">
                        <span className="text-xs font-semibold text-slate-900">WhatsApp</span>
                        <span className="text-xs text-slate-600 tabular-nums">{whatsappLabel}</span>
                      </span>
                    </a>
                  </li>
                )}

                {instagramUrl && (
                  <li>
                    <a
                      href={instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-2.5 font-medium text-slate-800 hover:text-[#E4405F] transition-colors"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#E4405F]">
                        <InstagramIcon className="h-4 w-4" />
                      </span>
                      <span className="flex flex-col leading-tight">
                        <span className="text-xs font-semibold text-slate-900">Instagram</span>
                        <span className="text-xs text-slate-600">{instagramLabel}</span>
                      </span>
                    </a>
                  </li>
                )}
              </ul>
            </div>
          )}

          <div className="space-y-3">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-500">
              Explore
            </h2>
            <ul className="space-y-1 text-sm font-medium text-slate-600">
              <li>
                <Link to="/quote" className="inline-flex min-h-[44px] items-center hover:text-orange-600">
                  Instant Quote
                </Link>
              </li>
              <li>
                <Link to="/orders" className="inline-flex min-h-[44px] items-center hover:text-orange-600">
                  Orders
                </Link>
              </li>
              <li>
                <Link to="/login" className="inline-flex min-h-[44px] items-center hover:text-orange-600">
                  Account
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
