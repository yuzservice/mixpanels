import { useEffect, useState } from 'react';
import { Headphones } from 'lucide-react';
import { api } from '../api/client';

interface Props {
  onNotify: (kind: 'ok' | 'err' | 'warn', text: string) => void;
}

export default function AdminSupportContactsCard({ onNotify }: Props) {
  const [supportURL, setSupportURL] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [supportWhatsapp, setSupportWhatsapp] = useState('');
  const [supportChannel, setSupportChannel] = useState('');
  const [supportHours, setSupportHours] = useState('همه‌روزه ۹:۰۰ تا ۲۳:۰۰');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.getSupportInfo()
      .then((info) => {
        setSupportURL(info.support_url || '');
        setSupportPhone(info.support_phone || '');
        setSupportWhatsapp(info.support_whatsapp || '');
        setSupportChannel(info.support_channel || '');
        if (info.support_hours) setSupportHours(info.support_hours);
      })
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.adminSaveSupportContacts({
        support_url: supportURL,
        support_phone: supportPhone,
        support_whatsapp: supportWhatsapp,
        support_channel: supportChannel,
        support_hours: supportHours,
      });
      onNotify('ok', 'اطلاعات تماس و پشتیبانی همکاران ذخیره شد.');
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات پشتیبانی');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
          <Headphones className="h-4 w-4" />
        </div>
        <div>
          <h3 className="text-xs font-extrabold">اطلاعات تماس و پشتیبانی همکاران</h3>
          <p className="text-[10px] text-slate-400">شماره تماس مستقیم، تلگرام، واتساپ، کانال اطلاع‌رسانی و ساعات پاسخ‌گویی</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            dir="ltr"
            placeholder="شماره تماس (مثلاً 09123456789)"
            value={supportPhone}
            onChange={(e) => setSupportPhone(e.target.value)}
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left"
          />
          <input
            dir="ltr"
            placeholder="تلگرام پشتیبانی (https://t.me/...)"
            value={supportURL}
            onChange={(e) => setSupportURL(e.target.value)}
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left"
          />
          <input
            dir="ltr"
            placeholder="واتساپ (شماره یا لینک)"
            value={supportWhatsapp}
            onChange={(e) => setSupportWhatsapp(e.target.value)}
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left"
          />
          <input
            dir="ltr"
            placeholder="کانال اطلاع‌رسانی (@channel یا لینک)"
            value={supportChannel}
            onChange={(e) => setSupportChannel(e.target.value)}
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left"
          />
        </div>
        <input
          placeholder="ساعات پاسخ‌گویی (مثلاً همه‌روزه ۹ تا ۲۳)"
          value={supportHours}
          onChange={(e) => setSupportHours(e.target.value)}
          className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px]"
        />
        <button
          disabled={busy}
          className="mp-btn-primary w-full h-9 rounded-xl text-[11.5px] font-bold text-white disabled:opacity-50"
        >
          {busy ? 'در حال ذخیره...' : 'ذخیره اطلاعات پشتیبانی'}
        </button>
      </form>
    </div>
  );
}
