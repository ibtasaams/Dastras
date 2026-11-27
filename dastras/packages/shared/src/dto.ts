/** Response shapes shared by the API and the web app. Money is integer paisa. */
import type { AccountStatus, StaffRole } from './status';

export interface SessionUser {
  id: string;
  phone: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  avatarUrl: string | null;
  areaText: string | null;
  city: string | null;
  locale: 'en' | 'ur';
  status: AccountStatus;
  roles: StaffRole[];
  intent: 'customer' | 'tasker' | 'both' | null;
  onboarded: boolean;
  taskerSetupDone: boolean;
}

export interface AuthResponse {
  accessToken: string;
  user: SessionUser;
  isNewUser: boolean;
}

export interface OtpSendResponse {
  sent: true;
  isNewUser: boolean;
  resendInSeconds: number;
  /** Only in OTP_TEST_MODE, so judges know the code. */
  testCode?: string;
}

export interface RoleStats {
  rating: number | null;
  ratingCount: number;
  /** Null until 5 finished assignments (§6.3). */
  completionRate: number | null;
  tasksCompleted: number;
}

export interface Badge {
  type: 'id_verified' | 'police_check' | 'payment_method' | 'skill';
  label: string;
  description: string;
}

export interface PublicProfile {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  areaText: string | null;
  memberSince: string;
  lastSeenAt: string | null;
  isTasker: boolean;
  bio: string | null;
  skills: { slug: string; nameEn: string; nameUr: string }[];
  languages: string[];
  transport: string[];
  education: string | null;
  portfolioUrls: string[];
  badges: Badge[];
  asTasker: RoleStats;
  asCustomer: RoleStats;
}

export interface PublicReview {
  id: string;
  stars: number;
  body: string | null;
  photos: string[];
  reviewer: { id: string; displayName: string; avatarUrl: string | null };
  task: { id: string; title: string };
  publishedAt: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface CategoryNode {
  id: string;
  slug: string;
  nameEn: string;
  nameUr: string;
  icon: string | null;
  budgetMin: number;
  budgetMax: number;
  /** Words used to suggest this category from a task title (S10 step 1). */
  keywords: string[];
  children: Omit<CategoryNode, 'children' | 'icon' | 'keywords'>[];
}

export interface NotificationPref {
  type: string;
  channel: string;
  enabled: boolean;
}
