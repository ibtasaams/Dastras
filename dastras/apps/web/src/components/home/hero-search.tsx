'use client';

import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { useLang } from '@/lib/i18n';

/** S01 hero: "What do you need done?" → the post wizard with the title filled in. */
export function HeroSearch() {
  const { t } = useLang();
  return (
    <form
      action="/post"
      className="mt-7 flex flex-col gap-3 rounded-2xl border border-line bg-white p-3 shadow-sm sm:flex-row"
    >
      <label className="flex-1 px-3 py-1">
        <span className="block text-xs text-muted">{t('home.ask')}</span>
        <input
          name="title"
          required
          minLength={3}
          placeholder={t('home.placeholder')}
          className="w-full bg-transparent text-lg font-semibold text-navy-700 outline-none placeholder:font-normal placeholder:text-muted/70"
        />
      </label>
      <button type="submit" className={cn(buttonVariants({ size: 'lg' }))}>
        {t('home.cta')}
      </button>
    </form>
  );
}
