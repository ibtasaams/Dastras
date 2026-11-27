/**
 * Me / users (§22): GET/PATCH /me · POST /me/tasker-setup · GET /users/:id · GET /users/:id/reviews
 * · GET/PUT /me/notification-prefs · POST /uploads
 */
import { Router } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
  NotificationPrefsSchema,
  TaskerSetupSchema,
  UpdateMeSchema,
  findArea,
  type NotificationPref,
} from '@dastras/shared';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import type { UsersTable } from '../../db/types';
import type { Updateable } from 'kysely';
import { loadSessionUser } from './serialize';
import { createSmartAlerts, userTrust } from './trust';
import { getPublicProfile, getPublicReviews } from './profile';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const uuid = z.string().uuid();

/** SMS is on only for money and account events by default (§19.10 rate limits). */
const DEFAULT_SMS = new Set(['payments', 'account']);

export function usersRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  // Sign-up Trust Score (own, with next steps) and the public number on profiles.
  router.get(
    '/me/trust',
    auth.requireAuth,
    ah(async (req, res) => void res.json(await userTrust(db, req.user!.id))),
  );
  router.get(
    '/users/:id/trust',
    ah(async (req, res) => {
      const t = await userTrust(db, uuid.parse(req.params.id));
      res.json({ score: t.score, level: t.level });
    }),
  );

  router.get(
    '/me',
    auth.requireAuth,
    ah(async (req, res) => {
      res.json(await loadSessionUser(db, req.user!.id));
    }),
  );

  router.patch(
    '/me',
    auth.requireAuth,
    ah(async (req, res) => {
      const input = UpdateMeSchema.parse(req.body);
      const set: Updateable<UsersTable> = {};
      if (input.firstName !== undefined) set.first_name = input.firstName;
      if (input.lastName !== undefined) set.last_name = input.lastName;
      if (input.email !== undefined) set.email = input.email || null;
      if (input.locale !== undefined) set.locale = input.locale;
      if (input.intent !== undefined) set.intent = input.intent;
      if (input.avatarUrl !== undefined) set.avatar_url = input.avatarUrl;
      if (input.dateOfBirth !== undefined) set.date_of_birth = input.dateOfBirth;
      if (input.interests !== undefined) set.interests = input.interests;
      if (input.languages !== undefined) set.languages = input.languages;
      if (input.area !== undefined) {
        const area = findArea(input.area)!;
        set.area_text = `${area.name}, ${area.city}`;
        set.city = area.city;
        set.home_geo = sql`ST_SetSRID(ST_MakePoint(${area.lng}, ${area.lat}), 4326)::geography`;
      }
      if (input.completeOnboarding) {
        const current = await db
          .selectFrom('users')
          .select(['first_name', 'last_name', 'area_text', 'date_of_birth'])
          .where('id', '=', req.user!.id)
          .executeTakeFirstOrThrow();
        const first = set.first_name ?? current.first_name;
        const last = set.last_name ?? current.last_name;
        const area = set.area_text ?? current.area_text;
        if (!(set.date_of_birth ?? current.date_of_birth)) {
          throw new DomainError(
            'ONBOARDING_INCOMPLETE',
            'Add your date of birth (you must be 18 or older).',
            422,
          );
        }
        if (!first || !last || !area) {
          throw new DomainError(
            'ONBOARDING_INCOMPLETE',
            'Add your name and area to continue.',
            422,
          );
        }
        set.onboarded_at = new Date();
      }
      if (Object.keys(set).length) {
        await db.updateTable('users').set(set).where('id', '=', req.user!.id).execute();
      }
      res.json(await loadSessionUser(db, req.user!.id));
    }),
  );

  /** S18: photo (required to offer), skills, about me. Payout + ID can wait. */
  router.post(
    '/me/tasker-setup',
    auth.requireAuth,
    ah(async (req, res) => {
      const input = TaskerSetupSchema.parse(req.body);
      const known = await db
        .selectFrom('categories')
        .select('slug')
        .where('slug', 'in', input.skills)
        .where('active', '=', true)
        .execute();
      if (known.length !== new Set(input.skills).size) {
        throw new DomainError('UNKNOWN_SKILL', 'Pick skills from the list.', 422);
      }
      const userId = req.user!.id;
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto('tasker_profiles')
          .values({
            user_id: userId,
            bio: input.bio,
            skills: input.skills,
            experience_years: input.experienceYears ?? null,
            availability: input.availability ?? [],
            transport: input.transport ?? [],
            languages: input.languages ?? [],
            setup_completed_at: new Date(),
          })
          .onConflict((oc) =>
            oc.column('user_id').doUpdateSet({
              bio: input.bio,
              skills: input.skills,
              ...(input.experienceYears !== undefined
                ? { experience_years: input.experienceYears }
                : {}),
              ...(input.availability ? { availability: input.availability } : {}),
              ...(input.transport ? { transport: input.transport } : {}),
              ...(input.languages ? { languages: input.languages } : {}),
              setup_completed_at: sql`COALESCE(tasker_profiles.setup_completed_at, now())`,
            }),
          )
          .execute();
        const u = await trx
          .selectFrom('users')
          .select('intent')
          .where('id', '=', userId)
          .executeTakeFirstOrThrow();
        await trx
          .updateTable('users')
          .set({
            avatar_url: input.avatarUrl,
            intent: u.intent === 'customer' || !u.intent ? 'both' : u.intent,
          })
          .where('id', '=', userId)
          .execute();
        if (input.smartAlerts) await createSmartAlerts(trx, userId, input.skills);
      });
      res.json(await loadSessionUser(db, userId));
    }),
  );

  router.get(
    '/users/:id',
    ah(async (req, res) => {
      res.json(await getPublicProfile(db, uuid.parse(req.params.id)));
    }),
  );

  router.get(
    '/users/:id/reviews',
    ah(async (req, res) => {
      const q = z
        .object({
          role: z.enum(['tasker', 'customer']).default('tasker'),
          cursor: z.string().max(200).optional(),
        })
        .parse(req.query);
      res.json(await getPublicReviews(db, uuid.parse(req.params.id), q.role, q.cursor ?? null));
    }),
  );

  router.get(
    '/me/notification-prefs',
    auth.requireAuth,
    ah(async (req, res) => {
      const stored = await db
        .selectFrom('notification_prefs')
        .selectAll()
        .where('user_id', '=', req.user!.id)
        .execute();
      const map = new Map(stored.map((p) => [`${p.type}:${p.channel}`, p.enabled]));
      const prefs: NotificationPref[] = NOTIFICATION_TYPES.flatMap((type) =>
        NOTIFICATION_CHANNELS.map((channel) => ({
          type,
          channel,
          enabled: map.get(`${type}:${channel}`) ?? (channel !== 'sms' || DEFAULT_SMS.has(type)),
        })),
      );
      res.json({ prefs });
    }),
  );

  router.put(
    '/me/notification-prefs',
    auth.requireAuth,
    ah(async (req, res) => {
      const { prefs } = NotificationPrefsSchema.parse(req.body);
      if (prefs.length) {
        await db
          .insertInto('notification_prefs')
          .values(prefs.map((p) => ({ user_id: req.user!.id, ...p })))
          .onConflict((oc) =>
            oc
              .columns(['user_id', 'type', 'channel'])
              .doUpdateSet((eb) => ({ enabled: eb.ref('excluded.enabled') })),
          )
          .execute();
      }
      res.status(204).end();
    }),
  );

  // Images only, ≤ 5 MB, re-encoded by sharp (strips metadata, caps size).
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  });
  router.post(
    '/uploads',
    auth.requireAuth,
    (req, res, next) =>
      upload.single('file')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return next(new DomainError('FILE_TOO_LARGE', 'Images must be 5 MB or smaller.', 413));
        }
        next(err as Error | undefined);
      }),
    ah(async (req, res) => {
      const file = req.file;
      if (!file || !file.mimetype.startsWith('image/')) {
        throw new DomainError('NOT_AN_IMAGE', 'Upload a photo (JPG, PNG or WebP).', 422);
      }
      let out: Buffer;
      try {
        out = await sharp(file.buffer)
          .rotate()
          .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer();
      } catch {
        throw new DomainError('NOT_AN_IMAGE', 'That file isn’t a photo we can read.', 422);
      }
      const stored = await ctx.storage.put('public', out, 'webp');
      res.status(201).json({ url: stored.url });
    }),
  );

  return router;
}
