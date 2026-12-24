import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Clock,
  Copy,
  CreditCard,
  Receipt,
  ShieldCheck,
  Upload,
  Wallet,
} from 'lucide-react';
import { api, WalletAccount, WalletLedgerEntry } from '../api/client';
import { SectionHeaderWithTutorial } from './SectionTutorialModal';

interface Props {
  me: WalletAccount;
  wallet: { account: WalletAccount; ledger: WalletLedgerEntry[] };
  adminAccounts: WalletAccount[];
  onSwitchAccount: (accountId: string) => void;
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onRefreshAll: () => void;
}

const toFaDigits = (val: string | number) =>
  String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

const formatToman = (val: number) =>
  toFaDigits(Math.round(val).toLocaleString('en-US')).replace(/,/g, '٬');

function translateLedgerType(t: string): string {
  switch (t) {
    case 'topup':
      return 'شارژ کیف پول';
    case 'usage_charge':
      return 'کسر مصرف ترافیک';
    case 'commission':
      return 'درآمد فروش';
    case 'refund':
      return 'بازگشت وجه';
    case 'adjustment':
      return 'تعدیل دستی';
    default:
      return 'تراکنش مالی';
  }
}

function translateLedgerDesc(desc: string, entryType: string): string {
  if (!desc) return translateLedgerType(entryType);
  return desc
    .replace(/^Traffic usage on\s+/i, 'مصرف ترافیک ')
    .replace(/^Payout from\s+/i, 'درآمد از ')
    .replace(/^Approved wallet topup.*$/i, 'تایید شارژ کارت‌به‌کارت کیف پول')
    .replace(/^Wallet topup.*$/i, 'شارژ کیف پول')
    .replace(/\s*\(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\)$/, '');
}

export default function WalletView({
  me,
  wallet,
  adminAccounts,
  onSwitchAccount,
  onNotify,
  onRefreshAll,
}: Props) {
  const [tAmount, setTAmount] = useState('500000');
  const [tRef, setTRef] = useState('');
  const [tReceiptUrl, setTReceiptUrl] = useState('');
  const [receiptMode, setReceiptMode] = useState<'image' | 'text'>('image');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [expandedSlot, setExpandedSlot] = useState<number | null>(null);
  const [rotatingCard, setRotatingCard] = useState<{
    card_number: string;
    owner_name: string;
    bank_name: string;
  } | null>(null);

  useEffect(() => {
    api.getRotatingPaymentCard()
      .then((res) => setRotatingCard(res.card))
      .catch(() => setRotatingCard(null));
  }, []);

  // Group ledger entries into 15-minute collapsible rows
  const buckets15m = useMemo(() => {
    const map = new Map<
      number,
      {
        bucketStart: number;
        totalIn: number;
        totalOut: number;
        endingBalance: number;
        items: WalletLedgerEntry[];
      }
    >();
    const entries = wallet.ledger || [];
    for (const e of entries) {
      const ts = new Date(e.created_at).getTime();
      const slot = Math.floor(ts / (15 * 60 * 1000)) * (15 * 60 * 1000);
      const cur = map.get(slot);
      if (!cur) {
        map.set(slot, {
          bucketStart: slot,
          totalIn: e.amount > 0 ? e.amount : 0,
          totalOut: e.amount < 0 ? Math.abs(e.amount) : 0,
          endingBalance: e.balance_after,
          items: [e],
        });
      } else {
        if (e.amount > 0) cur.totalIn += e.amount;
        else cur.totalOut += Math.abs(e.amount);
        cur.items.push(e);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.bucketStart - a.bucketStart);
  }, [wallet.ledger]);

  const handleSubmitTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tRef.trim() && !tReceiptUrl.trim()) {
      onNotify('err', 'لطفاً تصویر رسید یا متن رسید واریزی را ثبت کنید');
      return;
    }
    setSubmitting(true);
    try {
      await api.createResellerTopup({
        amount: Number(tAmount),
        method: 'card_to_card',
        reference_code: tRef.trim(),
        receipt_url: tReceiptUrl.trim(),
      } as unknown as { amount: number; method: string; reference_code: string });
      setTRef('');
      setTReceiptUrl('');
      onNotify('ok', 'درخواست شارژ ثبت شد و پس از تایید مدیریت اعمال می‌شود');
      onRefreshAll();
      api.getRotatingPaymentCard().then((res) => setRotatingCard(res.card)).catch(() => {});
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ثبت درخواست شارژ');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl lg:max-w-none space-y-4">
      <SectionHeaderWithTutorial
        title="کیف پول و تراکنش‌ها"
        intro="مدیریت موجودی، شارژ کارت‌به‌کارت با کارت‌های چرخشی و دفتر کل مالی ۱۵ دقیقه‌ای."
        sectionKey="wallet"
      />

      {me.role === 'superadmin' && adminAccounts.length > 0 && (
        <div className="soft-card rounded-[20px] p-3 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">کیف پول اکانت:</span>
          <select
            value={wallet.account.id}
            onChange={(e) => onSwitchAccount(e.target.value)}
            className="flex-1 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px] font-bold text-slate-800 dark:text-white"
          >
            {adminAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Desktop 2-Column Split: Hero + Topup (Left/Right) & 15m Ledger */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-5 space-y-4">
      {/* Hero Wallet Card */}
      <div className="mp-wave-card mp-stagger relative overflow-hidden rounded-[24px] p-5 text-white space-y-3" style={{ animationDelay: '0.04s' }}>
        <div className="mp-orb-float pointer-events-none absolute -top-8 -left-8 w-28 h-28 rounded-full bg-cyan-300/20 blur-xl" />
        <div className="relative z-10 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] text-white/80 font-semibold">موجودی قابل استفاده • {wallet.account.name}</p>
            <p className="mt-1 text-2xl font-black tabular-nums">
              {formatToman(wallet.account.wallet_balance)} <span className="text-xs font-bold">تومان</span>
            </p>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
            <Wallet className="h-6 w-6 text-white mp-float" />
          </div>
        </div>
        <div className="relative z-10 flex flex-wrap items-center gap-2 text-[10.5px] font-bold">
          <span className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1 tabular-nums">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-200" />
            سقف اعتبار منفی: {formatToman(wallet.account.negative_grace_limit)} تومان
          </span>
          <span className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1">
            <Clock className="h-3.5 w-3.5 text-cyan-200" />
            تجمیع هر ۱۵ دقیقه
          </span>
        </div>
      </div>

      {/* Card-to-Card Top-Up Form */}
      <form onSubmit={handleSubmitTopup} className="soft-card mp-stagger rounded-[24px] p-4 space-y-3" style={{ animationDelay: '0.08s' }}>
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
            <CreditCard className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">افزایش اعتبار (کارت‌به‌کارت)</h3>
            <p className="text-[10px] text-slate-400">واریز به کارت چرخشی و ثبت تصویر یا متن رسید واریز</p>
          </div>
        </div>

        <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/10 p-3 space-y-2">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="font-bold text-indigo-700 dark:text-indigo-300">شماره کارت مقصد</span>
            <span className="text-slate-500 dark:text-slate-300 font-semibold">
              {rotatingCard ? `${rotatingCard.bank_name} • ${rotatingCard.owner_name}` : 'در پنل مدیریت تنظیم نشده'}
            </span>
          </div>
          {rotatingCard && (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
              <span dir="ltr" className="text-xs font-black tracking-wider text-slate-900 dark:text-white tabular-nums">
                {rotatingCard.card_number}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(rotatingCard.card_number.replace(/[^0-9]/g, ''));
                  onNotify('ok', 'شماره کارت کپی شد');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-indigo-500"
              >
                <Copy className="h-3 w-3" /> کپی
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5 tabular-nums">
          {[500000, 1000000, 2000000].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setTAmount(String(preset))}
              className={`rounded-xl border py-2 text-[11px] font-bold transition ${
                Number(tAmount) === preset
                  ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-200'
                  : 'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-slate-700 dark:text-slate-300'
              }`}
            >
              {formatToman(preset)} ت
            </button>
          ))}
        </div>

        <div>
          <label className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-300 mb-1">مبلغ واریزی (تومان)</label>
          <input
            required
            dir="ltr"
            type="number"
            min="10000"
            value={tAmount}
            onChange={(e) => setTAmount(e.target.value)}
            className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-sm text-left font-black text-slate-900 dark:text-white tabular-nums focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {/* Mandatory Bold Receipt Upload / Text Box */}
        <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/40 dark:bg-indigo-500/5 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black text-slate-900 dark:text-white">
              رسید واریزی <span className="text-rose-500">*</span>
            </span>
            <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 text-[10.5px]">
              <button
                type="button"
                onClick={() => setReceiptMode('image')}
                className={`rounded-lg px-2.5 py-1 font-bold transition ${
                  receiptMode === 'image'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                تصویر رسید
              </button>
              <button
                type="button"
                onClick={() => setReceiptMode('text')}
                className={`rounded-lg px-2.5 py-1 font-bold transition ${
                  receiptMode === 'text'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                متن رسید
              </button>
            </div>
          </div>

          {receiptMode === 'image' ? (
            <label className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-indigo-300 dark:border-indigo-500/40 bg-white dark:bg-slate-950 px-4 py-4 text-center cursor-pointer hover:border-indigo-500 transition">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                <Upload className="h-4 w-4" />
              </div>
              <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                {uploading
                  ? 'در حال آپلود تصویر رسید...'
                  : tReceiptUrl
                    ? 'تصویر رسید پیوست شد (برای تغییر کلیک کنید)'
                    : 'انتخاب و آپلود تصویر فیش واریزی'}
              </span>
              <span className="text-[10px] text-slate-400">فرمت‌های مجاز: JPG, PNG, WebP</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setUploading(true);
                  try {
                    const res = await api.uploadTopupReceipt(f);
                    setTReceiptUrl(res.url);
                    onNotify('ok', 'تصویر رسید با موفقیت آپلود شد');
                  } catch (err) {
                    onNotify('err', err instanceof Error ? err.message : 'خطا در آپلود رسید');
                  } finally {
                    setUploading(false);
                  }
                }}
              />
            </label>
          ) : (
            <textarea
              rows={3}
              value={tRef}
              onChange={(e) => setTRef(e.target.value)}
              placeholder="متن پیامک بانکی یا جزئیات رسید واریزی را اینجا بنویسید یا پیست کنید..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-500"
            />
          )}
        </div>

        <button
          disabled={submitting}
          className="mp-btn-primary w-full h-10 rounded-xl text-xs font-bold text-white disabled:opacity-50"
        >
          {submitting ? 'در حال ثبت...' : 'ثبت درخواست شارژ کیف پول'}
        </button>
      </form>
      </div>

      {/* Collapsible 15-Minute Persian Financial Ledger */}
      <div className="lg:col-span-7 soft-card mp-stagger rounded-[24px] overflow-hidden" style={{ animationDelay: '0.12s' }}>
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-indigo-500" />
            <div>
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">دفتر کل مالی (تجمیع ۱۵ دقیقه‌ای)</h3>
              <p className="text-[10px] text-slate-400">برای مشاهده ریز تامین‌کننده‌ها روی هر ردیف بزنید</p>
            </div>
          </div>
          <span className="text-[10.5px] font-bold text-slate-400 tabular-nums">
            {toFaDigits(buckets15m.length)} بازه
          </span>
        </div>

        {buckets15m.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            هنوز تراکنشی در دفتر کل مالی ثبت نشده است.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {buckets15m.map((b) => {
              const isOpen = expandedSlot === b.bucketStart;
              const startD = new Date(b.bucketStart);
              const endD = new Date(b.bucketStart + 15 * 60 * 1000);
              const fmtTime = (d: Date) =>
                d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
              const fmtDate = startD.toLocaleDateString('fa-IR');
              const net = b.totalIn - b.totalOut;
              const isPos = net >= 0;

              return (
                <div key={b.bucketStart} className="bg-[#F8FAFC]/60 dark:bg-slate-950/60">
                  <button
                    type="button"
                    onClick={() => setExpandedSlot(isOpen ? null : b.bucketStart)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-2 text-right hover:bg-slate-100/70 dark:hover:bg-slate-900/70 transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                          isPos
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-500'
                        }`}
                      >
                        {isPos ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                          بازه {fmtTime(startD)} تا {fmtTime(endD)}
                        </p>
                        <p className="text-[10px] text-slate-400 tabular-nums">
                          {fmtDate} • {toFaDigits(b.items.length)} مورد
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-left tabular-nums">
                        <p className={`text-xs font-extrabold ${isPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                          {isPos ? '+' : '-'}
                          {formatToman(Math.abs(net))} ت
                        </p>
                        <p className="text-[9.5px] text-slate-400">مانده: {formatToman(b.endingBalance)} ت</p>
                      </div>
                      <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-4 pb-3 pt-1 space-y-1.5 border-t border-slate-200/60 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/50">
                      {b.items.map((entry) => {
                        const ePos = entry.amount >= 0;
                        return (
                          <div
                            key={entry.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800 dark:text-slate-200 truncate">
                                {translateLedgerDesc(entry.description, entry.entry_type)}
                              </p>
                              <p className="text-[9.5px] text-slate-400 tabular-nums">
                                {translateLedgerType(entry.entry_type)} • {new Date(entry.created_at).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}
                              </p>
                            </div>
                            <span className={`font-extrabold tabular-nums shrink-0 ${ePos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                              {ePos ? '+' : '-'}
                              {formatToman(Math.abs(entry.amount))} ت
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
