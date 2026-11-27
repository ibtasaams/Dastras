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
  { n: '01', title: 'Post a task', body: 'Say what you need, when and where. Posting is free.' },
  {
    n: '02',
    title: 'Choose an offer',
    body: 'Local Taskers send their price. Compare ratings, reviews and badges.',
  },
  {
    n: '03',
    title: 'Pay protected',
    body: 'Your Protected Payment is held by a licensed payment partner, not paid out yet.',
  },
  {
    n: '04',
    title: 'Release when done',
    body: 'The Tasker asks for payment when the job is finished. You release it when you’re happy.',
  },
];

export default function HomePage() {
  return (
    <>
      <section className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:py-20">
        <div className="flex flex-col justify-center">
          <span className="mb-5 w-fit rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-800">
            Trusted local help across Pakistan
          </span>
          <h1
            className="font-urdu text-left text-4xl text-navy-700 sm:text-5xl"
            lang="ur"
            dir="rtl"
          >
            ہر ہنر، آپ کی دسترس میں
          </h1>
          <p className="mt-2 text-2xl font-bold text-navy-700 sm:text-3xl">
            Get local jobs done, within your reach.
          </p>
          <p className="mt-4 max-w-xl text-muted">
            Post what you need, get offers from local Taskers, and pay through a Protected Payment.
            The Tasker is paid only after you release it.
          </p>

          <form
            action="/post"
            className="mt-7 flex flex-col gap-3 rounded-2xl border border-line bg-white p-3 shadow-sm sm:flex-row"
          >
            <label className="flex-1 px-3 py-1">
              <span className="block text-xs text-muted">What do you need done?</span>
              <input
                name="title"
                required
                minLength={3}
                placeholder="e.g. Fix leaking kitchen tap"
                className="w-full bg-transparent text-lg font-semibold text-navy-700 outline-none placeholder:font-normal placeholder:text-muted/70"
              />
            </label>
            <button type="submit" className={cn(buttonVariants({ size: 'lg' }))}>
              Get offers
            </button>
          </form>

          <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium">
            {['Posting is free', 'Protected Payment', 'Reviews from real jobs'].map((t) => (
              <span key={t} className="rounded-full bg-brand-100 px-3 py-1 text-brand-800">
                {t}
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
          Popular tasks
          <span className="font-urdu text-xl font-normal text-brand-600" lang="ur">
            خدمات
          </span>
        </h2>
        <p className="mt-1 text-sm text-muted">Pick a category to post a task in seconds.</p>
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
            How Dastras protects you
            <span className="font-urdu text-xl font-normal text-brand-500" lang="ur">
              کیسے کام کرتا ہے
            </span>
          </h2>
          <ol className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <li key={s.n}>
                <span className="text-3xl font-bold text-brand-500">{s.n}</span>
                <h3 className="mt-1 text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm text-navy-100">{s.body}</p>
              </li>
            ))}
          </ol>
          <p className="mt-10 flex items-center gap-2 text-sm text-navy-100">
            <ShieldCheck className="size-4 text-brand-500" aria-hidden />
            Your payment is protected and held by a licensed payment partner until you release it.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 rounded-[2rem] border border-line bg-white p-8 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-2xl font-bold text-navy-700">Earn money as a Tasker</h2>
            <p className="mt-1 text-muted">
              Find tasks near you, send your own price, and get paid through Dastras.
            </p>
          </div>
          <Link
            href="/login?intent=tasker"
            className={cn(buttonVariants({ variant: 'navy', size: 'lg' }))}
          >
            Start earning
          </Link>
        </div>
      </section>
    </>
  );
}
