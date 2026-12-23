import { useEffect, useState } from 'react';
import { Database, Download, HardDrive, Play, RefreshCw, Send, Trash2 } from 'lucide-react';
import { api } from '../api/client';

interface Props {
  onNotify: (kind: 'ok' | 'err' | 'warn', text: string) => void;
}

export default function AdminBackupCard({ onNotify }: Props) {
  const [enabled, setEnabled] = useState(true);
  const [intervalHours, setIntervalHours] = useState(6);
  const [keepCount, setKeepCount] = useState(14);
  const [sendToTG, setSendToTG] = useState(true);
  const [tgChatID, setTgChatID] = useState('');
  const [lastRunAt, setLastRunAt] = useState('');
  const [lastStatus, setLastStatus] = useState('');
  const [lastError, setLastError] = useState('');
  const [files, setFiles] = useState<{ name: string; size_bytes: number; created_at: string }[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const res = await api.adminGetBackups();
      setEnabled(res.settings.enabled);
      setIntervalHours(res.settings.interval_hours || 6);
      setKeepCount(res.settings.keep_count || 14);
      setSendToTG(res.settings.send_to_telegram);
      setTgChatID(res.settings.telegram_chat_id || '');
      setLastRunAt(res.settings.last_run_at || '');
      setLastStatus(res.settings.last_status || '');
      setLastError(res.settings.last_error || '');
      setFiles(res.files || []);
    } catch {
      // ignore initial load failure
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async () => {
    setBusy(true);
    try {
      await api.adminSaveBackupSettings({
        enabled,
        interval_hours: intervalHours,
        keep_count: keepCount,
        send_to_telegram: sendToTG,
        telegram_chat_id: tgChatID,
      });
      onNotify('ok', 'تنظیمات بکاپ‌گیری خودکار ذخیره شد.');
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    } finally {
      setBusy(false);
    }
  };

  const handleRunNow = async () => {
    setBusy(true);
    try {
      const res = await api.adminRunBackup(sendToTG);
      onNotify('ok', `بکاپ ${res.name} با موفقیت ساخته شد${sendToTG ? ' و به تلگرام ارسال گردید' : ''}.`);
      await load();
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در تهیه بکاپ');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (name: string) => {
    try {
      await api.adminDeleteBackup(name);
      onNotify('ok', 'فایل بکاپ حذف شد.');
      await load();
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در حذف بکاپ');
    }
  };

  return (
    <div className="rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Database className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-extrabold">سیستم بکاپ‌گیری خودکار و زیرساخت</h3>
            <p className="text-[10px] text-slate-400">بکاپ زمان‌بندی‌شده دیتابیس، ارسال به تلگرام و مدیریت آرشیو</p>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-500"
          title="بروزرسانی لیست"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 cursor-pointer">
          <span className="font-semibold">بکاپ خودکار</span>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="accent-indigo-600" />
        </label>
        <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 cursor-pointer">
          <span className="font-semibold flex items-center gap-1">
            <Send className="h-3 w-3 text-sky-500" /> ارسال به تلگرام
          </span>
          <input type="checkbox" checked={sendToTG} onChange={(e) => setSendToTG(e.target.checked)} className="accent-indigo-600" />
        </label>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="block text-[10px] text-slate-400 mb-1">بازه زمانی (ساعت)</label>
          <select
            value={intervalHours}
            onChange={(e) => setIntervalHours(Number(e.target.value))}
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px]"
          >
            <option value={3}>هر ۳ ساعت</option>
            <option value={6}>هر ۶ ساعت</option>
            <option value={12}>هر ۱۲ ساعت</option>
            <option value={24}>هر ۲۴ ساعت</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] text-slate-400 mb-1">تعداد نگهداری</label>
          <input
            type="number"
            min={1}
            max={100}
            value={keepCount}
            onChange={(e) => setKeepCount(Number(e.target.value) || 14)}
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px] text-center"
          />
        </div>
        <div>
          <label className="block text-[10px] text-slate-400 mb-1">چت‌آیدی مقصد (اختیاری)</label>
          <input
            dir="ltr"
            placeholder="پیش‌فرض: سوپرادمین"
            value={tgChatID}
            onChange={(e) => setTgChatID(e.target.value)}
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px] text-left"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={handleSave}
          className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
        >
          ذخیره زمان‌بندی
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={handleRunNow}
          className="mp-btn-primary h-9 rounded-xl text-[11px] font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" />
          {busy ? 'در حال بکاپ...' : 'بکاپ فوری الان'}
        </button>
      </div>

      {lastRunAt && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-[10px] text-slate-500 flex items-center justify-between">
          <span>آخرین اجرا: {new Date(lastRunAt).toLocaleString('fa-IR')}</span>
          <span className={lastStatus === 'ok' ? 'text-emerald-600 font-bold' : 'text-rose-500 font-bold'}>
            {lastStatus === 'ok' ? 'موفق' : `خطا: ${lastError}`}
          </span>
        </div>
      )}

      {files.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {files.slice(0, 8).map((f) => (
            <div key={f.name} className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] bg-[#F8FAFC] dark:bg-slate-950">
              <div className="min-w-0">
                <p dir="ltr" className="font-mono text-[10.5px] font-semibold truncate">{f.name}</p>
                <p className="text-[9.5px] text-slate-400">
                  {(f.size_bytes / 1024).toFixed(1)} KB • {new Date(f.created_at).toLocaleString('fa-IR')}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => api.adminDownloadBackup(f.name).catch((e) => onNotify('err', e.message))}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                  title="دانلود"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(f.name)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/10 text-rose-500"
                  title="حذف"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-[10px] text-amber-800 dark:text-amber-200 space-y-1">
        <div className="flex items-center gap-1.5 font-bold">
          <HardDrive className="h-3.5 w-3.5" /> بکاپ کامل سرور (دیتابیس + کلید AES + Caddy SSL + تنظیمات .env):
        </div>
        <p dir="ltr" className="font-mono text-[10px]">sudo mixpanels backup &nbsp;|&nbsp; sudo mixpanels backup-cron 6</p>
      </div>
    </div>
  );
}
