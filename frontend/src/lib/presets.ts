export interface PresetPackage {
  id: string;
  title: string;
  gb: number;
  days: number;
  forCreate: boolean;
  forRenew: boolean;
}

const STORAGE_KEY = 'mixpanels_preset_packages_v1';

export const DEFAULT_PRESET_PACKAGES: PresetPackage[] = [
  { id: 'pkg1', title: 'اقتصادی ماهانه', gb: 20, days: 30, forCreate: true, forRenew: true },
  { id: 'pkg2', title: 'نقره‌ای ماهانه', gb: 50, days: 30, forCreate: true, forRenew: true },
  { id: 'pkg3', title: 'طلایی ماهانه', gb: 100, days: 30, forCreate: true, forRenew: true },
  { id: 'pkg4', title: 'سه‌ماهه ویژه', gb: 100, days: 90, forCreate: true, forRenew: true },
  { id: 'pkg5', title: 'حجم اضافه ۲۰ گیگ', gb: 20, days: 0, forCreate: false, forRenew: true },
];

export function loadPresetPackages(): PresetPackage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PRESET_PACKAGES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PRESET_PACKAGES;
}

export function savePresetPackages(list: PresetPackage[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}
