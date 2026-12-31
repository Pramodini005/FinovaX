import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface GovernancePreferences {
  requireDualSignoffHighRisk: boolean
  varianceThreshold: number
  minCitationScore: number
  strictEvidenceGrounding: boolean
  escalationCriticalEmails: boolean
  escalationSlackDigest: boolean
}

interface PreferencesState extends GovernancePreferences {
  updatePreferences: (patch: Partial<GovernancePreferences>) => void
  resetPreferences: () => void
}

const DEFAULT_PREFS: GovernancePreferences = {
  requireDualSignoffHighRisk: true,
  varianceThreshold: 50000,
  minCitationScore: 0.75,
  strictEvidenceGrounding: true,
  escalationCriticalEmails: true,
  escalationSlackDigest: true,
}

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      ...DEFAULT_PREFS,
      updatePreferences: (patch) => set((state) => ({ ...state, ...patch })),
      resetPreferences: () => set(DEFAULT_PREFS),
    }),
    {
      name: 'finovax-governance-prefs',
    }
  )
)
