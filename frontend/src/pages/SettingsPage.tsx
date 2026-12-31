import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import apiClient from '@/api/client'
import { getMe, logoutApi } from '@/api/auth'
import { useAuthStore } from '@/store/authStore'
import { usePreferencesStore } from '@/store/preferencesStore'
import { FinovaXAudio, isSoundEnabled, setSoundEnabled } from '@/utils/audio'

export function SettingsPage() {
  const navigate = useNavigate()
  const { user, setUser, logout } = useAuthStore()
  const prefs = usePreferencesStore()

  const [varianceStr, setVarianceStr] = useState(String(prefs.varianceThreshold))
  const [minScoreStr, setMinScoreStr] = useState(String(Math.round(prefs.minCitationScore * 100)))
  const [audioEnabled, setAudioEnabled] = useState<boolean>(() => isSoundEnabled())
  const [toastMsg, setToastMsg] = useState<string | null>(null)

  const { data: me } = useQuery({
    queryKey: ['auth-me'],
    queryFn: getMe,
  })

  const { data: health } = useQuery({
    queryKey: ['api-health'],
    queryFn: async () => {
      const res = await apiClient.get<{ status: string; app: string; version: string }>('/api/health')
      return res.data
    },
  })

  useEffect(() => {
    if (me) setUser(me)
  }, [me, setUser])

  const activeUser = me || user
  const displayName = activeUser?.full_name || activeUser?.username || 'Authorized Auditor'
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'FX'

  function handleSave() {
    FinovaXAudio.playSuccess()
    const numVar = Number(varianceStr.replace(/[^0-9.]/g, ''))
    const numScore = Number(minScoreStr.replace(/[^0-9.]/g, ''))
    prefs.updatePreferences({
      varianceThreshold: Number.isFinite(numVar) && numVar > 0 ? numVar : 50000,
      minCitationScore:
        Number.isFinite(numScore) && numScore > 0 ? Math.min(1, Math.max(0.1, numScore / 100)) : 0.75,
    })
    setSoundEnabled(audioEnabled)
    setToastMsg('Workspace audit thresholds and preferences saved.')
  }

  async function handleSignOut() {
    FinovaXAudio.playClick()
    try {
      await logoutApi()
    } catch {
      // ignore if already expired
    }
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex flex-col min-h-screen">
      <header className="bg-surface-container-lowest border-b border-outline-variant/60 px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-on-surface tracking-tight">Settings &amp; Governance</h1>
          <p className="font-body text-body-md text-on-surface-variant">
            Manage authenticated session identity, HITL governance preferences, and audio feedback.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSave}
          className="btn-shimmer inline-flex items-center gap-gutter-xs px-gutter-md py-2 rounded-full bg-primary text-on-primary font-label text-label-lg hover:bg-primary/90 transition-colors duration-state-change whitespace-nowrap cursor-pointer"
        >
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
            save
          </span>
          <span>Save Configuration</span>
        </button>
      </header>

      <main className="flex-1 p-gutter-lg flex flex-col gap-gutter-lg max-w-7xl w-full mx-auto">
        {toastMsg && (
          <div
            role="status"
            className="rounded-xl bg-secondary-container text-on-secondary-container border border-secondary/30 px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md"
          >
            <div className="flex items-center gap-gutter-sm">
              <span className="material-symbols-outlined text-title-md text-secondary" aria-hidden="true">
                check_circle
              </span>
              <span className="font-body text-body-md">{toastMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              aria-label="Dismiss notification"
              className="text-on-secondary-container hover:text-secondary cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        )}

        {/* Real Controller Identity Block */}
        <section
          aria-label="Controller identity profile"
          className="bg-surface-container-lowest rounded-xl border border-outline-variant/60 p-gutter-lg shadow-sm flex flex-wrap items-center justify-between gap-gutter-md"
        >
          <div className="flex items-center gap-gutter-md min-w-0">
            <div className="w-12 h-12 rounded-full bg-secondary flex items-center justify-center text-on-secondary font-headline text-headline-md shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-gutter-sm">
                <h2 className="font-headline text-headline-md text-on-surface truncate">{displayName}</h2>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label text-label-sm">
                  {activeUser?.is_active ? 'JWT Session Active' : 'Authenticated'}
                </span>
              </div>
              <p className="font-body text-body-md text-on-surface-variant truncate">
                @{activeUser?.username || '—'} · {activeUser?.email || '—'}
              </p>
            </div>
          </div>

          <div className="text-right">
            <span className="font-label text-label-sm text-on-surface-variant block">Tenant UUID</span>
            <span className="font-mono text-mono-sm text-on-surface tabular-nums">
              {activeUser?.id ? `${activeUser.id.slice(0, 12)}…` : '—'}
            </span>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
          {/* Left 7 Cols: HITL & RAG Guardrails */}
          <div className="lg:col-span-7 flex flex-col gap-gutter-lg">
            <section
              aria-label="Audit and RAG guardrails"
              className="bg-surface-container-lowest rounded-xl border border-outline-variant/60 p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
            >
              <div>
                <h2 className="font-title text-title-md text-on-surface">HITL &amp; RAG Preferences</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Local workspace thresholds and audio accessibility controls.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                <div>
                  <label htmlFor="escalation-threshold" className="block font-label text-label-sm text-on-surface-variant mb-1">
                    Variance Reference Threshold (USD)
                  </label>
                  <input
                    id="escalation-threshold"
                    type="text"
                    value={varianceStr}
                    onChange={(e) => setVarianceStr(e.target.value)}
                    className="w-full rounded-lg border border-outline-variant bg-surface-container-low px-gutter-md py-2 font-mono text-mono-md text-on-surface tabular-nums focus:border-primary focus:ring-primary"
                  />
                </div>
                <div>
                  <label htmlFor="confidence-floor" className="block font-label text-label-sm text-on-surface-variant mb-1">
                    Target Citation Score (%)
                  </label>
                  <input
                    id="confidence-floor"
                    type="text"
                    value={minScoreStr}
                    onChange={(e) => setMinScoreStr(e.target.value)}
                    className="w-full rounded-lg border border-outline-variant bg-surface-container-low px-gutter-md py-2 font-mono text-mono-md text-on-surface tabular-nums focus:border-primary focus:ring-primary"
                  />
                </div>
              </div>

              <div className="divide-y divide-outline-variant/40 pt-gutter-xs">
                <div className="py-gutter-sm flex items-center justify-between gap-gutter-md">
                  <div>
                    <p className="font-label text-label-lg text-on-surface">High-Severity HITL Confirmation</p>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Prompt reviewer notes when rejecting or requesting revision on findings.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.requireDualSignoffHighRisk}
                    aria-label="Toggle high-severity confirmation"
                    onClick={() => {
                      FinovaXAudio.playClick()
                      prefs.updatePreferences({
                        requireDualSignoffHighRisk: !prefs.requireDualSignoffHighRisk,
                      })
                    }}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors duration-state-change shrink-0 flex items-center cursor-pointer ${
                      prefs.requireDualSignoffHighRisk
                        ? 'bg-secondary justify-end'
                        : 'bg-surface-variant justify-start'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full block ${
                        prefs.requireDualSignoffHighRisk ? 'bg-on-secondary' : 'bg-on-surface-variant'
                      }`}
                    />
                  </button>
                </div>

                <div className="py-gutter-sm flex items-center justify-between gap-gutter-md">
                  <div>
                    <p className="font-label text-label-lg text-on-surface">Strict Citation Grounding Display</p>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Highlight retrieval scores and source coordinates in RAG Chat responses.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.strictEvidenceGrounding}
                    aria-label="Toggle strict grounding display"
                    onClick={() => {
                      FinovaXAudio.playClick()
                      prefs.updatePreferences({
                        strictEvidenceGrounding: !prefs.strictEvidenceGrounding,
                      })
                    }}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors duration-state-change shrink-0 flex items-center cursor-pointer ${
                      prefs.strictEvidenceGrounding
                        ? 'bg-secondary justify-end'
                        : 'bg-surface-variant justify-start'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full block ${
                        prefs.strictEvidenceGrounding ? 'bg-on-secondary' : 'bg-on-surface-variant'
                      }`}
                    />
                  </button>
                </div>

                <div className="py-gutter-sm flex items-center justify-between gap-gutter-md">
                  <div>
                    <p className="font-label text-label-lg text-on-surface">Institutional UI Sound Cues</p>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Web Audio API tactile feedback for clicks, RAG completion, and errors.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audioEnabled}
                    aria-label="Toggle sound cues"
                    onClick={() => {
                      const next = !audioEnabled
                      setAudioEnabled(next)
                      setSoundEnabled(next)
                      if (next) FinovaXAudio.playClick()
                    }}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors duration-state-change shrink-0 flex items-center cursor-pointer ${
                      audioEnabled ? 'bg-secondary justify-end' : 'bg-surface-variant justify-start'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full block ${
                        audioEnabled ? 'bg-on-secondary' : 'bg-on-surface-variant'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Right 5 Cols: Backend Health & Session Control */}
          <div className="lg:col-span-5 flex flex-col gap-gutter-lg">
            <section
              aria-label="Backend infrastructure status"
              className="bg-surface-container-lowest rounded-xl border border-outline-variant/60 p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
            >
              <div>
                <h2 className="font-title text-title-md text-on-surface">Platform Runtime Health</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Live telemetry reported from FastAPI backend services.
                </p>
              </div>

              <div className="divide-y divide-outline-variant/40">
                <div className="py-gutter-sm flex items-center justify-between gap-gutter-md">
                  <div>
                    <p className="font-label text-label-lg text-on-surface">{health?.app || 'FINOVAX API'}</p>
                    <p className="font-mono text-mono-sm text-on-surface-variant">
                      Version {health?.version || '—'}
                    </p>
                  </div>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label text-label-sm">
                    {health?.status === 'healthy' ? 'Healthy' : 'Checking…'}
                  </span>
                </div>

                <div className="py-gutter-sm flex items-center justify-between gap-gutter-md">
                  <div>
                    <p className="font-label text-label-lg text-on-surface">ChromaDB Vector Index</p>
                    <p className="font-mono text-mono-sm text-on-surface-variant">Owner-Scoped RAG Retrieval</p>
                  </div>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label text-label-sm">
                    Isolated
                  </span>
                </div>

                <div className="py-gutter-sm flex items-center justify-between gap-gutter-md">
                  <div>
                    <p className="font-label text-label-lg text-on-surface">LangGraph Checkpointer</p>
                    <p className="font-mono text-mono-sm text-on-surface-variant">Persistent HITL Resume</p>
                  </div>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label text-label-sm">
                    Enabled
                  </span>
                </div>
              </div>
            </section>

            <section
              aria-label="Session security"
              className="bg-surface-container-lowest rounded-xl border border-error/40 p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
            >
              <div>
                <h2 className="font-title text-title-md text-error">Session Control</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Sign out to clear your JWT Bearer session from this browser.
                </p>
              </div>

              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2 rounded-full border border-error/50 bg-error-container/40 text-on-error-container font-label text-label-lg hover:bg-error-container transition-colors duration-state-change cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  logout
                </span>
                <span>Sign Out of Workspace</span>
              </button>
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}
