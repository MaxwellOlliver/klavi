import type { ReactNode } from 'react';

/** A small key cap, for keyboard hints. */
export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>;
