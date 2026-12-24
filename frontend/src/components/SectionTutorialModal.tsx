import { useEffect, useState } from 'react';
import { Play, X } from 'lucide-react';
import { api, SectionTutorialItem } from '../api/client';

export type TutorialSectionKey =
  | 'users'
  | 'marketplace'
  | 'configs'
  | 'wallet'
  | 'support'
  | 'settings';

export const DEFAULT_SECTION_TUTORIALS: Record<TutorialSectionKey, SectionTutorialItem> = {
  users: {
    title: 'آموزش مدیریت کاربران',
    body: 'اینجا همه مشتری‌هات رو یکجا می‌بینی. با «ایجاد کاربر جدید» فقط یک گروه رو انتخاب کن تا یوزر همزمان روی همه پنل‌ها ساخته بشه و یک لینک ساب ضدقطعی تحویل بگیری. هر وقت هم خواستی چند نفر رو با هم تمدید یا ویرایش کنی، از دکمه «ویرایش گروهی» استفاده کن.',
  },
  marketplace: {
    title: 'آموزش تامین‌کننده‌ها و گروه‌بندی',
    body: 'این بخش قلب میکس‌پنله! پنل‌های دلخواهت رو بر اساس پینگ، قیمت و امتیاز کیفیت انتخاب کن و توی یک گروه ذخیره کن. هر وقت هم از یک تامین‌کننده راضی نبودی، کافیه از توی گروهت حذفش کنی تا بدون اینکه مشتری چیزی بفهمه، آنی از ساب همه پاک بشه.',
  },
  configs: {
    title: 'آموزش ویرایش لینک‌ها و عنوان ساب',
    body: 'برند فروشگاهت رو اینجا بساز! عنوان ساب (اسمی که بالای اپ مشتری دیده می‌شه)، اسم تک‌تک کانفیگ‌ها و ترتیبشون رو با کشیدن و رها کردن بچین. با متغیرهای {USERNAME} و {DATA_LEFT} هم می‌تونی اسم و حجم باقیمونده رو مستقیم روی کانفیگ‌ها نشون بدی.',
  },
  wallet: {
    title: 'آموزش کیف پول و تراکنش‌ها',
    body: 'اینجا پرداخت فقط به اندازه مصرف واقعیه؛ سرمایه‌ت بلوکه نمی‌شه و تا سقف اعتبار منفی هم مشتری‌هات قطع نمی‌شن. موجودیت لحظه‌ای حساب می‌شه و می‌تونی درخواست شارژ ثبت کنی یا ریزتراکنش‌ها رو ببینی.',
  },
  support: {
    title: 'آموزش پشتیبانی و ثبت تیکت',
    body: 'هر سوالی داشتی یا جایی به مشکل خوردی، مستقیم از همین‌جا تیکت بزن یا روی دکمه تلگرام بزن تا سریع راهنماییت کنیم.',
  },
  settings: {
    title: 'آموزش تنظیمات برند و بسته‌ها',
    body: 'توی تب تنظیمات برند اسم فروشگاه و پیشوند پنل‌هات رو تنظیم کن، توی اطلاعات حساب موبایل و مشخصاتت رو آپدیت کن و توی تنظیمات بسته‌ها پکیج‌های پرفروشت رو یک‌بار بساز تا موقع ساخت و تمدید کاربر فقط با یک کلیک انتخابشون کنی.',
  },
};

let cachedTutorialsPromise: Promise<Record<string, SectionTutorialItem>> | null = null;
function fetchTutorialsOnce(): Promise<Record<string, SectionTutorialItem>> {
  if (!cachedTutorialsPromise) {
    cachedTutorialsPromise = api
      .getUISettings()
      .then((res) => res?.section_tutorials || {})
      .catch(() => ({}));
  }
  return cachedTutorialsPromise;
}

export function SectionHeaderWithTutorial({
  title,
  intro,
  sectionKey,
  rightSlot,
}: {
  title: string;
  intro: string;
  sectionKey: TutorialSectionKey;
  rightSlot?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [remoteItem, setRemoteItem] = useState<SectionTutorialItem | null>(null);

  useEffect(() => {
    if (!open) return;
    fetchTutorialsOnce().then((all) => {
      if (all[sectionKey]) setRemoteItem(all[sectionKey]);
    });
  }, [open, sectionKey]);

  const fallback = DEFAULT_SECTION_TUTORIALS[sectionKey];
  const data: SectionTutorialItem = {
    title: remoteItem?.title?.trim() || fallback.title,
    body: remoteItem?.body?.trim() || fallback.body,
    media_url: remoteItem?.media_url || '',
    media_type: remoteItem?.media_type || '',
  };

  return (
    <>
      <div className="space-y-2.5 lg:space-y-0 lg:flex lg:items-center lg:justify-between lg:gap-3">
        <div className="flex items-center justify-between gap-2 lg:order-2 lg:shrink-0">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white lg:hidden">{title}</h2>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/15 px-3 py-1.5 text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition active:scale-95"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>آموزش این بخش</span>
            </button>
            {rightSlot}
          </div>
        </div>
        <div className="rounded-xl border border-indigo-100 dark:border-indigo-500/25 bg-indigo-50/70 dark:bg-indigo-500/10 px-3 py-2 text-[11px] text-indigo-900 dark:text-indigo-200 truncate lg:order-1 lg:flex-1">
          {intro}
        </div>
      </div>

      {open && (
        <div
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="mp-sheet-up w-full max-w-md overflow-hidden rounded-[26px] border border-slate-700/60 bg-white dark:bg-slate-900 shadow-2xl flex flex-col max-h-[86vh]"
          >
            <div className="mp-wave-card px-4 py-3.5 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                  <Play className="h-3.5 w-3.5 fill-current" />
                </span>
                <h3 className="text-xs font-extrabold truncate">{data.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 overflow-y-auto flex-1">
              {data.media_url ? (
                data.media_type === 'video' ? (
                  <video src={data.media_url} controls className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 aspect-video bg-black" />
                ) : (
                  <img src={data.media_url} alt={data.title} className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 object-cover" />
                )
              ) : (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 aspect-video flex flex-col items-center justify-center text-white">
                  <div className="w-11 h-11 rounded-full bg-white/20 backdrop-blur flex items-center justify-center">
                    <Play className="h-5 w-5 fill-current" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-200 mt-2">ویدیو یا تصویر آموزشی این بخش</span>
                </div>
              )}
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">{data.body}</p>
            </div>

            <div className="p-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="mp-btn-primary rounded-xl px-5 py-2 text-xs font-bold text-white"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
