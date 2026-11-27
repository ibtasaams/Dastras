/**
 * Trust (§22): POST /reports (S34) · POST /uploads/private · POST /verifications (S26)
 * · GET /me/verifications · GET /private-files (signed links only)
 */
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { verifySignature } from './private-files';
import { applyForVerification } from './verification';

const ReportSchema = z.object({
  targetType: z.enum(['user', 'task', 'offer', 'question', 'message', 'review']),
  targetId: z.string().uuid(),
  reason: z.enum(['spam', 'contact_details', 'offensive', 'scam', 'unsafe', 'other']),
  note: z.string().trim().max(1000).optional(),
});

const VerificationSchema = z.object({
  type: z.enum(['id', 'police', 'skill']),
  docKeys: z.array(z.string().max(200)).min(1).max(5),
  cnicNumber: z.string().max(20).optional(),
  certificateName: z.string().trim().max(80).optional(),
});

export function trustRouter(ctx: Ctx): Router {
  const { db, auth, storage, config } = ctx;
  const router = Router();

  router.post(
    '/reports',
    auth.requireAuth,
    ah(async (req, res) => {
      const r = ReportSchema.parse(req.body);
      await db
        .insertInto('reports')
        .values({
          reporter_id: req.user!.id,
          target_type: r.targetType,
          target_id: r.targetId,
          reason: r.reason,
          note: r.note ?? null,
        })
        .execute();
      res.status(201).json({ received: true });
    }),
  );

  // Private documents: stored outside the public uploads folder; the key is returned, never a URL.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  });
  router.post(
    '/uploads/private',
    auth.requireAuth,
    upload.single('file'),
    ah(async (req, res) => {
      const file = req.file;
      if (!file || !file.mimetype.startsWith('image/'))
        throw new DomainError('NOT_AN_IMAGE', 'Upload a photo of the document.', 422);
      let out: Buffer;
      try {
        out = await sharp(file.buffer)
          .rotate()
          .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
      } catch {
        throw new DomainError('NOT_AN_IMAGE', 'That file isn’t a photo we can read.', 422);
      }
      const stored = await storage.put('private', out, 'jpg');
      // Tie the key to its owner so nobody can attach someone else's document.
      res.status(201).json({ key: `${req.user!.id}/${stored.key}` });
    }),
  );

  router.post(
    '/verifications',
    auth.requireAuth,
    ah(async (req, res) => {
      const body = VerificationSchema.parse(req.body);
      const me = req.user!.id;
      if (body.docKeys.some((k) => !k.startsWith(`${me}/`)))
        throw new DomainError('BAD_DOCUMENT', 'Upload your documents again.', 422);
      const id = await applyForVerification(db, { userId: me, ...body });
      res.status(201).json({ id, status: 'SUBMITTED' });
    }),
  );

  router.get(
    '/me/verifications',
    auth.requireAuth,
    ah(async (req, res) => {
      const rows = await db
        .selectFrom('verifications')
        .select(['id', 'type', 'status', 'reject_reason', 'expires_at', 'created_at'])
        .where('user_id', '=', req.user!.id)
        .orderBy('created_at', 'desc')
        .execute();
      res.json(
        rows.map((r) => ({
          id: r.id,
          type: r.type,
          status: r.status,
          rejectReason: r.reject_reason,
          expiresAt: r.expires_at?.toISOString() ?? null,
          createdAt: r.created_at.toISOString(),
        })),
      );
    }),
  );

  /** Signed, short-lived links only (staff review, dispute evidence). */
  router.get(
    '/private-files',
    ah(async (req, res) => {
      const q = z
        .object({ key: z.string().max(300), exp: z.coerce.number(), sig: z.string().max(100) })
        .parse(req.query);
      if (!verifySignature(config.jwtRefreshSecret, q.key, q.exp, q.sig))
        throw new DomainError('FORBIDDEN', 'This link has expired.', 403);
      const storageKey = q.key.split('/').slice(1).join('/');
      if (!storageKey || storageKey.includes('..') || path.isAbsolute(storageKey))
        throw new DomainError('NOT_FOUND', 'File not found', 404);
      const data = await storage.readPrivate(storageKey).catch(() => null);
      if (!data) throw new DomainError('NOT_FOUND', 'File not found', 404);
      res
        .set({
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        .send(data);
    }),
  );

  return router;
}
