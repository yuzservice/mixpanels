export default function MixPanelsLogo({
  className = 'h-9 w-9',
  splash = false,
}: {
  className?: string;
  splash?: boolean;
}) {
  const gradId = splash ? 'mp-logo-grad-splash' : 'mp-logo-grad';
  return (
    <svg viewBox="0 0 36 36" fill="none" className={className} aria-label="MixPanels Logo">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4f46e5" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="10" fill={`url(#${gradId})`} />
      <path
        d="M9 24V13l9 7 9-7v11"
        stroke="#ffffff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={splash ? 'mp-logo-draw-loop' : 'mp-logo-draw'}
      />
      <circle cx="9" cy="12" r="2" fill="#ffffff">
        <animate attributeName="opacity" values="1;0.45;1" dur="2.2s" repeatCount="indefinite" />
      </circle>
      <circle cx="27" cy="12" r="2" fill="#ffffff">
        <animate attributeName="opacity" values="0.45;1;0.45" dur="2.2s" repeatCount="indefinite" />
      </circle>
      <circle cx="18" cy="20" r="2.1" fill="#a5f3fc">
        <animate attributeName="r" values="1.7;2.6;1.7" dur="1.6s" repeatCount="indefinite" />
      </circle>
    </svg>
  );
}
