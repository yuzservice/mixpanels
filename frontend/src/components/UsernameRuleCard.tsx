import { useEffect, useState } from 'react';
import { api, UsernameRule } from '../api/client';

interface Props {
  scope: 'global' | 'personal';
  title: string;
  subtitle: string;
  onNotify?: (type: 'ok' | 'err', msg: string) => void;
}

export default function UsernameRuleCard({ scope, title, subtitle, onNotify }: Props) {
  const [rule, setRule] = useState<UsernameRule>({
    prefix: '',
    suffix_mode: 'random_digits',
    suffix_value: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .getUsernameRule(scope)
      .then((res) => {
        if (res) {
          setRule({
            prefix: res.prefix || '',
            suffix_mode: res.suffix_mode || 'random_digits',
            suffix_value: res.suffix_value || '',
          });
        }
      })
      .catch(() => {
        // keep defaults
      });
  }, [scope]);

  const preview = (() => {
    const base = `${rule.prefix.trim()}ali`;
    if (rule.suffix_mode === 'none') return base;
    if (rule.suffix_mode === 'random_digits') return `${base}_4821`;
    if (rule.suffix_mode === 'custom') return `${base}${rule.suffix_value.trim()}`;
    return `${base}_a7f2`;
  })();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rule.prefix.trim()) {
      onNotify?.('err', 'وارد کردن پیشوند نام کاربری اجباری است.');
      return;
    }
    setSaving(true);
    try {
      await api.saveUsernameRule({ ...rule, scope });
      onNotify?.('ok', 'قالب نام کاربری ذخیره شد و روی کاربران جدید اعمال می‌شود.');
    } catch (err: unknown) {
      onNotify?.('err', err instanceof Error ? err.message : 'خطا در ذخیره قالب نام کاربری');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="rounded-[24px] border border-slate-800 bg-slate-900/75 p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-white">{title}</h3>
          <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>
        </div>
        <span dir="ltr" className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-bold text-indigo-300">
          {preview}
        </span>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-400">پیشوند (Prefix)</label>
          <input
            dir="ltr"
            value={rule.prefix}
            onChange={(e) => setRule((r) => ({ ...r, prefix: e.target.value }))}
            placeholder="مثلاً yuz_"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-left text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-400">پسوند (Suffix)</label>
          <select
            value={rule.suffix_mode}
            onChange={(e) =>
              setRule((r) => ({ ...r, suffix_mode: e.target.value as UsernameRule['suffix_mode'] }))
            }
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
          >
            <option value="random4">تصادفی حروف و عدد (_a7f2)</option>
            <option value="random_digits">تصادفی عددی (_4821)</option>
            <option value="custom">پسوند ثابت دلخواه</option>
            <option value="none">بدون پسوند</option>
          </select>
        </div>
        {rule.suffix_mode === 'custom' && (
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-400">متن پسوند ثابت</label>
            <input
              dir="ltr"
              value={rule.suffix_value}
              onChange={(e) => setRule((r) => ({ ...r, suffix_value: e.target.value }))}
              placeholder="مثلاً _vip"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-left text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>
        )}
      </div>

      <button
        disabled={saving}
        className="mp-btn-primary rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
      >
        {saving ? 'در حال ذخیره...' : 'ذخیره قالب نام کاربری'}
      </button>
    </form>
  );
}
