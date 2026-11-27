/** S10 post-a-task + S19 feed + questions (§22). Budgets are entered in whole rupees. */
import { z } from 'zod';

export const DATE_TYPES = ['on', 'before', 'flexible'] as const;
export const TIMES_OF_DAY = ['morning', 'midday', 'afternoon', 'evening'] as const;
export const MAX_TASK_PHOTOS = 10;
export const FLEXIBLE_DUE_DAYS = 30;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');

const TaskFields = z.object({
  title: z
    .string()
    .trim()
    .min(10, 'Use at least 10 characters')
    .max(80, 'Keep it under 80 characters'),
  details: z
    .string()
    .trim()
    .min(25, 'Describe the job in at least 25 characters')
    .max(5000, 'Keep it under 5,000 characters'),
  categoryId: z.string().uuid().nullable().optional(),
  dateType: z.enum(DATE_TYPES),
  dueDate: isoDate.nullable().optional(),
  timeOfDay: z.enum(TIMES_OF_DAY).nullable().optional(),
  isOnline: z.boolean(),
  addressText: z.string().trim().max(200).nullable().optional(),
  areaText: z.string().trim().max(80).nullable().optional(),
  city: z.string().trim().max(40).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  /** Whole rupees. */
  budget: z
    .number()
    .int('Budget must be a whole number of rupees')
    .min(100, 'Minimum budget is Rs 100')
    .max(10_000_000),
  photos: z.array(z.string().url()).max(MAX_TASK_PHOTOS).default([]),
  inviteTaskerId: z.string().uuid().nullable().optional(),
});

function checkWhenWhere<T extends z.infer<typeof TaskFields>>(v: Partial<T>, ctx: z.RefinementCtx) {
  if (v.dateType && v.dateType !== 'flexible' && !v.dueDate) {
    ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'Pick a date' });
  }
  if (v.isOnline === false) {
    if (v.lat == null || v.lng == null) {
      ctx.addIssue({ code: 'custom', path: ['lat'], message: 'Drop a pin on the map' });
    }
    if (!v.areaText) ctx.addIssue({ code: 'custom', path: ['areaText'], message: 'Pick the area' });
  }
}

export const CreateTaskSchema = TaskFields.superRefine(checkWhenWhere);
export type CreateTaskInput = z.input<typeof CreateTaskSchema>;

export const UpdateTaskSchema = TaskFields.partial().superRefine(checkWhenWhere);
export type UpdateTaskInput = z.input<typeof UpdateTaskSchema>;

export const FEED_SORTS = ['newest', 'closest', 'due_soon', 'price_desc'] as const;
export const FEED_RADII = [5, 10, 25, 50] as const;

export const FeedQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  /** km; omitted = any distance */
  radius: z.coerce.number().int().positive().max(500).optional(),
  mode: z.enum(['all', 'in_person', 'online']).default('all'),
  /** whole rupees */
  min: z.coerce.number().int().nonnegative().optional(),
  max: z.coerce.number().int().positive().optional(),
  /** comma-separated category slugs (a parent includes its children) */
  cats: z.string().max(500).optional(),
  /** default true: OPEN only. false: also show assigned/completed tasks. */
  available: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  sort: z.enum(FEED_SORTS).default('newest'),
  cursor: z.string().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type FeedQuery = z.input<typeof FeedQuerySchema>;

export const MY_TASK_FILTERS = [
  'all',
  'open',
  'assigned',
  'completed',
  'cancelled',
  'drafts',
] as const;

export const QuestionSchema = z.object({
  body: z.string().trim().min(1, 'Write your question').max(1500),
});
export type QuestionInput = z.input<typeof QuestionSchema>;
