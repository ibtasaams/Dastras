/**
 * Demo history (pnpm db:demo-history, Phase 10.1): finished jobs for the demo users, created
 * through the real HTTP routes in-process (post → offer → accept & pay → request payment →
 * release → both reviews → payout run). Nothing is inserted behind the API's back, so the
 * ledger, tiers, reviews, payouts and completion stats are all genuine and balanced.
 * Idempotent: jobs whose title already exists as a CLOSED task for that owner are skipped.
 */
import request from 'supertest';
import { createDb, createPool } from '../src/db/client';
import { createApp } from '../src/http/app';
import { MemoryKV } from '../src/lib/kv';
import { ConsoleSms } from '../src/adapters/sms';
import { LocalDiskStorage } from '../src/adapters/storage';
import { runPayouts } from '../src/modules/payments/completion';
import { trialBalance } from '../src/modules/payments/ledger';

const PHONES = {
  ayesha: '03001110001',
  bilal: '03001110002',
  imran: '03001110003',
  hamza: '03001110005',
  sana: '03001110006',
  fatima: '03001110007',
} as const;
type Who = keyof typeof PHONES;

const JOBS: {
  owner: Who;
  tasker: Who;
  title: string;
  details: string;
  cat: string;
  price: number;
  ownerStars: number;
  ownerReview: string;
  taskerReview: string;
}[] = [
  {
    owner: 'ayesha',
    tasker: 'bilal',
    title: 'Fix leaking bathroom tap',
    details: 'Bathroom basin tap drips all night. Needs a new washer or cartridge.',
    cat: 'tap-leak-repair',
    price: 2000,
    ownerStars: 5,
    ownerReview: 'Fixed on time, very clean work.',
    taskerReview: 'Clear instructions and paid quickly. Thank you!',
  },
  {
    owner: 'hamza',
    tasker: 'bilal',
    title: 'Replace capacitors in 3 ceiling fans',
    details: 'Three ceiling fans are running slowly. Probably the capacitors need changing.',
    cat: 'fan-installation',
    price: 3500,
    ownerStars: 5,
    ownerReview: 'Quick and tidy. Fans are like new.',
    taskerReview: 'Friendly customer, everything was ready.',
  },
  {
    owner: 'sana',
    tasker: 'bilal',
    title: 'Main breaker keeps tripping at night',
    details:
      'The main breaker trips whenever the AC and the iron run together. Please check the DB.',
    cat: 'db-board',
    price: 4500,
    ownerStars: 5,
    ownerReview: 'Found the loose connection in minutes. Explained everything.',
    taskerReview: 'Great to work with.',
  },
  {
    owner: 'fatima',
    tasker: 'bilal',
    title: 'Service two split AC units before summer',
    details: 'Two 1.5 ton split ACs need a full service: filters, coils and gas pressure check.',
    cat: 'ac-service',
    price: 6000,
    ownerStars: 4,
    ownerReview: 'Good service, came an hour late but called ahead.',
    taskerReview: 'Easy access to both units, paid on time.',
  },
  {
    owner: 'hamza',
    tasker: 'imran',
    title: 'Assemble wardrobe and study table',
    details: 'Flat-pack wardrobe (3 door) and a study table need assembling in the bedroom.',
    cat: 'furniture-assembly',
    price: 5000,
    ownerStars: 5,
    ownerReview: 'Solid work, cleaned up after.',
    taskerReview: 'All parts were there, smooth job.',
  },
  {
    owner: 'sana',
    tasker: 'imran',
    title: 'Kitchen sink drain is blocked',
    details: 'Kitchen sink drains very slowly. Needs the trap cleaned or the pipe cleared.',
    cat: 'pipe-fitting',
    price: 2500,
    ownerStars: 4,
    ownerReview: 'Sorted it, fair price.',
    taskerReview: 'Polite and clear about the problem.',
  },
];

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set.');
  const db = createDb(createPool(url, 6));
  const app = createApp({
    db,
    kv: new MemoryKV(),
    sms: new ConsoleSms(),
    storage: new LocalDiskStorage('./uploads', './private-uploads', 'http://localhost:4000'),
    emit: () => undefined,
    config: {
      nodeEnv: 'development',
      webOrigin: 'http://localhost:3000',
      jwtAccessSecret: process.env.JWT_ACCESS_SECRET ?? 'demo-history-secret',
      jwtRefreshSecret: process.env.JWT_REFRESH_SECRET ?? 'demo-history-secret-2',
      otpTestMode: true,
      cookieSecure: false,
      uploadDir: './uploads',
    },
  });
  const tok: Partial<Record<Who, string>> = {};
  const as = (w: Who) => ({ Authorization: `Bearer ${tok[w]}` });
  const ok = (r: request.Response, what: string) => {
    if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`);
    return r;
  };

  try {
    for (const w of Object.keys(PHONES) as Who[]) {
      await request(app).post('/api/v1/auth/otp/send').send({ phone: PHONES[w] });
      const r = ok(
        await request(app)
          .post('/api/v1/auth/otp/verify')
          .send({ phone: PHONES[w], code: '123456', acceptTerms: true }),
        `login ${w}`,
      );
      tok[w] = r.body.accessToken;
    }
    const cats = new Map(
      (await db.selectFrom('categories').select(['id', 'slug']).execute()).map((c) => [
        c.slug,
        c.id,
      ]),
    );

    let made = 0;
    for (const j of JOBS) {
      const ownerId = (
        await db
          .selectFrom('users')
          .select('id')
          .where('phone', '=', `+92${PHONES[j.owner].slice(1)}`)
          .executeTakeFirstOrThrow()
      ).id;
      const exists = await db
        .selectFrom('tasks')
        .select('id')
        .where('owner_id', '=', ownerId)
        .where('title', '=', j.title)
        .where('status', '=', 'CLOSED')
        .executeTakeFirst();
      if (exists) continue;

      const d = ok(
        await request(app)
          .post('/api/v1/tasks')
          .set(as(j.owner))
          .send({
            title: j.title,
            details: j.details,
            categoryId: cats.get(j.cat) ?? null,
            dateType: 'flexible',
            isOnline: true,
            budget: j.price,
          }),
        'draft',
      );
      const taskId = d.body.id as string;
      ok(await request(app).post(`/api/v1/tasks/${taskId}/post`).set(as(j.owner)), 'post');
      const o = ok(
        await request(app)
          .post(`/api/v1/tasks/${taskId}/offers`)
          .set(as(j.tasker))
          .send({ amount: j.price, message: 'Happy to help. I can come this week.' }),
        'offer',
      );
      ok(
        await request(app)
          .post(`/api/v1/tasks/${taskId}/accept`)
          .set(as(j.owner))
          .set('Idempotency-Key', `history-accept-${taskId}`)
          .send({ offerId: o.body.mine.id }),
        'accept',
      );
      ok(
        await request(app)
          .post(`/api/v1/tasks/${taskId}/request-payment`)
          .set(as(j.tasker))
          .send({}),
        'request-payment',
      );
      ok(
        await request(app)
          .post(`/api/v1/tasks/${taskId}/release`)
          .set(as(j.owner))
          .set('Idempotency-Key', `history-release-${taskId}`)
          .send({}),
        'release',
      );
      ok(
        await request(app)
          .post(`/api/v1/tasks/${taskId}/reviews`)
          .set(as(j.owner))
          .send({ stars: j.ownerStars, body: j.ownerReview }),
        'review owner',
      );
      ok(
        await request(app)
          .post(`/api/v1/tasks/${taskId}/reviews`)
          .set(as(j.tasker))
          .send({ stars: 5, body: j.taskerReview }),
        'review tasker',
      );
      made++;
      console.log(`history: ${j.owner} → ${j.tasker}: ${j.title} (Rs ${j.price})`);
    }

    const payouts = await runPayouts(db);
    console.log(
      `history: ${made} new finished jobs; payouts sent ${payouts.sent}, held for ID ${payouts.heldForId}; trial balance ${await trialBalance(db)}`,
    );
  } finally {
    await db.destroy();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
