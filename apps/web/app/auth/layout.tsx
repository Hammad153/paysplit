import type { ReactNode } from 'react';
import { Landing } from '@/components/landing';

/** Auth screens are modals over the landing page, as on the Figma board. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <Landing>{children}</Landing>;
}
