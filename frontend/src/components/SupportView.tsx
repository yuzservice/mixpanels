import { useEffect, useState } from 'react';
import { api, SupportTicket } from '../api/client';
import { SectionHeaderWithTutorial } from './SectionTutorialModal';

interface Props {
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}

const toFaDigits = (val: string | number) =>
  String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

export default function SupportView({ onNotify }: Props) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [supportURL, setSupportURL] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const loadSupport = async () => {
    try {
      const [info, list] = await Promise.all([api.getSupportInfo(), api.listSupportTickets()]);
      setSupportURL(info?.support_url || '');
      setTickets(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSupport();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      await api.createSupportTicket(subject, message);
      setSubject('');
      setMessage('');
      onNotify('ok', 'تیکت با موفقیت ثبت شد');
      loadSupport();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ارسال تیکت');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeaderWithTutorial
        title="پشتیبانی و راهنما"
        intro="ارتباط سریع با پشتیبانی، ارسال تیکت و دسترسی به آموزش‌های پنل."
        sectionKey="support"
      />

      <div className="mp-wave-card mp-stagger relative overflow-hidden rounded-[24px] p-5 text-white space-y-3" style={{ animationDelay: '0.04s' }}>
        <div className="mp-orb-float pointer-events-none absolute -top-8 -left-8 w-28 h-28 rounded-full bg-cyan-300/20 blur-xl" />
        <h3 className="relative z-10 text-sm font-bold">پشتیبانی تلگرام و تیکت</h3>
        {supportURL ? (
          <a
            href={supportURL}
            target="_blank"
            rel="noreferrer"
            className="inline-block rounded-xl bg-white px-4 py-2 text-xs font-bold shadow-md hover:bg-sky-50 transition"
            style={{ color: '#4338ca' }}
          >
            شروع گفتگوی تلگرام
          </a>
        ) : (
          <button
            type="button"
            onClick={() => onNotify('ok', 'آیدی پشتیبانی تلگرام از پنل سوپرادمین تنظیم می‌شود')}
            className="rounded-xl bg-white px-4 py-2 text-xs font-bold shadow-md hover:bg-sky-50 transition"
            style={{ color: '#4338ca' }}
          >
            شروع گفتگوی تلگرام
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
        <h3 className="text-xs font-bold text-white">ثبت تیکت سریع</h3>
        <input
          required
          type="text"
          placeholder="موضوع پیام..."
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
        />
        <textarea
          required
          rows={3}
          placeholder="توضیحات..."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
        />
        <button
          disabled={sending}
          className="mp-btn-primary w-full rounded-xl py-2.5 text-xs font-bold text-white disabled:opacity-50"
        >
          {sending ? 'در حال ارسال...' : 'ارسال تیکت'}
        </button>
      </form>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-2.5">
        <h3 className="text-xs font-bold text-white">تیکت‌های اخیر ({toFaDigits(tickets.length)})</h3>
        {tickets.length === 0 ? (
          <p className="rounded-xl bg-slate-950 p-3 text-xs text-slate-400">هنوز تیکتی ثبت نشده است.</p>
        ) : (
          <div className="space-y-2">
            {tickets.map((t) => (
              <div key={t.id} className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-100">{t.subject}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      t.status === 'answered'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {t.status === 'answered' ? 'پاسخ داده شده' : 'در انتظار بررسی'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">{t.message}</p>
                {t.admin_reply && (
                  <div className="rounded-lg border border-indigo-500/20 bg-indigo-950/30 px-2.5 py-2 text-[11px] text-indigo-200">
                    پاسخ مدیریت: {t.admin_reply}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
