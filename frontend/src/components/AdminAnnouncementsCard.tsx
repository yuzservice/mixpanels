import { useEffect, useState } from 'react';
import { Megaphone, Trash2, Upload, X, Check } from 'lucide-react';
import { api, Announcement, SectionTutorialItem } from '../api/client';
import { DEFAULT_SECTION_TUTORIALS, TutorialSectionKey } from './SectionTutorialModal';

interface Props {
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}

export default function AdminAnnouncementsCard({ onNotify }: Props) {
  const [items, setItems] = useState<Announcement[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'' | 'image' | 'video'>('');
  const [isPinned, setIsPinned] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [savingAnn, setSavingAnn] = useState(false);

  // UI Settings: marketplace_intro, quickstart_video_url & section_tutorials
  const [marketplaceIntro, setMarketplaceIntro] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [sectionTutorials, setSectionTutorials] = useState<Record<TutorialSectionKey, SectionTutorialItem>>(
    () => ({ ...DEFAULT_SECTION_TUTORIALS }),
  );
  const [selectedTutKey, setSelectedTutKey] = useState<TutorialSectionKey>('users');
  const [uploadingTutMedia, setUploadingTutMedia] = useState(false);
  const [savingUi, setSavingUi] = useState(false);

  const loadAll = async () => {
    try {
      const [anns, ui] = await Promise.all([
        api.adminListAnnouncements(),
        api.getUISettings(),
      ]);
      setItems(anns);
      setMarketplaceIntro(ui.marketplace_intro || '');
      setVideoUrl(ui.quickstart_video_url || '');
      if (ui.section_tutorials) {
        setSectionTutorials((prev) => ({
          ...prev,
          ...(ui.section_tutorials as Partial<Record<TutorialSectionKey, SectionTutorialItem>>),
        }));
      }
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در بارگذاری اطلاعیه‌ها');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleMediaFile = async (file: File | null, target: 'ann' | 'quickstart' | 'section') => {
    if (!file) return;
    if (target === 'ann') setUploading(true);
    else if (target === 'quickstart') setUploadingVideo(true);
    else setUploadingTutMedia(true);
    try {
      const res = await api.adminUploadMedia(file);
      if (target === 'ann') {
        setMediaUrl(res.url);
        setMediaType(res.media_type);
        onNotify('ok', `فایل «${res.filename}» با موفقیت آپلود شد`);
      } else if (target === 'quickstart') {
        setVideoUrl(res.url);
        onNotify('ok', `ویدیوی راه‌اندازی «${res.filename}» آپلود شد`);
      } else {
        setSectionTutorials((prev) => ({
          ...prev,
          [selectedTutKey]: {
            ...prev[selectedTutKey],
            media_url: res.url,
            media_type: res.media_type,
          },
        }));
        onNotify('ok', `مدیای آموزشی «${res.filename}» آپلود شد (روی ذخیره بزنید)`);
      }
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در آپلود فایل');
    } finally {
      if (target === 'ann') setUploading(false);
      else if (target === 'quickstart') setUploadingVideo(false);
      else setUploadingTutMedia(false);
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      onNotify('err', 'عنوان و متن کامل اطلاعیه الزامی است');
      return;
    }
    setSavingAnn(true);
    try {
      await api.adminCreateAnnouncement({
        title: title.trim(),
        body: body.trim(),
        media_url: mediaUrl,
        media_type: mediaType,
        is_active: true,
        is_pinned: isPinned,
      });
      setTitle('');
      setBody('');
      setMediaUrl('');
      setMediaType('');
      onNotify('ok', 'اطلاعیه مهم منتشر شد');
      await loadAll();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ثبت اطلاعیه');
    } finally {
      setSavingAnn(false);
    }
  };

  const handleToggleActive = async (a: Announcement) => {
    try {
      await api.adminUpdateAnnouncement(a.id, { ...a, is_active: !a.is_active });
      await loadAll();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در تغییر وضعیت');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.adminDeleteAnnouncement(id);
      onNotify('ok', 'اطلاعیه حذف شد');
      await loadAll();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در حذف اطلاعیه');
    }
  };

  const handleSaveUiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUi(true);
    try {
      await api.adminSaveUISettings({
        marketplace_intro: marketplaceIntro,
        quickstart_video_url: videoUrl,
        section_tutorials: sectionTutorials,
      });
      onNotify('ok', 'تنظیمات متن، ویدیو و آموزش‌های بخش‌ها ذخیره شد');
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    } finally {
      setSavingUi(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Announcements Management */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-4">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
            <Megaphone className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">مدیریت اطلاعیه‌های مهم (با آپلود مدیا)</h3>
            <p className="text-[11px] text-slate-400">در کارت کیف پول داشبورد همکار فروش نمایش داده می‌شود و با کلیک متن کامل و مدیا باز می‌شود.</p>
          </div>
        </div>

        <form onSubmit={handleCreateAnnouncement} className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان کوتاه اطلاعیه (مثلاً: سرورهای جدید آلمان اضافه شد)"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
          <textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="متن کامل اطلاعیه..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-[11px] font-bold text-indigo-300 hover:bg-indigo-500/20 transition">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploading ? 'در حال آپلود...' : 'آپلود تصویر یا ویدیو'}</span>
              <input
                type="file"
                accept="image/*,video/*"
                className="hidden"
                disabled={uploading}
                onChange={(e) => handleMediaFile(e.target.files?.[0] || null, 'ann')}
              />
            </label>

            <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-1 text-[11px]">
              <button
                type="button"
                onClick={() => setIsPinned(true)}
                className={`rounded-lg px-2.5 py-1 font-bold transition ${
                  isPinned ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                اطلاعیه اضطراری
              </button>
              <button
                type="button"
                onClick={() => setIsPinned(false)}
                className={`rounded-lg px-2.5 py-1 font-bold transition ${
                  !isPinned ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                اطلاعیه عمومی
              </button>
            </div>
          </div>

          {mediaUrl && (
            <div className="relative rounded-xl border border-slate-700 bg-slate-900 p-2">
              <button
                type="button"
                onClick={() => { setMediaUrl(''); setMediaType(''); }}
                className="absolute left-3 top-3 z-10 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              {mediaType === 'video' ? (
                <video src={mediaUrl} controls className="w-full max-h-40 rounded-lg bg-black" />
              ) : (
                <img src={mediaUrl} alt="media preview" className="w-full max-h-40 rounded-lg object-cover" />
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={savingAnn || uploading}
            className="mp-btn-primary w-full rounded-xl py-2.5 text-xs font-bold text-white disabled:opacity-60"
          >
            {savingAnn ? 'در حال انتشار...' : 'انتشار اطلاعیه مهم'}
          </button>
        </form>

        <div className="space-y-2">
          {items.map((a) => (
            <div
              key={a.id}
              className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-white">{a.title}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-bold ${
                      a.is_pinned ? 'bg-rose-500/20 text-rose-300' : 'bg-sky-500/15 text-sky-300'
                    }`}
                  >
                    {a.is_pinned ? 'اضطراری' : 'عمومی'}
                  </span>
                  {a.media_url && (
                    <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-sky-300">
                      {a.media_type === 'video' ? 'ویدیو' : 'تصویر'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 line-clamp-2">{a.body}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleActive(a)}
                  className={`rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                    a.is_active
                      ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                      : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                  }`}
                >
                  {a.is_active ? 'فعال' : 'مخفی'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(a.id)}
                  className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                  title="حذف"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
          {items.length === 0 && (
            <p className="text-center text-xs text-slate-500 py-3">هنوز اطلاعیه‌ای ثبت نشده است.</p>
          )}
        </div>
      </div>

      {/* Marketplace Intro & Quick Start Video Settings */}
      <form onSubmit={handleSaveUiSettings} className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-white">تنظیمات متن تامین‌کننده‌ها و ویدیوی راه‌اندازی سریع</h3>
          <p className="text-[11px] text-slate-400">متن راهنمای بالای صفحه تامین‌کننده‌ها و ویدیوی آموزشی بالای صفحه Quick Start از اینجا کنترل می‌شوند.</p>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-bold text-slate-300">متن کوتاه بالای صفحه تامین‌کننده‌ها</label>
          <textarea
            rows={2}
            value={marketplaceIntro}
            onChange={(e) => setMarketplaceIntro(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-bold text-slate-300">ویدیوی بالای صفحه راه‌اندازی سریع</label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              dir="ltr"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="/api/media/... یا لینک مستقیم mp4"
              className="flex-1 min-w-[180px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white text-left focus:border-indigo-500 focus:outline-none"
            />
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[11px] font-bold text-sky-300 hover:bg-sky-500/20 transition shrink-0">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploadingVideo ? 'در حال آپلود...' : 'آپلود ویدیو'}</span>
              <input
                type="file"
                accept="video/*"
                className="hidden"
                disabled={uploadingVideo}
                onChange={(e) => handleMediaFile(e.target.files?.[0] || null, 'quickstart')}
              />
            </label>
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[11px] font-bold text-indigo-300">ویرایش متن و ویدیوی «آموزش این بخش» صفحات</label>
            <select
              value={selectedTutKey}
              onChange={(e) => setSelectedTutKey(e.target.value as TutorialSectionKey)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
            >
              <option value="users">مدیریت کاربران</option>
              <option value="marketplace">تامین‌کننده‌ها و گروه‌بندی</option>
              <option value="configs">ویرایش لینک‌ها و عنوان ساب</option>
              <option value="wallet">کیف پول و تراکنش‌ها</option>
              <option value="settings">تنظیمات برند و بسته‌ها</option>
              <option value="support">پشتیبانی</option>
            </select>
          </div>
          <input
            type="text"
            value={sectionTutorials[selectedTutKey]?.title || ''}
            onChange={(e) =>
              setSectionTutorials((prev) => ({
                ...prev,
                [selectedTutKey]: { ...prev[selectedTutKey], title: e.target.value },
              }))
            }
            placeholder="عنوان مودال آموزش..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
          <textarea
            rows={3}
            value={sectionTutorials[selectedTutKey]?.body || ''}
            onChange={(e) =>
              setSectionTutorials((prev) => ({
                ...prev,
                [selectedTutKey]: { ...prev[selectedTutKey], body: e.target.value },
              }))
            }
            placeholder="متن ساده و خودمونی آموزش این بخش..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              dir="ltr"
              value={sectionTutorials[selectedTutKey]?.media_url || ''}
              onChange={(e) =>
                setSectionTutorials((prev) => ({
                  ...prev,
                  [selectedTutKey]: {
                    ...prev[selectedTutKey],
                    media_url: e.target.value,
                    media_type: e.target.value.toLowerCase().endsWith('.mp4') ? 'video' : 'image',
                  },
                }))
              }
              placeholder="لینک تصویر/ویدیو یا آپلود..."
              className="flex-1 min-w-[160px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white text-left focus:border-indigo-500 focus:outline-none"
            />
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-[11px] font-bold text-indigo-300 hover:bg-indigo-500/20 transition shrink-0">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploadingTutMedia ? 'در حال آپلود...' : 'آپلود تصویر/ویدیو'}</span>
              <input
                type="file"
                accept="image/*,video/*"
                className="hidden"
                disabled={uploadingTutMedia}
                onChange={(e) => handleMediaFile(e.target.files?.[0] || null, 'section')}
              />
            </label>
          </div>
        </div>

        <button
          type="submit"
          disabled={savingUi || uploadingVideo || uploadingTutMedia}
          className="mp-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
        >
          <Check className="h-3.5 w-3.5" />
          <span>{savingUi ? 'در حال ذخیره...' : 'ذخیره تنظیمات نمایش'}</span>
        </button>
      </form>
    </div>
  );
}
