import Image from 'next/image';
import Link from 'next/link';

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-3" aria-label="Dastras home">
      <Image src="/logo-mark.png" alt="" width={44} height={44} className="rounded-full" priority />
      <span className="flex flex-col leading-none">
        <span className="text-xl font-bold text-navy-700">Dastras</span>
        <span className="font-urdu text-left text-sm text-brand-600" lang="ur" dir="rtl">
          دسترس
        </span>
      </span>
    </Link>
  );
}
