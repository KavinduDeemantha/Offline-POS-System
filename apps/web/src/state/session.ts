import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Session } from '../data/types';

interface SessionState { session: Session | null; setSession: (session: Session) => void; signOut: () => void }
export const useSession = create<SessionState>()(persist((set) => ({
  session: null,
  setSession: (session) => set({ session }),
  signOut: () => set({ session: null }),
}), { name: 'darimac-pos-session', storage: createJSONStorage(() => localStorage), partialize: (state) => ({ session: state.session }) }));

interface CartState { lines: Array<{ variantId: string; productName: string; variantName: string; sku: string; quantity: number; unitPriceCents: number }>; add: (line: CartState['lines'][number]) => void; setQuantity: (variantId: string, quantity: number) => void; remove: (variantId: string) => void; clear: () => void }
export const useCart = create<CartState>((set) => ({
  lines: [],
  add: (line) => set((state) => {
    const current = state.lines.find((item) => item.variantId === line.variantId);
    return { lines: current ? state.lines.map((item) => item.variantId === line.variantId ? { ...item, quantity: item.quantity + line.quantity } : item) : [...state.lines, line] };
  }),
  setQuantity: (variantId, quantity) => set((state) => ({ lines: quantity <= 0 ? state.lines.filter((item) => item.variantId !== variantId) : state.lines.map((item) => item.variantId === variantId ? { ...item, quantity: Math.min(999, Math.floor(quantity)) } : item) })),
  remove: (variantId) => set((state) => ({ lines: state.lines.filter((item) => item.variantId !== variantId) })),
  clear: () => set({ lines: [] }),
}));
