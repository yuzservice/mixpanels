import { useState } from 'react';
import { Play, X } from 'lucide-react';

export type TutorialSectionKey =
  | 'users'
  | 'marketplace'
  | 'configs'
  | 'wallet'
  | 'support'
  | 'settings';

interface TutorialData {
  title: string;
  body: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video';
}

const TUTORIAL_CONTENT: Record<TutorialSectionKey, TutorialData> = {
  users: {
    title: 'آموزش مدیریت کاربران',
    body: 'در این بخش می‌توانید کاربران جدید ایجاد کنید، مصرف و روزهای باقیمانده را ببینید و با دکمه «ویرایش گروهی» چند کاربر را همزمان تمدید یا ویرایش کنید.',
  },
  marketplace: {
    title: 'آموزش تامین‌کننده‌ها و گروه‌بندی',
    body: 'پنل‌های مورد نظر خود را بر اساس پینگ، قیمت و امتیاز کیفیت انتخاب کنید و در قالب یک گروه ذخیره نمایید تا هنگام ساخت کاربر، اشتراک همزمان روی همه آن‌ها ساخته شود.',
  },
  configs: {
    title: 'آموزش ویرایش لینک‌ها و عنوان ساب',
    body: 'عنوان ساب، نام کانفیگ‌ها و ترتیب نمایش آن‌ها در اپ مشتری را تغییر دهید یا کانفیگ‌های دلخواه را موقتاً غیرفعال کنید.',
  },
  wallet: {
    title: 'آموزش کیف پول و تراکنش‌ها',
    body: 'موجودی شما بر اساس مصرف واقعی کاربران به‌صورت لحظه‌ای محاسبه می‌شود. از اینجا می‌توانید درخواست شارژ ثبت کنید و ریزتراکنش‌ها را ببینید.',
  },
  support: {
    title: 'آموزش پشتیبانی و ثبت تیکت',
    body: 'برای ارتباط مستقیم با پشتیبانی تلگرام یا پیگیری تیکت‌های فنی می‌توانید از این صفحه استفاده کنید.',
  },
  settings: {
    title: 'آموزش تنظیمات برند و بسته‌ها',
    body: 'در تب «تنظیمات برند» نام فروشگاه و پیشوند پنل‌ها را مشخص کنید و در تب «تنظیمات بسته‌ها» پکیج‌های آماده ساخت و تمدید بسازید.',
  },
};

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
  const data = TUTORIAL_CONTENT[sectionKey];

  return (
    <>
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{title}</h2>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-extrabold text-indigo-700 hover:bg-indigo-100 transition active:scale-95"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>آموزش این بخش</span>
            </button>
            {rightSlot}
          </div>
        </div>
        <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-900 truncate">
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
            className="w-full max-w-md overflow-hidden rounded-[26px] border border-slate-700/60 bg-white dark:bg-slate-900 shadow-2xl flex flex-col max-h-[86vh]"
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
              {data.mediaUrl ? (
                data.mediaType === 'video' ? (
                  <video src={data.mediaUrl} controls className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 aspect-video bg-black" />
                ) : (
                  <img src={data.mediaUrl} alt={data.title} className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 object-cover" />
                )
              ) : (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 aspect-video flex flex-col items-center justify-center text-white">
                  <div className="w-11 h-11 rounded-full bg-white/20 backdrop-blur flex items-center justify-center">
                    <Play className="h-5 w-5 fill-current" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-200 mt-2">ویدیو یا تصویر آموزشی این بخش</span>
                </div>
              )}
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{data.body}</p>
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
