import { z } from 'zod';
import { normalizePkPhone } from '../phone';
import { AREAS } from '../areas';

export const PhoneSchema = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const e164 = normalizePkPhone(v);
    if (!e164) {
      ctx.addIssue({
        code: 'custom',
        message: 'Enter a Pakistani mobile number like 0300 1234567',
      });
      return z.NEVER;
    }
    return e164;
  });

export const OtpSendSchema = z.object({ phone: PhoneSchema });
export type OtpSendInput = z.input<typeof OtpSendSchema>;

export const OtpVerifySchema = z.object({
  phone: PhoneSchema,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  acceptTerms: z.boolean().optional(),
});
export type OtpVerifyInput = z.input<typeof OtpVerifySchema>;

export const LOCALES = ['en', 'ur'] as const;
export const INTENTS = ['customer', 'tasker', 'both'] as const;

const name = z.string().trim().min(1, 'Required').max(40);

export const UpdateMeSchema = z
  .object({
    firstName: name,
    lastName: name,
    email: z.string().trim().email('Enter a valid email').max(120).or(z.literal('')),
    locale: z.enum(LOCALES),
    intent: z.enum(INTENTS),
    area: z.string().refine((a) => AREAS.some((x) => x.name === a), 'Pick an area from the list'),
    avatarUrl: z.string().url().max(500).nullable(),
    completeOnboarding: z.literal(true),
  })
  .partial();
export type UpdateMeInput = z.input<typeof UpdateMeSchema>;

export const TaskerSetupSchema = z.object({
  avatarUrl: z.string().url('Add a profile photo of your face').max(500),
  skills: z.array(z.string().min(1)).min(1, 'Pick at least one skill').max(12),
  bio: z.string().trim().max(1500).default(''),
});
export type TaskerSetupInput = z.input<typeof TaskerSetupSchema>;

export const NOTIFICATION_TYPES = [
  'task_activity',
  'offers',
  'questions',
  'messages',
  'payments',
  'reviews',
  'task_alerts',
  'account',
] as const;
export const NOTIFICATION_CHANNELS = ['in_app', 'push', 'email', 'sms'] as const;

export const NotificationPrefsSchema = z.object({
  prefs: z
    .array(
      z.object({
        type: z.enum(NOTIFICATION_TYPES),
        channel: z.enum(NOTIFICATION_CHANNELS),
        enabled: z.boolean(),
      }),
    )
    .max(64),
});
export type NotificationPrefsInput = z.input<typeof NotificationPrefsSchema>;
