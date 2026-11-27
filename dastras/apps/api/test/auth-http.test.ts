import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Express } from 'express';
import type { DB } from '../src/db/client';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';

const cookieOf = (res: request.Response) =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .find((c) => c.startsWith('dastras_rt='))!
    .split(';')[0]!;

describeDb('auth + profile over HTTP', () => {
  let db: DB;
  let app: Express;
  let users: Map<string, string>;

  beforeAll(async () => {
    db = openTestDb();
    users = (await resetDb(db)).users;
    app = testApp({ db }).app;
  });
  afterAll(() => db.destroy());

  async function login(phone: string, acceptTerms = true) {
    await request(app).post('/api/v1/auth/otp/send').send({ phone }).expect(200);
    return request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: '123456', acceptTerms });
  }

  it('first sign-up needs the terms box; then creates the user from a 03xx number', async () => {
    const send = await request(app).post('/api/v1/auth/otp/send').send({ phone: '0321 5550001' });
    expect(send.body).toMatchObject({ sent: true, isNewUser: true, testCode: '123456' });
    const noTerms = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '03215550001', code: '123456' });
    expect(noTerms.status).toBe(422);
    expect(noTerms.body.error.code).toBe('TERMS_REQUIRED');

    const res = await login('03215550001');
    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.user).toMatchObject({
      phone: '+923215550001',
      onboarded: false,
      status: 'ACTIVE',
    });
    expect(res.body.accessToken).toBeTruthy();
    expect(cookieOf(res)).toMatch(/^dastras_rt=/);
  });

  it('rejects malformed phone numbers', async () => {
    const res = await request(app).post('/api/v1/auth/otp/send').send({ phone: '12345' });
    expect(res.status).toBe(422);
  });

  it('refresh rotates the token; reusing an old one revokes the family', async () => {
    const res = await login('03215550002');
    const c1 = cookieOf(res);
    const r2 = await request(app).post('/api/v1/auth/refresh').set('Cookie', c1).expect(200);
    const c2 = cookieOf(r2);
    expect(c2).not.toBe(c1);
    expect(r2.body.accessToken).toBeTruthy();

    // Age the rotation past the race grace window, then reuse c1 → theft detected
    await db
      .updateTable('refresh_tokens')
      .set({ revoked_at: new Date(Date.now() - 60_000) })
      .where('user_id', '=', res.body.user.id)
      .where('replaced_by', 'is not', null)
      .execute();
    const reuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', c1);
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('REFRESH_REUSED');
    // …and the newest token in that family is dead too
    const after = await request(app).post('/api/v1/auth/refresh').set('Cookie', c2);
    expect(after.status).toBe(401);
  });

  it('two simultaneous refreshes with one cookie are a race, not theft: the session survives', async () => {
    const res = await login('03215550008');
    const c1 = cookieOf(res);
    const [a, b] = await Promise.all([
      request(app).post('/api/v1/auth/refresh').set('Cookie', c1),
      request(app).post('/api/v1/auth/refresh').set('Cookie', c1),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 409]);
    const winner = a.status === 200 ? a : b;
    const loser = a.status === 200 ? b : a;
    expect(loser.body.error.code).toBe('REFRESH_RACE');
    expect(loser.headers['set-cookie']).toBeUndefined(); // the loser must not clear the cookie
    await request(app).post('/api/v1/auth/refresh').set('Cookie', cookieOf(winner)).expect(200);
  });

  it('logout revokes the refresh token', async () => {
    const res = await login('03215550003');
    const c = cookieOf(res);
    await request(app).post('/api/v1/auth/logout').set('Cookie', c).expect(204);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', c).expect(401);
  });

  it('onboarding: PATCH /me with name + area completes it', async () => {
    const { body } = await login('03215550004');
    const auth = { Authorization: `Bearer ${body.accessToken}` };
    const early = await request(app)
      .patch('/api/v1/me')
      .set(auth)
      .send({ completeOnboarding: true });
    expect(early.body.error.code).toBe('ONBOARDING_INCOMPLETE');
    // Smart onboarding age gate: under 18 is refused, and a date of birth is required
    const young = new Date();
    young.setFullYear(young.getFullYear() - 16);
    const minor = await request(app)
      .patch('/api/v1/me')
      .set(auth)
      .send({ dateOfBirth: young.toISOString().slice(0, 10) });
    expect(minor.status).toBe(422);
    const noDob = await request(app)
      .patch('/api/v1/me')
      .set(auth)
      .send({ firstName: 'Sara', lastName: 'Ali', area: 'G-11', completeOnboarding: true });
    expect(noDob.body.error.code).toBe('ONBOARDING_INCOMPLETE');
    const ok = await request(app)
      .patch('/api/v1/me')
      .set(auth)
      .send({
        firstName: 'Sara',
        lastName: 'Ali',
        area: 'G-11',
        intent: 'customer',
        dateOfBirth: '1998-04-12',
        interests: ['plumbing'],
        languages: ['Urdu', 'English'],
        completeOnboarding: true,
      });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({
      firstName: 'Sara',
      areaText: 'G-11, Islamabad',
      onboarded: true,
    });
    const trust = await request(app).get('/api/v1/me/trust').set(auth).expect(200);
    expect(trust.body.score).toBeGreaterThan(0);
    expect(trust.body.steps.find((s: { key: string }) => s.key === 'id').done).toBe(false);
  });

  it('smart alerts: tasker setup with smartAlerts creates one alert per skill', async () => {
    const { body } = await login('03215550009');
    const auth = { Authorization: `Bearer ${body.accessToken}` };
    await request(app)
      .patch('/api/v1/me')
      .set(auth)
      .send({
        firstName: 'Ali',
        lastName: 'Raza',
        area: 'G-10',
        dateOfBirth: '1995-01-01',
        completeOnboarding: true,
      })
      .expect(200);
    await request(app)
      .post('/api/v1/me/tasker-setup')
      .set(auth)
      .send({
        avatarUrl: 'http://localhost:4000/uploads/x.webp',
        skills: ['plumbing', 'electrician'],
        experienceYears: 6,
        availability: ['Mon', 'Sat'],
        transport: ['Motorbike'],
        smartAlerts: true,
      })
      .expect(200);
    const alerts = await request(app).get('/api/v1/me/task-alerts').set(auth).expect(200);
    expect(alerts.body).toHaveLength(2);
    expect(alerts.body[0]).toMatchObject({ radiusKm: 10, areaText: 'G-10, Islamabad' });
  });

  it('tasker setup requires a photo and known skills', async () => {
    const { body } = await login('03215550005');
    const auth = { Authorization: `Bearer ${body.accessToken}` };
    const bad = await request(app)
      .post('/api/v1/me/tasker-setup')
      .set(auth)
      .send({ skills: ['plumbing'] });
    expect(bad.status).toBe(422);
    const unknown = await request(app)
      .post('/api/v1/me/tasker-setup')
      .set(auth)
      .send({ avatarUrl: 'http://localhost:4000/uploads/a.webp', skills: ['astrology'] });
    expect(unknown.body.error.code).toBe('UNKNOWN_SKILL');
    const ok = await request(app)
      .post('/api/v1/me/tasker-setup')
      .set(auth)
      .send({
        avatarUrl: 'http://localhost:4000/uploads/a.webp',
        skills: ['plumbing', 'tap-leak-repair'],
        bio: 'Hi',
      });
    expect(ok.body).toMatchObject({ taskerSetupDone: true, intent: 'both' });
  });

  it('public profile never exposes phone, email or exact location', async () => {
    const bilal = users.get('bilal')!;
    const res = await request(app).get(`/api/v1/users/${bilal}`).expect(200);
    const json = JSON.stringify(res.body);
    expect(json).not.toContain('+92300');
    expect(json).not.toMatch(/"phone"|"email"|"home_geo"|"address/);
    expect(res.body).toMatchObject({
      displayName: 'Bilal A.',
      isTasker: true,
      areaText: 'G-10, Islamabad',
    });
    expect(res.body.badges.map((b: { type: string }) => b.type)).toContain('id_verified');
    // completion rate hidden under 5 finished assignments
    expect(res.body.asTasker.completionRate).toBeNull();
    expect(res.body.asTasker.rating).toBeCloseTo(116 / 24, 5);
  });

  it('a SUSPENDED user can read but not write; a LIMITED user can still edit their profile', async () => {
    const { body } = await login('03215550006');
    const auth = { Authorization: `Bearer ${body.accessToken}` };
    await db
      .updateTable('users')
      .set({ status: 'SUSPENDED' })
      .where('id', '=', body.user.id)
      .execute();
    await request(app).get('/api/v1/me').set(auth).expect(200);
    const write = await request(app).patch('/api/v1/me').set(auth).send({ firstName: 'X' });
    expect(write.status).toBe(403);
    expect(write.body.error.code).toBe('ACCOUNT_SUSPENDED');
    await db
      .updateTable('users')
      .set({ status: 'LIMITED' })
      .where('id', '=', body.user.id)
      .execute();
    await request(app).patch('/api/v1/me').set(auth).send({ firstName: 'X' }).expect(200);
  });

  it('uploads: images are re-encoded to webp; other files are refused', async () => {
    const { body } = await login('03215550007');
    const auth = { Authorization: `Bearer ${body.accessToken}` };
    const png = await sharp({
      create: { width: 40, height: 40, channels: 3, background: '#c0531a' },
    })
      .png()
      .toBuffer();
    const ok = await request(app)
      .post('/api/v1/uploads')
      .set(auth)
      .attach('file', png, { filename: 'a.png', contentType: 'image/png' });
    expect(ok.status).toBe(201);
    expect(ok.body.url).toMatch(/\.webp$/);
    const txt = await request(app)
      .post('/api/v1/uploads')
      .set(auth)
      .attach('file', Buffer.from('hello'), { filename: 'a.txt', contentType: 'text/plain' });
    expect(txt.status).toBe(422);
    const fake = await request(app)
      .post('/api/v1/uploads')
      .set(auth)
      .attach('file', Buffer.from('not an image'), { filename: 'a.png', contentType: 'image/png' });
    expect(fake.status).toBe(422);
  });

  it('GET /categories returns the 2-level tree with Urdu names', async () => {
    const res = await request(app).get('/api/v1/categories').expect(200);
    expect(res.body).toHaveLength(12);
    const plumbing = res.body.find((c: { slug: string }) => c.slug === 'plumbing');
    expect(plumbing).toMatchObject({ nameUr: 'پلمبنگ', budgetMin: 80000 });
    expect(plumbing.children.length).toBeGreaterThanOrEqual(2);
  });
});
