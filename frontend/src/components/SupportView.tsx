import { useEffect, useState } from 'react';
import { Headphones, Send, MessageSquare, CheckCircle2, Clock } from 'lucide-react';
import { api, SupportTicket } from '../api/client';

interface Props {
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}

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
      onNotify('ok', 'تیکت شما ثبت شد و به‌زودی پاسخ داده می‌شود.');
      loadSupport();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ارسال تیکت');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="mp-wave-card rounded-[26px] p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <Headphones className="h-6 w-6" />
          <h2 className="text-lg font-extrabold">پشتیبانی و ارتباط با مدیریت</h2>
        </div>
        <p className="text-xs font-light text-sky-100">
          برای پیگیری شارژ کیف پول، گزارش اختلال تامین‌کنندگان یا اتصال ربات‌های فروش پیام ارسال کنید.
        </p>
        {supportURL && (
          <a
            href={supportURL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-xs font-bold shadow-md hover:bg-sky-50"
            style={{ color: '#4338ca' }}
          >
            <MessageSquare className="h-4 w-4" /> گفتگوی مستقیم در تلگرام
          </a>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={handleSubmit} className="space-y-3 rounded-[24px] border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="text-sm font-bold text-white">ثبت تیکت جدید</h3>
          <input
            required
            placeholder="موضوع پیام (مثلاً پیگیری شارژ کیف پول)"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs"
          />
          <textarea
            required
            rows={4}
            placeholder="توضیحات کامل..."
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs"
          />
          <button
            disabled={sending}
            className="mp-btn-primary flex w-full items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-bold text-white disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" /> {sending ? 'در حال ارسال...' : 'ارسال تیکت'}
          </button>
        </form>

        <div className="space-y-3 rounded-[24px] border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="text-sm font-bold text-white">تیکت‌های من ({tickets.length})</h3>
          {tickets.length === 0 ? (
            <p className="rounded-xl bg-slate-950 p-4 text-xs font-light text-slate-400">هنوز تیکتی ثبت نکرده‌اید.</p>
          ) : (
            <div className="space-y-2.5">
              {tickets.map((t) => (
                <div key={t.id} className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-100">{t.subject}</span>
                    {t.status === 'answered' ? (
                      <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" /> پاسخ داده‌شد
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        <Clock className="h-3 w-3" /> در انتظار پاسخ
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-light text-slate-400">{t.message}</p>
                  {t.admin_reply && (
                    <div className="rounded-lg bg-indigo-950/30 border border-indigo-500/20 px-2.5 py-2 text-[11px] text-indigo-200">
                      پاسخ مدیریت: {t.admin_reply}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
