import React from 'react';
import { Phone } from 'lucide-react';
import { DEFAULT_STOREFRONT, useConfig } from '../context/ConfigContext';

export const WHATSAPP_URL = DEFAULT_STOREFRONT.whatsappUrl;
export const INSTAGRAM_URL = DEFAULT_STOREFRONT.instagramUrl;
export const PHONE_URL = DEFAULT_STOREFRONT.telUrl;

export function WhatsAppIcon({ className = 'h-4 w-4' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.26-1.38c1.45.79 3.08 1.21 4.78 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2Zm5.77 14.08c-.24.68-1.41 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.17-4.94-4.36-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.01-2.42.27-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.14.07.15.12.32.02.52-.1.19-.15.31-.29.48-.15.17-.3.38-.43.51-.14.15-.29.31-.13.6.17.29.75 1.24 1.62 2.01 1.11.99 2.05 1.3 2.34 1.44.29.15.46.12.63-.07.17-.2.73-.85.92-1.14.2-.29.39-.24.66-.14.27.1 1.7.8 1.99.95.29.14.48.22.55.34.07.12.07.7-.17 1.38Z" />
    </svg>
  );
}

export function InstagramIcon({ className = 'h-4 w-4' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </svg>
  );
}

export default function SocialContactLinks({ variant = 'dark' }) {
  const { storefront } = useConfig();
  const whatsappUrl = storefront?.whatsappUrl || WHATSAPP_URL;
  const instagramUrl = storefront?.instagramUrl || INSTAGRAM_URL;
  const phoneUrl = storefront?.telUrl || PHONE_URL;

  const dividerClass = variant === 'dark' ? 'text-slate-500 select-none' : 'text-slate-300 select-none';
  const igHover = variant === 'dark' ? 'text-[#E4405F] hover:opacity-80' : 'text-[#E4405F] hover:opacity-80';
  const waHover = variant === 'dark' ? 'text-[#25D366] hover:opacity-80' : 'text-[#16A34A] hover:opacity-80';
  const phHover = variant === 'dark' ? 'text-[#FC5E00] hover:text-[#FD8300]' : 'text-[#FC5E00] hover:text-[#E04D00]';

  return (
    <div className="inline-flex items-center gap-3 text-xs font-semibold">
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Chat on WhatsApp"
        title="WhatsApp"
        className={`inline-flex items-center justify-center p-0.5 transition-opacity ${waHover}`}
      >
        <WhatsAppIcon className="h-4 w-4" />
      </a>
      <span aria-hidden="true" className={dividerClass}>
        |
      </span>
      <a
        href={instagramUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Visit Vision2Print Instagram"
        title={storefront?.instagramHandle ? `Instagram (${storefront.instagramHandle})` : 'Instagram'}
        className={`inline-flex items-center justify-center p-0.5 transition-opacity ${igHover}`}
      >
        <InstagramIcon className="h-4 w-4" />
      </a>
      <span aria-hidden="true" className={dividerClass}>
        |
      </span>
      <a
        href={phoneUrl}
        aria-label="Call Workshop"
        title="Call"
        className={`inline-flex items-center justify-center p-0.5 transition-colors ${phHover}`}
      >
        <Phone className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}
