export default function MixPanelsLogo({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" className={className} aria-label="MixPanels Logo">
      <defs>
        <linearGradient id="mp-logo-grad" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4f46e5" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="10" fill="url(#mp-logo-grad)" />
      <path d="M9 24V13l9 7 9-7v11" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="9" cy="12" r="2" fill="#ffffff" />
      <circle cx="27" cy="12" r="2" fill="#ffffff" />
      <circle cx="18" cy="20" r="2" fill="#a5f3fc" />
    </svg>
  );
}
