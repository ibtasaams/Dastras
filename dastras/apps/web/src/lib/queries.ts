'use client';

import { useQuery } from '@tanstack/react-query';
import type { CategoryNode } from '@dastras/shared';
import { api } from './api';

export function useCategories() {
  return useQuery({
    queryKey: ['categories'],
    queryFn: () => api<CategoryNode[]>('/categories'),
    staleTime: 10 * 60_000,
  });
}
