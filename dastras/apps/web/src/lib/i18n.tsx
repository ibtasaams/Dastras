'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

/**
 * Lightweight English/Urdu switch (Phase 9.1, first cut). The header toggle stores the choice,
 * sets <html lang dir>, and the shared chrome (header, home page, footer) reads strings from here.
 * Layouts use logical properties (ms/me/ps/pe) so they mirror in RTL. Prices stay Western digits.
 */
export type Lang = 'en' | 'ur';

const DICT = {
  'nav.post': { en: 'Post a task', ur: 'کام پوسٹ کریں' },
  'nav.browse': { en: 'Browse tasks', ur: 'کام تلاش کریں' },
  'nav.myTasks': { en: 'My tasks', ur: 'میرے کام' },
  'nav.messages': { en: 'Messages', ur: 'پیغامات' },
  'nav.notifications': { en: 'Notifications', ur: 'اطلاعات' },
  'nav.login': { en: 'Log in', ur: 'لاگ اِن' },
  'nav.profile': { en: 'My profile', ur: 'میری پروفائل' },
  'nav.becomeTasker': { en: 'Become a Tasker', ur: 'ٹاسکر بنیں' },
  'nav.editTasker': { en: 'Edit Tasker profile', ur: 'ٹاسکر پروفائل' },
  'nav.dashboard': { en: 'Tasker dashboard', ur: 'ٹاسکر ڈیش بورڈ' },
  'nav.payments': { en: 'Payments', ur: 'ادائیگیاں' },
  'nav.badges': { en: 'Badges & verification', ur: 'بیجز اور تصدیق' },
  'nav.settings': { en: 'Settings', ur: 'ترتیبات' },
  'nav.admin': { en: 'Admin console', ur: 'ایڈمن کنسول' },
  'nav.logout': { en: 'Log out', ur: 'لاگ آؤٹ' },
  'home.badge': {
    en: 'Trusted local help across Pakistan',
    ur: 'پورے پاکستان میں قابلِ اعتماد مقامی مدد',
  },
  'home.title': {
    en: 'Get local jobs done, within your reach.',
    ur: 'مقامی کام، آپ کی دسترس میں۔',
  },
  'home.sub': {
    en: 'Post what you need, get offers from local Taskers, and pay through a Protected Payment. The Tasker is paid only after you release it.',
    ur: 'اپنا کام بتائیں، مقامی ٹاسکرز سے آفرز لیں، اور محفوظ ادائیگی کریں۔ رقم ٹاسکر کو صرف آپ کی منظوری کے بعد ملتی ہے۔',
  },
  'home.ask': { en: 'What do you need done?', ur: 'آپ کو کیا کام کروانا ہے؟' },
  'home.placeholder': {
    en: 'e.g. Fix leaking kitchen tap',
    ur: 'مثلاً کچن کا ٹپکتا نلکا ٹھیک کریں',
  },
  'home.cta': { en: 'Get offers', ur: 'آفرز حاصل کریں' },
  'home.chip1': { en: 'Posting is free', ur: 'پوسٹ کرنا مفت ہے' },
  'home.chip2': { en: 'Protected Payment', ur: 'محفوظ ادائیگی' },
  'home.chip3': { en: 'Reviews from real jobs', ur: 'اصل کاموں کے ریویوز' },
  'home.popular': { en: 'Popular tasks', ur: 'مقبول کام' },
  'home.popularSub': {
    en: 'Pick a category to post a task in seconds.',
    ur: 'کیٹیگری چنیں اور سیکنڈوں میں کام پوسٹ کریں۔',
  },
  'home.recent': { en: 'Recently posted', ur: 'حال ہی میں پوسٹ کیے گئے' },
  'home.recentSub': {
    en: 'Real tasks people need done right now.',
    ur: 'اصل کام جو لوگ ابھی کروانا چاہتے ہیں۔',
  },
  'home.browseAll': { en: 'Browse all', ur: 'سب دیکھیں' },
  'home.how': { en: 'How Dastras protects you', ur: 'دسترس آپ کی حفاظت کیسے کرتا ہے' },
  'home.step1': { en: 'Post a task', ur: 'کام پوسٹ کریں' },
  'home.step1b': {
    en: 'Say what you need, when and where. Posting is free.',
    ur: 'بتائیں کیا، کب اور کہاں۔ پوسٹ کرنا مفت ہے۔',
  },
  'home.step2': { en: 'Choose an offer', ur: 'آفر چنیں' },
  'home.step2b': {
    en: 'Local Taskers send their price. Compare ratings, reviews and badges.',
    ur: 'مقامی ٹاسکرز اپنی قیمت بھیجتے ہیں۔ ریٹنگ، ریویوز اور بیجز کا موازنہ کریں۔',
  },
  'home.step3': { en: 'Pay protected', ur: 'محفوظ ادائیگی' },
  'home.step3b': {
    en: 'Your Protected Payment is held by a licensed payment partner, not paid out yet.',
    ur: 'آپ کی رقم لائسنس یافتہ پیمنٹ پارٹنر کے پاس محفوظ رہتی ہے۔',
  },
  'home.step4': { en: 'Release when done', ur: 'کام مکمل ہونے پر ادائیگی' },
  'home.step4b': {
    en: 'The Tasker asks for payment when the job is finished. You release it when you’re happy.',
    ur: 'کام مکمل ہونے پر ٹاسکر ادائیگی مانگتا ہے۔ آپ مطمئن ہوں تو رقم جاری کریں۔',
  },
  'home.protected': {
    en: 'Your payment is protected and held by a licensed payment partner until you release it.',
    ur: 'آپ کی رقم جاری کرنے تک لائسنس یافتہ پیمنٹ پارٹنر کے پاس محفوظ رہتی ہے۔',
  },
  'home.earn': { en: 'Earn money as a Tasker', ur: 'ٹاسکر بن کر کمائیں' },
  'home.earnSub': {
    en: 'Find tasks near you, send your own price, and get paid through Dastras.',
    ur: 'قریبی کام تلاش کریں، اپنی قیمت بھیجیں، اور دسترس کے ذریعے ادائیگی پائیں۔',
  },
  'home.earnCta': { en: 'Start earning', ur: 'کمانا شروع کریں' },
} as const;

export type TKey = keyof typeof DICT;

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (k: TKey) => string }>({
  lang: 'en',
  setLang: () => undefined,
  t: (k) => DICT[k].en,
});

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');

  useEffect(() => {
    // Restore after hydration (the server always renders English).
    const saved = window.localStorage.getItem('dastras-lang');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from localStorage
    if (saved === 'ur') setLangState('ur');
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.classList.toggle('lang-ur', lang === 'ur');
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    window.localStorage.setItem('dastras-lang', l);
    setLangState(l);
  }, []);
  const t = useCallback((k: TKey) => DICT[k][lang], [lang]);

  return <Ctx.Provider value={{ lang, setLang, t }}>{children}</Ctx.Provider>;
}

export const useLang = () => useContext(Ctx);

/** Translated text usable from server components. */
export function T({ k }: { k: TKey }) {
  return <>{useLang().t(k)}</>;
}

/** Header switch: اردو | EN (like the design). */
export function LangToggle({ className }: { className?: string }) {
  const { lang, setLang } = useLang();
  return (
    <div className={className} role="group" aria-label="Language">
      <button
        type="button"
        onClick={() => setLang('ur')}
        aria-pressed={lang === 'ur'}
        lang="ur"
        className={`font-urdu px-1 text-sm ${lang === 'ur' ? 'font-bold text-brand-600' : 'text-navy-700'}`}
      >
        اردو
      </button>
      <span className="text-line" aria-hidden>
        |
      </span>
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={`px-1 text-sm font-bold ${lang === 'en' ? 'text-brand-600' : 'text-navy-700'}`}
      >
        EN
      </button>
    </div>
  );
}
