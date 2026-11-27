import request from 'supertest';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Express } from 'express';
import type { DB } from '../src/db/client';
import { seedOpenTasks } from '../src/core/state/seed-tasks';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';

const G11 = { lat: 33.6686, lng: 72.995 };

describeDb('Phase 3: tasks, feed, questions over HTTP', () => {
  let db: DB;
  let app: Express;
  let cats: Map<string, string>;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  async function login(phone: string) {
    await request(app).post('/api/v1/auth/otp/send').send({ phone });
    const res = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: '123456', acceptTerms: true });
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  const taskBody = (over: Record<string, unknown> = {}) => ({
    title: 'Fix leaking kitchen tap',
    details: 'Kitchen mixer tap drips all day; probably needs a new cartridge or washer.',
    categoryId: cats.get('tap-leak-repair'),
    dateType: 'before',
    dueDate: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10),
    isOnline: false,
    addressText: 'House 12, Street 4, G-11/3, Islamabad',
    areaText: 'G-11, Islamabad',
    city: 'Islamabad',
    lat: G11.lat,
    lng: G11.lng,
    budget: 2500,
    ...over,
  });

  beforeAll(async () => {
    db = openTestDb();
    const seeded = await resetDb(db);
    cats = seeded.categories;
    app = testApp({ db }).app;
    for (const [k, phone] of [
      ['owner', '03215551001'],
      ['tasker', '03215551002'],
      ['stranger', '03215551003'],
    ] as const) {
      const r = await login(phone);
      tokens[k] = r.token;
      ids[k] = r.id;
    }

    // 60 OPEN tasks on a line going north from G-11 (one every ~1.1 km), budgets 1000..60000.
    const rows = Array.from({ length: 60 }, (_, i) => ({
      id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      owner_id: seeded.users.get('ayesha')!,
      category_id: cats.get(i % 2 ? 'tap-leak-repair' : 'fan-installation')!,
      title: i % 2 ? `Plumbing job number ${i}` : `Fan fitting job number ${i}`,
      details: 'Generated feed test task with enough words in it.',
      date_type: 'before' as const,
      due_date: new Date(Date.now() + ((i % 10) + 1) * 864e5).toISOString().slice(0, 10),
      is_online: i % 15 === 0,
      area_text: 'Test area',
      city: 'Islamabad',
      geo:
        i % 15 === 0
          ? null
          : sql`ST_SetSRID(ST_MakePoint(${G11.lng}, ${G11.lat + i * 0.01}), 4326)::geography`,
      budget: (i + 1) * 100_000,
      posted_at: new Date(Date.now() - i * 60_000),
    }));
    await seedOpenTasks(db, rows as never);
  });
  afterAll(() => db.destroy());

  // ───────────── feed ─────────────

  it('keyset pagination walks all 60 OPEN tasks with no duplicates or gaps', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: request.Response = await request(app)
        .get('/api/v1/tasks')
        .query({ limit: 25, ...(cursor ? { cursor } : {}) })
        .expect(200);
      seen.push(...res.body.items.map((t: { id: string }) => t.id));
      cursor = res.body.nextCursor;
      pages++;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(60);
    // newest first
    expect(seen[0]).toBe('10000000-0000-4000-8000-000000000001');
  });

  it('every sort paginates consistently', async () => {
    for (const sort of ['closest', 'due_soon', 'price_desc'] as const) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res: request.Response = await request(app)
          .get('/api/v1/tasks')
          .query({ sort, limit: 17, lat: G11.lat, lng: G11.lng, ...(cursor ? { cursor } : {}) })
          .expect(200);
        seen.push(...res.body.items.map((t: { id: string }) => t.id));
        cursor = res.body.nextCursor;
      } while (cursor);
      expect(new Set(seen).size, sort).toBe(60);
    }
  });

  it('distance filter keeps in-person tasks within the radius plus online tasks', async () => {
    const res = await request(app)
      .get('/api/v1/tasks')
      .query({ lat: G11.lat, lng: G11.lng, radius: 5, limit: 50, sort: 'closest' })
      .expect(200);
    const inPerson = res.body.items.filter((t: { isOnline: boolean }) => !t.isOnline);
    expect(inPerson.length).toBeGreaterThanOrEqual(4);
    expect(inPerson.every((t: { distanceKm: number }) => t.distanceKm <= 5)).toBe(true);
    expect(inPerson[0].distanceKm).toBeLessThanOrEqual(inPerson[inPerson.length - 1].distanceKm);
    const online = await request(app).get('/api/v1/tasks').query({ mode: 'online', limit: 50 });
    expect(online.body.items).toHaveLength(4); // i = 0, 15, 30, 45
  });

  it('filters by budget, category (parent includes children) and text', async () => {
    const budget = await request(app)
      .get('/api/v1/tasks')
      .query({ min: 10000, max: 20000, limit: 50 });
    expect(
      budget.body.items.every(
        (t: { budget: number }) => t.budget >= 1_000_000 && t.budget <= 2_000_000,
      ),
    ).toBe(true);
    expect(budget.body.items).toHaveLength(11);
    const plumbing = await request(app).get('/api/v1/tasks').query({ cats: 'plumbing', limit: 50 });
    expect(plumbing.body.items).toHaveLength(30);
    const text = await request(app).get('/api/v1/tasks').query({ q: 'plumbing', limit: 50 });
    expect(text.body.items.length).toBe(30);
    const fuzzy = await request(app).get('/api/v1/tasks').query({ q: 'plumbng job', limit: 50 }); // typo
    expect(fuzzy.body.items.length).toBeGreaterThan(0);
  });

  it('cards never carry the exact address', async () => {
    const res = await request(app).get('/api/v1/tasks').query({ limit: 5 });
    expect(JSON.stringify(res.body)).not.toMatch(/addressText|address_text|exactLat/);
  });

  // ───────────── create / post / redact ─────────────

  it('owner posts a task; strangers see the area only, the owner sees the address', async () => {
    const draft = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send(taskBody())
      .expect(201);
    expect(draft.body.status).toBe('DRAFT');
    const id = draft.body.id as string;
    // Drafts are private
    await request(app).get(`/api/v1/tasks/${id}`).set(as('stranger')).expect(404);

    const posted = await request(app).post(`/api/v1/tasks/${id}/post`).set(as('owner')).expect(200);
    expect(posted.body).toMatchObject({
      status: 'OPEN',
      addressText: 'House 12, Street 4, G-11/3, Islamabad',
    });
    expect(posted.body.expiresAt).toBeTruthy();

    const stranger = await request(app).get(`/api/v1/tasks/${id}`).set(as('stranger')).expect(200);
    expect(stranger.body.addressText).toBeNull();
    expect(stranger.body.exactLat).toBeNull();
    expect(stranger.body.areaText).toBe('G-11, Islamabad');
    const anon = await request(app).get(`/api/v1/tasks/${id}`).expect(200);
    expect(anon.body.addressText).toBeNull();

    const events = await db
      .selectFrom('task_events')
      .select('event')
      .where('task_id', '=', id)
      .orderBy('id')
      .execute();
    expect(events.map((e) => e.event)).toEqual(['create', 'post']);
    const outbox = await db
      .selectFrom('outbox')
      .select('event')
      .where(sql<boolean>`payload->>'taskId' = ${id}`)
      .execute();
    expect(outbox.map((o) => o.event)).toContain('task.posted');
  });

  it('contact details in a task are hidden, kept privately and flagged', async () => {
    const res = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send(
        taskBody({
          details: 'Leaking tap in kitchen, please call me on 0300 1234567 before coming over.',
        }),
      )
      .expect(201);
    expect(res.body.details).toContain('[hidden]');
    expect(res.body.details).not.toContain('1234567');
    expect(res.body.hiddenContactDetails).toBe(true);
    const row = await db
      .selectFrom('tasks')
      .select(['details_original'])
      .where('id', '=', res.body.id)
      .executeTakeFirstOrThrow();
    expect(row.details_original).toContain('0300 1234567');
    const flags = await db
      .selectFrom('moderation_flags')
      .select('rule')
      .where('target_id', '=', res.body.id)
      .execute();
    expect(flags.map((f) => f.rule)).toContain('pk_mobile');
  });

  it('a budget under the category minimum is posted but queued for moderation', async () => {
    const draft = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send(taskBody({ budget: 300 }))
      .expect(201);
    await request(app).post(`/api/v1/tasks/${draft.body.id}/post`).set(as('owner')).expect(200);
    const flags = await db
      .selectFrom('moderation_flags')
      .select('rule')
      .where('target_id', '=', draft.body.id)
      .execute();
    expect(flags.map((f) => f.rule)).toContain('lowball_budget');
  });

  it('validation: in-person tasks need a pin; dated tasks need a date', async () => {
    const noPin = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send(taskBody({ lat: null, lng: null }));
    expect(noPin.status).toBe(422);
    const noDate = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send(taskBody({ dueDate: null }));
    expect(noDate.status).toBe(422);
    const flexible = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send(taskBody({ dateType: 'flexible', dueDate: null, isOnline: true }));
    expect(flexible.status).toBe(201);
    expect(flexible.body.dueDate).toBeTruthy();
  });

  it('edit while OPEN logs an edit event; only the owner can edit or cancel', async () => {
    const draft = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send(taskBody())
      .expect(201);
    const id = draft.body.id;
    await request(app).post(`/api/v1/tasks/${id}/post`).set(as('owner')).expect(200);
    await request(app)
      .patch(`/api/v1/tasks/${id}`)
      .set(as('stranger'))
      .send({ budget: 3000 })
      .expect(403);
    const edited = await request(app)
      .patch(`/api/v1/tasks/${id}`)
      .set(as('owner'))
      .send({ budget: 3000 })
      .expect(200);
    expect(edited.body.budget).toBe(300_000);
    const events = await db
      .selectFrom('task_events')
      .select('event')
      .where('task_id', '=', id)
      .orderBy('id')
      .execute();
    expect(events.map((e) => e.event)).toEqual(['create', 'post', 'edit']);

    await request(app).post(`/api/v1/tasks/${id}/cancel`).set(as('stranger')).expect(403);
    const cancelled = await request(app)
      .post(`/api/v1/tasks/${id}/cancel`)
      .set(as('owner'))
      .expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    await request(app)
      .patch(`/api/v1/tasks/${id}`)
      .set(as('owner'))
      .send({ budget: 4000 })
      .expect(409);
  });

  it('post a similar task clones into a new draft', async () => {
    const draft = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send(taskBody())
      .expect(201);
    const res = await request(app)
      .post(`/api/v1/tasks/${draft.body.id}/similar`)
      .set(as('owner'))
      .expect(201);
    const copy = await request(app)
      .get(`/api/v1/tasks/${res.body.id}`)
      .set(as('owner'))
      .expect(200);
    expect(copy.body).toMatchObject({
      status: 'DRAFT',
      title: 'Fix leaking kitchen tap',
      dateType: 'flexible',
    });
  });

  it('my tasks filters by status', async () => {
    const open = await request(app)
      .get('/api/v1/me/tasks')
      .query({ status: 'open' })
      .set(as('owner'))
      .expect(200);
    expect(open.body.every((t: { status: string }) => t.status === 'OPEN')).toBe(true);
    const drafts = await request(app)
      .get('/api/v1/me/tasks')
      .query({ status: 'drafts' })
      .set(as('owner'))
      .expect(200);
    expect(drafts.body.length).toBeGreaterThan(0);
    expect(drafts.body.every((t: { status: string }) => t.status === 'DRAFT')).toBe(true);
  });

  // ───────────── questions ─────────────

  it('questions: masked, owner/asker replies only, owner cannot ask', async () => {
    const draft = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send(taskBody())
      .expect(201);
    const id = draft.body.id;
    await request(app)
      .post(`/api/v1/tasks/${id}/questions`)
      .set(as('tasker'))
      .send({ body: 'Hi?' })
      .expect(404); // draft
    await request(app).post(`/api/v1/tasks/${id}/post`).set(as('owner')).expect(200);

    const asked = await request(app)
      .post(`/api/v1/tasks/${id}/questions`)
      .set(as('tasker'))
      .send({ body: 'Is the tap a mixer? WhatsApp me at 0333 7654321' })
      .expect(201);
    expect(asked.body.hidden).toBe(true);
    const q = asked.body.questions[0];
    expect(q.body).toBe('Is the tap a mixer? [hidden] me at [hidden]');

    await request(app)
      .post(`/api/v1/tasks/${id}/questions`)
      .set(as('owner'))
      .send({ body: 'Me?' })
      .expect(422);
    await request(app)
      .post(`/api/v1/questions/${q.id}/replies`)
      .set(as('stranger'))
      .send({ body: 'I know' })
      .expect(403);
    const reply = await request(app)
      .post(`/api/v1/questions/${q.id}/replies`)
      .set(as('owner'))
      .send({ body: 'Yes, a single-lever mixer.' })
      .expect(201);
    expect(reply.body.questions[0].replies[0]).toMatchObject({
      body: 'Yes, a single-lever mixer.',
      isOwnerReply: true,
    });

    const publicList = await request(app).get(`/api/v1/tasks/${id}/questions`).expect(200);
    expect(JSON.stringify(publicList.body)).not.toContain('7654321');

    await request(app).delete(`/api/v1/questions/${q.id}`).set(as('stranger')).expect(403);
    await request(app).delete(`/api/v1/questions/${q.id}`).set(as('tasker')).expect(204);
    const after = await request(app).get(`/api/v1/tasks/${id}/questions`).expect(200);
    expect(after.body).toHaveLength(0);
  });

  it('price suggestion falls back to the category band when there is little data', async () => {
    const res = await request(app)
      .get(`/api/v1/categories/${cats.get('plumbing')}/price-suggestion`)
      .query({ city: 'Islamabad' })
      .expect(200);
    expect(res.body).toMatchObject({ source: 'category', low: 80_000, high: 2_000_000 });
  });
});
