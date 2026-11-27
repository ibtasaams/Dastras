import type { TaskStatus } from './status';

export interface MiniUser {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface TaskCategoryRef {
  id: string;
  slug: string;
  nameEn: string;
  nameUr: string;
}

/** Card in the S19 feed, S11 list and S01 strip. Never contains the exact address. */
export interface TaskCard {
  id: string;
  title: string;
  status: TaskStatus;
  areaText: string | null;
  city: string | null;
  isOnline: boolean;
  /** paisa */
  budget: number;
  dateType: 'on' | 'before' | 'flexible';
  dueDate: string | null;
  timeOfDay: string | null;
  offersCount: number;
  postedAt: string | null;
  distanceKm: number | null;
  /** Approximate (≈1 km) pin for maps; null for online tasks. */
  approxLat: number | null;
  approxLng: number | null;
  category: TaskCategoryRef | null;
  owner: MiniUser;
  thumbnailUrl: string | null;
}

export interface TaskDetail extends TaskCard {
  details: string;
  photos: { id: string; url: string }[];
  /** Only for the owner and the assigned Tasker. */
  addressText: string | null;
  exactLat: number | null;
  exactLng: number | null;
  expiresAt: string | null;
  createdAt: string;
  /** paisa; set once assigned */
  priceCurrent: number | null;
  taskerId: string | null;
  owner: MiniUser & { rating: number | null; ratingCount: number; completionRate: number | null };
  viewer: { isOwner: boolean; isAssignedTasker: boolean; loggedIn: boolean };
  /** For the owner: whether a contact detail was hidden in title/details. */
  hiddenContactDetails: boolean;
}

export interface PriceSuggestion {
  /** paisa */
  low: number;
  median: number;
  high: number;
  source: 'market' | 'category';
  sampleSize: number;
}

export interface QuestionDTO {
  id: string;
  body: string;
  author: MiniUser;
  createdAt: string;
  isOwnerReply: boolean;
  canDelete: boolean;
  replies: QuestionDTO[];
}
