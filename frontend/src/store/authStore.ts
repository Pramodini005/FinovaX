import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { UserResponse } from '@/types/api'

interface AuthState {
  token: string | null
  user: UserResponse | null
  setAuth: (token: string, user: UserResponse) => void
  logout: () => void
  isAuthenticated: () => boolean
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      setAuth: (token, user) => set({ token, user }),
      logout: () => set({ token: null, user: null }),
      isAuthenticated: () => !!get().token,
    }),
    {
      name: 'finnovax-auth',
      // Only persist token and user — not methods
      partialize: (state) => ({ token: state.token, user: state.user }),
    }
  )
)
