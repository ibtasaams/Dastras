/**
 * Idempotent seed (Phase 1): fee_rules v1, 2-level categories with Urdu names + PKR bands,
 * demo users (Ayesha, 3 Taskers, admin) and their MockWallet funding.
 * Used by `pnpm db:seed` and by the test suite.
 */
import { sql, type Kysely } from 'kysely';
import { findArea, rupees } from '@dastras/shared';
import type { Database } from './types';
import { PK_FEE_RULES_V1 } from '../modules/payments/fee-defaults';
import { seedDemoTasks } from './seed-tasks';
import { MOCK_WALLET_START_BALANCE } from '../modules/payments/mock-wallet';

type Executor = Kysely<Database>;

interface Sub {
  slug: string;
  en: string;
  ur: string;
  min: number; // whole rupees
  max: number;
}
interface Cat extends Sub {
  icon: string;
  keywords: string[];
  subs: Sub[];
}

export const CATEGORY_SEED: Cat[] = [
  {
    slug: 'cleaning',
    en: 'Cleaning',
    ur: 'صفائی',
    icon: 'sparkles',
    min: 1500,
    max: 20000,
    keywords: ['clean', 'cleaning', 'safai', 'jharu', 'pocha', 'maid', 'dust', 'wash'],
    subs: [
      { slug: 'house-cleaning', en: 'House cleaning', ur: 'گھر کی صفائی', min: 1500, max: 8000 },
      { slug: 'deep-cleaning', en: 'Deep cleaning', ur: 'مکمل صفائی', min: 4000, max: 20000 },
      {
        slug: 'sofa-carpet-cleaning',
        en: 'Sofa & carpet cleaning',
        ur: 'صوفہ و قالین کی صفائی',
        min: 2000,
        max: 10000,
      },
      {
        slug: 'water-tank-cleaning',
        en: 'Water tank cleaning',
        ur: 'پانی کی ٹنکی کی صفائی',
        min: 1500,
        max: 6000,
      },
    ],
  },
  {
    slug: 'plumbing',
    en: 'Plumbing',
    ur: 'پلمبنگ',
    icon: 'droplet',
    min: 800,
    max: 20000,
    keywords: [
      'plumber',
      'plumbing',
      'tap',
      'leak',
      'leaking',
      'pipe',
      'nalka',
      'geyser',
      'flush',
      'drain',
      'commode',
      'sink',
    ],
    subs: [
      {
        slug: 'tap-leak-repair',
        en: 'Tap & leak repair',
        ur: 'نلکا اور لیکیج مرمت',
        min: 800,
        max: 4000,
      },
      { slug: 'pipe-fitting', en: 'Pipe fitting', ur: 'پائپ فٹنگ', min: 1500, max: 15000 },
      {
        slug: 'bathroom-fittings',
        en: 'Bathroom fittings',
        ur: 'باتھ روم فٹنگ',
        min: 2000,
        max: 20000,
      },
      {
        slug: 'water-pump',
        en: 'Water pump & motor',
        ur: 'واٹر پمپ اور موٹر',
        min: 1500,
        max: 10000,
      },
    ],
  },
  {
    slug: 'electrician',
    en: 'Electrician',
    ur: 'الیکٹریشن',
    icon: 'zap',
    min: 800,
    max: 15000,
    keywords: [
      'electrician',
      'electric',
      'wiring',
      'bijli',
      'fan',
      'pankha',
      'switch',
      'light',
      'ups',
      'inverter',
      'socket',
      'board',
    ],
    subs: [
      { slug: 'wiring-repair', en: 'Wiring repair', ur: 'وائرنگ مرمت', min: 1000, max: 10000 },
      { slug: 'fan-installation', en: 'Fan installation', ur: 'پنکھا لگانا', min: 800, max: 3000 },
      {
        slug: 'ups-inverter',
        en: 'UPS & inverter',
        ur: 'یو پی ایس اور انورٹر',
        min: 1500,
        max: 8000,
      },
      { slug: 'db-board', en: 'DB board & breakers', ur: 'ڈی بی بورڈ', min: 2000, max: 15000 },
    ],
  },
  {
    slug: 'handyman',
    en: 'Handyman',
    ur: 'مستری',
    icon: 'wrench',
    min: 800,
    max: 6000,
    keywords: ['handyman', 'mistri', 'fix', 'repair', 'mount', 'hang', 'assemble', 'lock', 'drill'],
    subs: [
      {
        slug: 'furniture-assembly',
        en: 'Furniture assembly',
        ur: 'فرنیچر جوڑنا',
        min: 1000,
        max: 6000,
      },
      {
        slug: 'wall-mounting',
        en: 'TV & wall mounting',
        ur: 'ٹی وی اور دیوار پر نصب',
        min: 800,
        max: 4000,
      },
      {
        slug: 'door-lock-repair',
        en: 'Door & lock repair',
        ur: 'دروازہ اور تالا مرمت',
        min: 800,
        max: 5000,
      },
    ],
  },
  {
    slug: 'moving',
    en: 'Moving',
    ur: 'شفٹنگ',
    icon: 'truck',
    min: 1500,
    max: 60000,
    keywords: [
      'move',
      'moving',
      'shifting',
      'shift',
      'loader',
      'mazdoor',
      'truck',
      'pickup',
      'sofa',
    ],
    subs: [
      { slug: 'house-shifting', en: 'House shifting', ur: 'گھر کی شفٹنگ', min: 8000, max: 60000 },
      {
        slug: 'furniture-moving',
        en: 'Furniture moving',
        ur: 'فرنیچر منتقلی',
        min: 2500,
        max: 15000,
      },
      { slug: 'loading-labour', en: 'Loading labour', ur: 'لوڈنگ مزدور', min: 1500, max: 8000 },
    ],
  },
  {
    slug: 'ac-repair',
    en: 'AC repair',
    ur: 'اے سی مرمت',
    icon: 'snowflake',
    min: 2000,
    max: 12000,
    keywords: [
      'ac',
      'aircon',
      'air conditioner',
      'split',
      'gas',
      'cooling',
      'service',
      'inverter ac',
    ],
    subs: [
      { slug: 'ac-service', en: 'AC service', ur: 'اے سی سروس', min: 2000, max: 6000 },
      { slug: 'ac-installation', en: 'AC installation', ur: 'اے سی تنصیب', min: 3500, max: 12000 },
      { slug: 'ac-gas-refill', en: 'Gas refill', ur: 'گیس ری فل', min: 3000, max: 9000 },
    ],
  },
  {
    slug: 'painting',
    en: 'Painting',
    ur: 'رنگ و روغن',
    icon: 'paintbrush',
    min: 2000,
    max: 150000,
    keywords: [
      'paint',
      'painting',
      'painter',
      'rang',
      'colour',
      'color',
      'wall',
      'distemper',
      'polish',
    ],
    subs: [
      { slug: 'room-painting', en: 'Room painting', ur: 'کمرے کا رنگ', min: 8000, max: 40000 },
      { slug: 'touch-up', en: 'Touch-up & patching', ur: 'ٹچ اپ', min: 2000, max: 10000 },
      {
        slug: 'exterior-painting',
        en: 'Exterior painting',
        ur: 'بیرونی رنگ',
        min: 20000,
        max: 150000,
      },
    ],
  },
  {
    slug: 'carpentry',
    en: 'Carpentry',
    ur: 'بڑھئی',
    icon: 'hammer',
    min: 1000,
    max: 80000,
    keywords: [
      'carpenter',
      'carpentry',
      'tarkhan',
      'wood',
      'wardrobe',
      'cabinet',
      'door',
      'almari',
    ],
    subs: [
      {
        slug: 'furniture-repair',
        en: 'Furniture repair',
        ur: 'فرنیچر مرمت',
        min: 1000,
        max: 10000,
      },
      { slug: 'custom-woodwork', en: 'Custom woodwork', ur: 'لکڑی کا کام', min: 5000, max: 80000 },
      {
        slug: 'door-window',
        en: 'Doors & windows',
        ur: 'دروازے اور کھڑکیاں',
        min: 1500,
        max: 15000,
      },
    ],
  },
  {
    slug: 'tutoring',
    en: 'Tutoring',
    ur: 'ٹیوشن',
    icon: 'book-open',
    min: 1500,
    max: 30000,
    keywords: [
      'tutor',
      'tuition',
      'teacher',
      'teach',
      'math',
      'english',
      'quran',
      'exam',
      'o level',
      'matric',
    ],
    subs: [
      { slug: 'school-tutoring', en: 'School tutoring', ur: 'اسکول ٹیوشن', min: 1500, max: 25000 },
      { slug: 'quran-teaching', en: 'Quran teaching', ur: 'قرآن کی تعلیم', min: 3000, max: 15000 },
      { slug: 'exam-prep', en: 'Exam preparation', ur: 'امتحان کی تیاری', min: 3000, max: 30000 },
    ],
  },
  {
    slug: 'delivery',
    en: 'Delivery',
    ur: 'ڈلیوری',
    icon: 'package',
    min: 300,
    max: 3000,
    keywords: [
      'deliver',
      'delivery',
      'pick up',
      'pickup',
      'drop',
      'parcel',
      'courier',
      'grocery',
      'sauda',
    ],
    subs: [
      { slug: 'parcel-delivery', en: 'Parcel delivery', ur: 'پارسل ڈلیوری', min: 300, max: 2500 },
      { slug: 'grocery-pickup', en: 'Grocery pickup', ur: 'سودا سلف', min: 500, max: 3000 },
      {
        slug: 'document-delivery',
        en: 'Document delivery',
        ur: 'دستاویز ڈلیوری',
        min: 300,
        max: 2000,
      },
    ],
  },
  {
    slug: 'online-it',
    en: 'Online & IT',
    ur: 'آن لائن اور آئی ٹی',
    icon: 'laptop',
    min: 1000,
    max: 200000,
    keywords: [
      'website',
      'web',
      'logo',
      'design',
      'computer',
      'laptop',
      'software',
      'data entry',
      'app',
      'wordpress',
    ],
    subs: [
      {
        slug: 'web-development',
        en: 'Web development',
        ur: 'ویب ڈویلپمنٹ',
        min: 10000,
        max: 200000,
      },
      { slug: 'graphic-design', en: 'Graphic design', ur: 'گرافک ڈیزائن', min: 2000, max: 40000 },
      { slug: 'computer-repair', en: 'Computer repair', ur: 'کمپیوٹر مرمت', min: 1000, max: 10000 },
      { slug: 'data-entry', en: 'Data entry', ur: 'ڈیٹا انٹری', min: 1500, max: 20000 },
    ],
  },
  {
    slug: 'beauty',
    en: 'Beauty',
    ur: 'بیوٹی',
    icon: 'scissors',
    min: 2000,
    max: 80000,
    keywords: [
      'makeup',
      'bridal',
      'parlour',
      'parlor',
      'mehndi',
      'henna',
      'facial',
      'salon',
      'hair',
    ],
    subs: [
      { slug: 'bridal-makeup', en: 'Bridal makeup', ur: 'برائیڈل میک اپ', min: 15000, max: 80000 },
      { slug: 'salon-at-home', en: 'Salon at home', ur: 'گھر پر سیلون', min: 2000, max: 12000 },
      { slug: 'mehndi', en: 'Mehndi', ur: 'مہندی', min: 2500, max: 15000 },
    ],
  },
];

interface DemoUser {
  key: string;
  phone: string;
  first: string;
  last: string;
  area: string;
  roles?: string[];
  tasker?: {
    bio: string;
    skills: string[];
    idVerified: boolean;
    ratingSum: number;
    ratingCount: number;
    tasksCompleted: number;
  };
}

export const DEMO_USERS: DemoUser[] = [
  {
    key: 'admin',
    phone: '+923001110000',
    first: 'Dastras',
    last: 'Admin',
    area: 'Blue Area',
    roles: ['super', 'admin'],
  },
  { key: 'ayesha', phone: '+923001110001', first: 'Ayesha', last: 'Khan', area: 'G-11' },
  { key: 'hamza', phone: '+923001110005', first: 'Hamza', last: 'Ali', area: 'F-10' },
  { key: 'sana', phone: '+923001110006', first: 'Sana', last: 'Malik', area: 'E-11' },
  { key: 'fatima', phone: '+923001110007', first: 'Fatima', last: 'Noor', area: 'Satellite Town' },
  {
    key: 'bilal',
    phone: '+923001110002',
    first: 'Bilal',
    last: 'Ahmed',
    area: 'G-10',
    tasker: {
      bio: 'Licensed electrician and plumber with 8 years of home repair work across Islamabad. Neat work, fair prices.',
      skills: ['electrician', 'plumbing', 'ac-repair'],
      idVerified: true,
      ratingSum: 116,
      ratingCount: 24,
      tasksCompleted: 26,
    },
  },
  {
    key: 'imran',
    phone: '+923001110003',
    first: 'Imran',
    last: 'Khan',
    area: 'F-8',
    tasker: {
      bio: 'Plumbing and handyman jobs: leaks, fittings, furniture assembly. Usually available the same day.',
      skills: ['plumbing', 'handyman', 'carpentry'],
      idVerified: false,
      ratingSum: 40,
      ratingCount: 9,
      tasksCompleted: 10,
    },
  },
  {
    key: 'usman',
    phone: '+923001110004',
    first: 'Usman',
    last: 'Tariq',
    area: 'I-8',
    tasker: {
      bio: 'New on Dastras. Trained plumber (NAVTTC), careful and on time.',
      skills: ['plumbing', 'cleaning'],
      idVerified: false,
      ratingSum: 0,
      ratingCount: 0,
      tasksCompleted: 0,
    },
  },
];

const point = (lat: number, lng: number) =>
  sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;

export async function seedFeeRules(db: Executor): Promise<void> {
  const rows = Object.entries(PK_FEE_RULES_V1).map(([kind, params]) => ({
    version: 1,
    kind: kind as 'connection_band' | 'tier' | 'repeat' | 'cancellation' | 'limits',
    params: JSON.stringify(params),
    effective_from: new Date('2026-01-01T00:00:00Z'),
  }));
  await db
    .insertInto('fee_rules')
    .values(rows)
    .onConflict((oc) => oc.columns(['version', 'kind']).doNothing())
    .execute();
}

/** Batched upserts: a handful of round-trips, because the hosted DB is ~280 ms away. */
export async function seedCategories(db: Executor): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const parents = await db
    .insertInto('categories')
    .values(
      CATEGORY_SEED.map((cat, i) => ({
        slug: cat.slug,
        name_en: cat.en,
        name_ur: cat.ur,
        icon: cat.icon,
        keywords: cat.keywords,
        budget_min: rupees(cat.min),
        budget_max: rupees(cat.max),
        sort: i,
      })),
    )
    .onConflict((oc) =>
      oc.column('slug').doUpdateSet((eb) => ({
        name_en: eb.ref('excluded.name_en'),
        name_ur: eb.ref('excluded.name_ur'),
        icon: eb.ref('excluded.icon'),
        keywords: eb.ref('excluded.keywords'),
        budget_min: eb.ref('excluded.budget_min'),
        budget_max: eb.ref('excluded.budget_max'),
        sort: eb.ref('excluded.sort'),
      })),
    )
    .returning(['id', 'slug'])
    .execute();
  for (const p of parents) ids.set(p.slug, p.id);

  const children = await db
    .insertInto('categories')
    .values(
      CATEGORY_SEED.flatMap((cat) =>
        cat.subs.map((sub, i) => ({
          parent_id: ids.get(cat.slug)!,
          slug: sub.slug,
          name_en: sub.en,
          name_ur: sub.ur,
          budget_min: rupees(sub.min),
          budget_max: rupees(sub.max),
          sort: i,
        })),
      ),
    )
    .onConflict((oc) =>
      oc.column('slug').doUpdateSet((eb) => ({
        parent_id: eb.ref('excluded.parent_id'),
        name_en: eb.ref('excluded.name_en'),
        name_ur: eb.ref('excluded.name_ur'),
        budget_min: eb.ref('excluded.budget_min'),
        budget_max: eb.ref('excluded.budget_max'),
        sort: eb.ref('excluded.sort'),
      })),
    )
    .returning(['id', 'slug'])
    .execute();
  for (const c of children) ids.set(c.slug, c.id);
  return ids;
}

export async function seedDemoUsers(db: Executor): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const rows = await db
    .insertInto('users')
    .values(
      DEMO_USERS.map((u) => {
        const area = findArea(u.area);
        if (!area) throw new Error(`Unknown seed area ${u.area}`);
        return {
          phone: u.phone,
          first_name: u.first,
          last_name: u.last,
          area_text: `${area.name}, ${area.city}`,
          city: area.city,
          home_geo: point(area.lat, area.lng),
          roles: u.roles ?? [],
          intent: u.tasker ? ('both' as const) : ('customer' as const),
          terms_accepted_at: new Date(),
          onboarded_at: new Date(),
        };
      }),
    )
    .onConflict((oc) =>
      oc.column('phone').doUpdateSet((eb) => ({
        first_name: eb.ref('excluded.first_name'),
        last_name: eb.ref('excluded.last_name'),
        area_text: eb.ref('excluded.area_text'),
        city: eb.ref('excluded.city'),
        home_geo: eb.ref('excluded.home_geo'),
        roles: eb.ref('excluded.roles'),
      })),
    )
    .returning(['id', 'phone'])
    .execute();
  const byPhone = new Map(rows.map((r) => [r.phone, r.id]));
  for (const u of DEMO_USERS) ids.set(u.key, byPhone.get(u.phone)!);
  const idOf = (u: DemoUser) => byPhone.get(u.phone)!;

  await db
    .insertInto('user_stats')
    .values(
      DEMO_USERS.flatMap((u) =>
        (['customer', 'tasker'] as const).map((role) => ({
          user_id: idOf(u),
          role,
          last20: '[]',
          category_counts: '{}',
          ...(role === 'tasker' && u.tasker
            ? {
                rating_sum: u.tasker.ratingSum,
                rating_count: u.tasker.ratingCount,
                tasks_completed: u.tasker.tasksCompleted,
              }
            : {}),
        })),
      ),
    )
    .onConflict((oc) =>
      oc.columns(['user_id', 'role']).doUpdateSet((eb) => ({
        rating_sum: eb.ref('excluded.rating_sum'),
        rating_count: eb.ref('excluded.rating_count'),
        tasks_completed: eb.ref('excluded.tasks_completed'),
      })),
    )
    .execute();

  const taskers = DEMO_USERS.filter((u) => u.tasker);
  await db
    .insertInto('tasker_profiles')
    .values(
      taskers.map((u) => ({
        user_id: idOf(u),
        bio: u.tasker!.bio,
        skills: u.tasker!.skills,
        languages: ['Urdu', 'English'],
        id_verified: u.tasker!.idVerified,
        setup_completed_at: new Date(),
      })),
    )
    .onConflict((oc) =>
      oc.column('user_id').doUpdateSet((eb) => ({
        bio: eb.ref('excluded.bio'),
        skills: eb.ref('excluded.skills'),
        id_verified: eb.ref('excluded.id_verified'),
      })),
    )
    .execute();

  // Same rows MockWallet.fund() would write, in one statement.
  await db
    .insertInto('mock_wallet_txns')
    .values(
      DEMO_USERS.map((u) => ({
        user_id: idOf(u),
        kind: 'fund' as const,
        amount: MOCK_WALLET_START_BALANCE,
        idempotency_key: `seed-fund:${u.phone}`,
      })),
    )
    .onConflict((oc) => oc.column('idempotency_key').doNothing())
    .execute();
  return ids;
}

export async function seedAll(
  db: Executor,
  opts: { demoTasks?: boolean } = {},
): Promise<{ categories: Map<string, string>; users: Map<string, string>; tasks: number }> {
  return db.transaction().execute(async (trx) => {
    await seedFeeRules(trx);
    const categories = await seedCategories(trx);
    const users = await seedDemoUsers(trx);
    const tasks = opts.demoTasks ? await seedDemoTasks(trx, users, categories) : 0;
    return { categories, users, tasks };
  });
}
