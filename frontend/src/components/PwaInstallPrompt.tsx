import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'mixpanels_pwa_dismissed_at';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export default function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    const isTelegram = Boolean(
      (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData,
    );
    if (isStandalone || isTelegram) return;

    const lastDismissed = Number(localStorage.getItem(DISMISS_KEY) || 0);
    if (lastDismissed && Date.now() - lastDismissed < WEEK_MS) {
      return;
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  if (!visible || !deferredPrompt) return null;

  const dismissForWeek = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setVisible(false);
  };

  const handleInstall = async () => {
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'dismissed') {
        localStorage.setItem(DISMISS_KEY, String(Date.now()));
      }
    } finally {
      setDeferredPrompt(null);
      setVisible(false);
    }
  };

  return (
    <div className="hidden lg:flex fixed bottom-5 left-5 z-50 w-80 items-start gap-3 rounded-2xl border border-indigo-500/35 bg-white/95 dark:bg-slate-900/95 p-4 shadow-2xl backdrop-blur-md mp-stagger">
      <div className="mp-keep-bg flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-md shadow-indigo-500/30">
        <Download className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h4 className="text-xs font-black text-slate-900 dark:text-white">نصب نسخه دسکتاپ MixPanels</h4>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-4">
              دسترسی سریع‌تر از دسکتاپ به‌صورت اپلیکیشن مستقل (PWA)
            </p>
          </div>
          <button
            type="button"
            onClick={dismissForWeek}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-white"
            title="یادآوری در هفته آینده"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleInstall}
            className="mp-btn-primary flex-1 rounded-xl py-1.5 text-[11px] font-extrabold text-white"
          >
            نصب برنامه
          </button>
          <button
            type="button"
            onClick={dismissForWeek}
            className="rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[10.5px] font-bold text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            بعداً
          </button>
        </div>
      </div>
    </div>
  );
}
