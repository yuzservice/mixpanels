import { useEffect, useState } from 'react';
import { CreditCard, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';

interface CardItem {
  id: string;
  card_number: string;
  owner_name: string;
  bank_name: string;
  is_active: boolean;
}

interface Props {
  onNotify: (kind: 'ok' | 'err' | 'warn', text: string) => void;
}

export default function AdminPaymentCardsCard({ onNotify }: Props) {
  const [cards, setCards] = useState<CardItem[]>([]);
  const [cardNumber, setCardNumber] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [bankName, setBankName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.adminGetPaymentCards().then(setCards).catch(() => {});
  }, []);

  const persist = async (next: CardItem[], msg: string) => {
    setBusy(true);
    try {
      const saved = await api.adminSavePaymentCards(next);
      setCards(saved);
      onNotify('ok', msg);
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره کارت‌ها');
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardNumber.trim() || !ownerName.trim()) {
      onNotify('err', 'شماره کارت و نام صاحب حساب الزامی است');
      return;
    }
    const next = [
      ...cards,
      {
        id: `${Date.now()}`,
        card_number: cardNumber.trim(),
        owner_name: ownerName.trim(),
        bank_name: bankName.trim() || 'بانک',
        is_active: true,
      },
    ];
    await persist(next, 'کارت بانکی به لیست چرخشی اضافه شد');
    setCardNumber('');
    setOwnerName('');
    setBankName('');
  };

  return (
    <div className="rounded-[20px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
          <CreditCard className="h-4 w-4" />
        </div>
        <div>
          <h3 className="text-xs font-extrabold">کارت‌های بانکی چرخشی (کارت‌به‌کارت)</h3>
          <p className="text-[10px] text-slate-400">در هر درخواست شارژ، کارت مقصد به صورت چرخشی بین کارت‌های فعال تغییر می‌کند</p>
        </div>
      </div>

      <form onSubmit={handleAdd} className="space-y-2">
        <input
          dir="ltr"
          required
          placeholder="شماره کارت (مثلاً 6037-9975-9012-4810)"
          value={cardNumber}
          onChange={(e) => setCardNumber(e.target.value)}
          className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left tabular-nums"
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            required
            placeholder="نام صاحب کارت"
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px]"
          />
          <input
            placeholder="نام بانک (مثلاً ملی)"
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px]"
          />
        </div>
        <button
          disabled={busy}
          className="mp-btn-primary w-full h-9 rounded-xl text-[11.5px] font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" /> افزودن کارت به چرخش
        </button>
      </form>

      {cards.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {cards.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] bg-[#F8FAFC] dark:bg-slate-950">
              <div className="min-w-0">
                <p dir="ltr" className="font-mono font-bold tabular-nums truncate text-right">{c.card_number}</p>
                <p className="text-[10px] text-slate-400">{c.bank_name} • {c.owner_name}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => persist(cards.map((x) => (x.id === c.id ? { ...x, is_active: !x.is_active } : x)), 'وضعیت کارت تغییر کرد')}
                  className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                    c.is_active ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {c.is_active ? 'فعال' : 'خاموش'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => persist(cards.filter((x) => x.id !== c.id), 'کارت حذف شد')}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/10 text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
