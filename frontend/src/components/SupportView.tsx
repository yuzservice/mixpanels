import { useEffect, useState } from 'react';
import {
  ChevronDown,
  Clock,
  Copy,
  Headphones,
  Megaphone,
  MessageCircle,
  Phone,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api, SupportTicket } from '../api/client';
import { SectionHeaderWithTutorial } from './SectionTutorialModal';

interface Props {
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}

const toFaDigits = (val: string | number) =>
  String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

const FAQS = [
  {
    q: 'اگر یکی از پنل‌های تامین‌کننده قطع شود، ساب کاربر از کار می‌افتد؟',
    a: 'خیر. ساب یکپارچه MixPanels به‌صورت خودکار پنل‌های سالم را نگه می‌دارد و به محض رفع اختلال یا افزودن پنل جایگزین به گروه، کانفیگ‌های جدید برای تمام کاربران گروه فعال می‌شود.',
  },
  {
    q: 'چقدر طول می‌کشد درخواست شارژ کیف پول تایید شود؟',
    a: 'درخواست‌های کارت‌به‌کارت و تتر در ساعات پاسخ‌گویی معمولاً بین ۵ تا ۱۵ دقیقه بررسی و به‌صورت آنی به موجودی کیف پول شما اضافه می‌شوند.',
  },
  {
    q: 'آیا نام کاربری و مصرف کاربران در پنل‌ها دقیق محاسبه می‌شود؟',
    a: 'بله، هسته MixPanels منبع حقیقت (Source of Truth) است و مصرف تمام پنل‌ها به‌صورت دوره‌ای تجمیع و فقط به اندازه مصرف واقعی از کیف پول شما کسر می‌شود.',
  },
];

export default function SupportView({ onNotify }: Props) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [supportURL, setSupportURL] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [supportWhatsapp, setSupportWhatsapp] = useState('');
  const [supportChannel, setSupportChannel] = useState('');
  const [supportHours, setSupportHours] = useState('همه‌روزه ۹:۰۰ تا ۲۳:۰۰');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const loadSupport = async () => {
    try {
      const [info, list] = await Promise.all([api.getSupportInfo(), api.listSupportTickets()]);
      setSupportURL(info?.support_url || '');
      setSupportPhone(info?.support_phone || '');
      setSupportWhatsapp(info?.support_whatsapp || '');
      setSupportChannel(info?.support_channel || '');
      if (info?.support_hours) setSupportHours(info.support_hours);
      setTickets(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSupport();
  }, []);

  const copyPhone = async () => {
    if (!supportPhone) return;
    try {
      await navigator.clipboard.writeText(supportPhone);
      onNotify('ok', 'شماره تماس کپی شد');
    } catch {
      onNotify('err', 'خطا در کپی شماره');
    }
  };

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
        title="پشتیبانی و ارتباط مستقیم"
        intro="ارتباط مستقیم تلفنی، تلگرام، واتساپ و ثبت تیکت اختصاصی همکاران فروش."
        sectionKey="support"
      />

      {/* Hero Trust Card */}
      <div className="mp-wave-card mp-stagger relative overflow-hidden rounded-[24px] p-5 text-white space-y-3" style={{ animationDelay: '0.04s' }}>
        <div className="mp-orb-float pointer-events-none absolute -top-8 -left-8 w-28 h-28 rounded-full bg-cyan-300/20 blur-xl" />
        <div className="relative z-10 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 backdrop-blur px-2.5 py-0.5 text-[10px] font-bold">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse" />
              پشتیبانی آنلاین همکاران
            </div>
            <h3 className="text-sm font-black">پشتیبانی اختصاصی MixPanels</h3>
            <p className="text-[11px] text-white/85 leading-relaxed">
              تیم فنی و مالی ما در تمام روزهای هفته آماده پیگیری اتصال پنل‌ها، شارژ کیف پول و مشکلات اشتراک کاربران شماست.
            </p>
          </div>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
            <Headphones className="h-5 w-5 text-white" />
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2 pt-1 text-[10.5px] font-bold">
          <span className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1">
            <Clock className="h-3.5 w-3.5 text-cyan-200" />
            {supportHours}
          </span>
          <span className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-200" />
            میانگین پاسخ: زیر ۱۵ دقیقه
          </span>
        </div>
      </div>

      {/* Direct Contact Channels */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {/* Telegram Direct */}
        <a
          href={supportURL || '#'}
          target={supportURL ? '_blank' : undefined}
          rel="noreferrer"
          onClick={(e) => {
            if (!supportURL) {
              e.preventDefault();
              onNotify('ok', 'آیدی پشتیبانی تلگرام از پنل مدیریت تنظیم می‌شود');
            }
          }}
          className="soft-card rounded-[20px] p-3.5 flex items-center justify-between gap-3 hover:border-sky-400/60 transition group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Send className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-white">پشتیبانی تلگرام</p>
              <p dir="ltr" className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate text-right">
                {supportURL ? supportURL.replace(/^https?:\/\//, '') : 'گفتگوی مستقیم با کارشناس'}
              </p>
            </div>
          </div>
          <span className="rounded-xl bg-sky-500 text-white px-3 py-1.5 text-[10.5px] font-bold shrink-0 group-hover:bg-sky-600 transition">
            پیام
          </span>
        </a>

        {/* Direct Phone */}
        <div className="soft-card rounded-[20px] p-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Phone className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-white">تماس تلفنی مستقیم</p>
              <p dir="ltr" className="text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums truncate text-right">
                {supportPhone ? toFaDigits(supportPhone) : 'تنظیم نشده'}
              </p>
            </div>
          </div>
          {supportPhone && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={copyPhone}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-500"
                title="کپی شماره"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <a
                href={`tel:${supportPhone}`}
                className="rounded-xl bg-emerald-500 text-white px-3 py-1.5 text-[10.5px] font-bold hover:bg-emerald-600 transition"
              >
                تماس
              </a>
            </div>
          )}
        </div>

        {/* WhatsApp (optional) */}
        {supportWhatsapp && (
          <a
            href={supportWhatsapp.startsWith('http') ? supportWhatsapp : `https://wa.me/${supportWhatsapp.replace(/[^0-9]/g, '')}`}
            target="_blank"
            rel="noreferrer"
            className="soft-card rounded-[20px] p-3.5 flex items-center justify-between gap-3 hover:border-emerald-400/60 transition"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <MessageCircle className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 dark:text-white">پشتیبانی واتساپ</p>
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">پاسخ‌گویی سریع مالی و فنی</p>
              </div>
            </div>
            <span className="rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-3 py-1.5 text-[10.5px] font-bold shrink-0">
              باز کردن
            </span>
          </a>
        )}

        {/* Official Channel (optional) */}
        {supportChannel && (
          <a
            href={supportChannel.startsWith('http') ? supportChannel : `https://t.me/${supportChannel.replace(/^@/, '')}`}
            target="_blank"
            rel="noreferrer"
            className="soft-card rounded-[20px] p-3.5 flex items-center justify-between gap-3 hover:border-indigo-400/60 transition"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                <Megaphone className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 dark:text-white">کانال رسمی اطلاعیه‌ها</p>
                <p dir="ltr" className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate text-right">
                  {supportChannel}
                </p>
              </div>
            </div>
            <span className="rounded-xl bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 px-3 py-1.5 text-[10.5px] font-bold shrink-0">
              عضویت
            </span>
          </a>
        )}
      </div>

      {/* Fast Ticket Form */}
      <form onSubmit={handleSubmit} className="soft-card rounded-[22px] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" /> ثبت تیکت اختصاصی
          </h3>
          <div className="flex gap-1 text-[9.5px] font-bold">
            {['فنی و پنل', 'مالی و شارژ', 'پیشنهاد'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setSubject(preset)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2 py-0.5 text-slate-600 dark:text-slate-300 hover:border-indigo-400"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
        <input
          required
          type="text"
          placeholder="موضوع پیام..."
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
        />
        <textarea
          required
          rows={3}
          placeholder="توضیحات کامل مشکل یا درخواست خود را بنویسید..."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
        />
        <button
          disabled={sending}
          className="mp-btn-primary w-full rounded-xl py-2.5 text-xs font-bold text-white disabled:opacity-50"
        >
          {sending ? 'در حال ارسال...' : 'ارسال تیکت به پشتیبانی'}
        </button>
      </form>

      {/* Recent Tickets */}
      <div className="soft-card rounded-[22px] p-4 space-y-2.5">
        <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">تیکت‌های اخیر ({toFaDigits(tickets.length)})</h3>
        {tickets.length === 0 ? (
          <p className="rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 p-3 text-xs text-slate-400 text-center">
            هنوز تیکتی ثبت نشده است.
          </p>
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {tickets.map((t) => (
              <div key={t.id} className="space-y-1.5 bg-[#F8FAFC] dark:bg-slate-950 px-3.5 py-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-slate-100">{t.subject}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      t.status === 'answered'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    }`}
                  >
                    {t.status === 'answered' ? 'پاسخ داده شده' : 'در انتظار بررسی'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.message}</p>
                {t.admin_reply && (
                  <div className="rounded-xl border border-indigo-500/20 bg-indigo-50 dark:bg-indigo-950/30 px-3 py-2 text-[11px] text-indigo-800 dark:text-indigo-200">
                    <span className="font-bold">پاسخ مدیریت: </span>
                    {t.admin_reply}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* FAQ Trust Accordion */}
      <div className="soft-card rounded-[22px] p-4 space-y-2">
        <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">سوالات متداول همکاران</h3>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {FAQS.map((item, i) => {
            const open = openFaq === i;
            return (
              <div key={i} className="bg-[#F8FAFC] dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setOpenFaq(open ? null : i)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-right text-[11px] font-bold text-slate-800 dark:text-slate-100"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                  <div className="px-3.5 pb-3 text-[10.5px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
