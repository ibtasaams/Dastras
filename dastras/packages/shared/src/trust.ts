/**
 * Dastras Trust Score (sign-up innovation): one 0–100 number built only from real, checkable
 * signals, each with the next step to raise it. Shown during onboarding, on the dashboard and
 * on public profiles. No signal is self-declared except the profile basics (name, photo, bio).
 */
export interface TrustInput {
  phoneVerified: boolean;
  hasName: boolean;
  hasPhoto: boolean;
  hasEmail: boolean;
  idVerified: boolean;
  policeVerified: boolean;
  isTasker: boolean;
  hasSkills: boolean;
  hasBio: boolean;
  ratingCount: number;
  rating: number | null;
}

export interface TrustStep {
  key: string;
  label: string;
  points: number;
  done: boolean;
  /** Where the user goes to complete it. */
  href: string | null;
}

export interface TrustScore {
  score: number;
  level: 'New' | 'Basic' | 'Trusted' | 'Highly trusted';
  steps: TrustStep[];
}

export function trustScore(i: TrustInput): TrustScore {
  const reviewsPts = i.ratingCount >= 5 && (i.rating ?? 0) >= 4 ? 15 : i.ratingCount > 0 ? 8 : 0;
  const steps: TrustStep[] = [
    {
      key: 'phone',
      label: 'Mobile number verified',
      points: 15,
      done: i.phoneVerified,
      href: null,
    },
    { key: 'name', label: 'Full name added', points: 5, done: i.hasName, href: '/settings' },
    { key: 'photo', label: 'Profile photo', points: 10, done: i.hasPhoto, href: '/settings' },
    { key: 'email', label: 'Email for receipts', points: 5, done: i.hasEmail, href: '/settings' },
    {
      key: 'id',
      label: 'CNIC verified (ID badge)',
      points: 25,
      done: i.idVerified,
      href: '/verification',
    },
    {
      key: 'police',
      label: 'Police character certificate',
      points: 10,
      done: i.policeVerified,
      href: '/verification',
    },
    ...(i.isTasker
      ? [
          {
            key: 'skills',
            label: 'Skills and an “About me”',
            points: 5,
            done: i.hasSkills && i.hasBio,
            href: '/tasker/setup',
          },
        ]
      : []),
    {
      key: 'reviews',
      label: 'Good reviews from real jobs',
      points: 15,
      done: reviewsPts === 15,
      href: null,
    },
  ];
  const max = steps.reduce((a, s) => a + s.points, 0);
  const got =
    steps.filter((s) => s.done && s.key !== 'reviews').reduce((a, s) => a + s.points, 0) +
    reviewsPts;
  const score = Math.round((got / max) * 100);
  const level =
    score >= 80 ? 'Highly trusted' : score >= 55 ? 'Trusted' : score >= 30 ? 'Basic' : 'New';
  return { score, level, steps };
}

/** Pakistani mobile network from the 03xx prefix (shown on the login screen). */
export function mobileNetwork(phone: string): string | null {
  const d = phone.replace(/\D/g, '');
  const local = d.startsWith('92') ? `0${d.slice(2)}` : d;
  if (!/^03\d{2}/.test(local)) return null;
  const p = Number(local.slice(2, 4));
  if (p >= 0 && p <= 9) return 'Jazz';
  if (p >= 10 && p <= 19) return 'Zong';
  if (p >= 20 && p <= 29) return 'Jazz';
  if (p >= 30 && p <= 39) return 'Ufone';
  if (p >= 40 && p <= 49) return 'Telenor';
  if (p === 55) return 'Ufone';
  return null;
}

/** Age in whole years on `today` from a YYYY-MM-DD date of birth. */
export function ageOn(dob: string, today = new Date()): number {
  const [y, m, d] = dob.split('-').map(Number) as [number, number, number];
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age--;
  return age;
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const SPOKEN_LANGUAGES = [
  'Urdu',
  'English',
  'Punjabi',
  'Pashto',
  'Sindhi',
  'Saraiki',
  'Balochi',
] as const;
export const TRANSPORT = ['Motorbike', 'Car', 'Public transport', 'Walk'] as const;
