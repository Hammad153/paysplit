'use client';
import { createContext, useContext, type ReactNode } from 'react';
import useSWR, { type KeyedMutator } from 'swr';
import { fetcher } from './api';
import type { Me } from './types';

const Ctx = createContext<{ me: Me; refresh: KeyedMutator<Me> } | null>(null);

export function useMe() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useMe outside SessionProvider');
  return v;
}

export function useMeQuery() {
  return useSWR<Me>('/me', fetcher, { revalidateOnFocus: true });
}

export function SessionProvider({ me, refresh, children }: { me: Me; refresh: KeyedMutator<Me>; children: ReactNode }) {
  return <Ctx.Provider value={{ me, refresh }}>{children}</Ctx.Provider>;
}
