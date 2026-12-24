import { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'mixpanels_pwa_dismissed_at';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export default function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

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

    const ua = navigator.userAgent || '';
    const ios = /iphone|ipad|ipod/i.test(ua);
    const mobile = ios || /android|mobile/i.test(ua) || window.innerWidth < 1024;
    setIsIOS(ios);
    setIsMobile(mobile);

    // On iOS Safari, beforeinstallprompt never fires — show the simple install guide directly
    if (ios) {
      setVisible(true);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };

    // Fallback for mobile browsers that don't fire beforeinstallprompt immediately
    const mobileTimer = mobile
      ? window.setTimeout(() => {
          setVisible(true);
        }, 2500)
      : undefined;

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      if (mobileTimer) window.clearTimeout(mobileTimer);
    };
  }, []);

  if (!visible) return null;
  if (!isMobile && !deferredPrompt) return null;

  const dismissForWeek = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setVisible(false);
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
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

  // Desktop: Large Centered Modal
  if (!isMobile) {
    return (
      <div
        onClick={dismissForWeek}
        className="hidden lg:flex fixed inset-0 z-50 items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-[28px] border border-indigo-500/35 bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-5 text-center mp-stagger"
        >
          <div className="flex justify-end">
            <button
              type="button"
              onClick={dismissForWeek}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-white"
              title="یادآوری در هفته آینده"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mp-keep-bg mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-xl shadow-indigo-500/30 mp-float">
            <Download className="h-8 w-8" />
          </div>

          <div className="space-y-1.5">
            <h3 className="text-lg font-black text-slate-900 dark:text-white">
              نصب اپلیکیشن دسکتاپ MixPanels
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-6">
              نسخه مستقل (PWA) را روی دسکتاپ نصب کنید تا همیشه با یک کلیک، تمام‌صفحه و سریع‌تر به پنل دسترسی داشته باشید.
            </p>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleInstall}
              className="mp-btn-primary flex-1 rounded-2xl py-3 text-xs font-extrabold text-white"
            >
              نصب برنامه روی دسکتاپ
            </button>
            <button
              type="button"
              onClick={dismissForWeek}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 px-4 py-3 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              هفته بعد یادآوری کن
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Mobile: Compact Bottom Banner with Direct Install OR Simple Visual Guide
  return (
    <div className="lg:hidden fixed inset-x-3 bottom-20 z-50 rounded-[24px] border border-indigo-500/35 bg-white/95 dark:bg-slate-900/95 p-4 shadow-2xl backdrop-blur-md space-y-3 mp-stagger">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="mp-keep-bg flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-md shadow-indigo-500/30">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-xs font-black text-slate-900 dark:text-white">نصب اپلیکیشن MixPanels</h4>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">دسترسی سریع از صفحه اصلی گوشی</p>
          </div>
        </div>
        <button
          type="button"
          onClick={dismissForWeek}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {deferredPrompt ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleInstall}
            className="mp-btn-primary flex-1 rounded-xl py-2.5 text-xs font-extrabold text-white"
          >
            نصب روی گوشی
          </button>
          <button
            type="button"
            onClick={dismissForWeek}
            className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-[11px] font-bold text-slate-500 dark:text-slate-300"
          >
            هفته بعد
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/70 dark:bg-indigo-500/10 p-3 space-y-1.5 text-[11px] text-slate-700 dark:text-slate-200">
          {isIOS ? (
            <>
              <div className="flex items-center gap-1.5 font-bold">
                <Share className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300 shrink-0" />
                <span>۱. پایین مرورگر سافاری روی دکمه Share بزنید</span>
              </div>
              <div className="flex items-center gap-1.5 font-bold">
                <PlusSquare className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300 shrink-0" />
                <span>۲. گزینه «Add to Home Screen» را انتخاب کنید</span>
              </div>
            </>
          ) : (
            <>
              <div className="font-bold">۱. منوی سه‌نقطه بالای مرورگر (⋮) را باز کنید</div>
              <div className="font-bold">۲. گزینه «Install App» یا «افزودن به صفحه اصلی» را بزنید</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
