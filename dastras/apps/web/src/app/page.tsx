import Image from 'next/image';
import Link from 'next/link';
import {
  BookOpen,
  Droplet,
  Paintbrush,
  ShieldCheck,
  Sparkles,
  Scissors,
  Wrench,
  Zap,
} from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { RecentTasks } from '@/components/tasks/recent-tasks';
import { T } from '@/lib/i18n';
import { HeroSearch } from '@/components/home/hero-search';

/** S01 · Home. */
const CATEGORIES = [
  { slug: 'electrician', en: 'Electrician', ur: 'الیکٹریشن', icon: Zap },
  { slug: 'plumbing', en: 'Plumber', ur: 'پلمبر', icon: Droplet },
  { slug: 'cleaning', en: 'Cleaning', ur: 'صفائی', icon: Sparkles },
  { slug: 'handyman', en: 'Handyman', ur: 'مستری', icon: Wrench },
  { slug: 'painting', en: 'Painting', ur: 'رنگ و روغن', icon: Paintbrush },
  { slug: 'beauty', en: 'Beauty', ur: 'بیوٹی پارلر', icon: Scissors },
  { slug: 'tutoring', en: 'Home Tutor', ur: 'ہوم ٹیوٹر', icon: BookOpen },
];

const STEPS = [
  { n: '01', title: 'home.step1', body: 'home.step1b' },
  { n: '02', title: 'home.step2', body: 'home.step2b' },
  { n: '03', title: 'home.step3', body: 'home.step3b' },
  { n: '04', title: 'home.step4', body: 'home.step4b' },
] as const;

export default function HomePage() {
  return (
    <>
      <section className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:py-20">
        <div className="flex flex-col justify-center">
          <span className="mb-5 w-fit rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-800">
            <T k="home.badge" />
          </span>
          <h1
            className="font-urdu text-left text-4xl text-navy-700 sm:text-5xl"
            lang="ur"
            dir="rtl"
          >
            ہر ہنر، آپ کی دسترس میں
          </h1>
          <p className="mt-2 text-2xl font-bold text-navy-700 sm:text-3xl">
            <T k="home.title" />
          </p>
          <p className="mt-4 max-w-xl text-muted">
            <T k="home.sub" />
          </p>

          <HeroSearch />

          <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium">
            {(['home.chip1', 'home.chip2', 'home.chip3'] as const).map((t) => (
              <span key={t} className="rounded-full bg-brand-100 px-3 py-1 text-brand-800">
                <T k={t} />
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-center rounded-[2rem] bg-navy-700 p-8 sm:p-12">
          <div className="flex flex-col items-center gap-5">
            <div className="rounded-3xl bg-white p-6 shadow-lg">
              <Image
                src="/logo-full.png"
                alt="Dastras logo"
                width={240}
                height={248}
                priority
                className="h-auto w-48 sm:w-60"
              />
            </div>
            <p className="font-urdu text-xl text-brand-200" lang="ur" dir="rtl">
              آپ کی رقم، کام مکمل ہونے تک محفوظ
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
        <h2 className="flex items-baseline gap-3 text-2xl font-bold text-navy-700">
          <T k="home.popular" />
          <span className="font-urdu text-xl font-normal text-brand-600" lang="ur">
            خدمات
          </span>
        </h2>
        <p className="mt-1 text-sm text-muted">
          <T k="home.popularSub" />
        </p>
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
          {CATEGORIES.map(({ slug, en, ur, icon: Icon }) => (
            <Link
              key={slug}
              href={`/post?category=${slug}`}
              className="group flex flex-col items-center gap-2 rounded-[var(--radius-card)] border border-line bg-white px-3 py-6 text-center transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <span className="flex size-12 items-center justify-center rounded-xl bg-navy-700 text-brand-500">
                <Icon className="size-6" aria-hidden />
              </span>
              <span className="font-semibold text-navy-700">{en}</span>
              <span className="font-urdu text-sm text-brand-600" lang="ur">
                {ur}
              </span>
            </Link>
          ))}
        </div>
      </section>

      <RecentTasks />

      <section className="bg-navy-700 text-white">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
          <h2 className="flex flex-wrap items-baseline gap-3 text-2xl font-bold">
            <T k="home.how" />
            <span className="font-urdu text-xl font-normal text-brand-500" lang="ur">
              کیسے کام کرتا ہے
            </span>
          </h2>
          <ol className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <li key={s.n}>
                <span className="text-3xl font-bold text-brand-500">{s.n}</span>
                <h3 className="mt-1 text-lg font-semibold">
                  <T k={s.title} />
                </h3>
                <p className="mt-2 text-sm text-navy-100">
                  <T k={s.body} />
                </p>
              </li>
            ))}
          </ol>
          <p className="mt-10 flex items-center gap-2 text-sm text-navy-100">
            <ShieldCheck className="size-4 text-brand-500" aria-hidden />
            <T k="home.protected" />
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 rounded-[2rem] border border-line bg-white p-8 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-2xl font-bold text-navy-700">
              <T k="home.earn" />
            </h2>
            <p className="mt-1 text-muted">
              <T k="home.earnSub" />
            </p>
          </div>
          <Link
            href="/login?intent=tasker"
            className={cn(buttonVariants({ variant: 'navy', size: 'lg' }))}
          >
            <T k="home.earnCta" />
          </Link>
        </div>
      </section>
    </>
  );
}
