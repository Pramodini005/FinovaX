import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { getAnalytics } from '@/api/analytics'
import { useAuthStore } from '@/store/authStore'
import { FinovaXAudio, isSoundEnabled, toggleSoundEnabled } from '@/utils/audio'

interface FlashcardItem {
  tag: string
  icon: string
  iconBg: string
  title: string
  summary: string
  route: string
  spec: string
  delayClass: string
}

const FLASHCARDS: FlashcardItem[] = [
  {
    tag: '01 · AGENTS',
    icon: 'account_tree',
    iconBg: 'bg-primary-container text-primary',
    title: 'Multi-Agent Audits',
    summary: 'Autonomous agents reconcile ledgers, ratios, risk flags, and compliance checks.',
    route: '/workflows',
    spec: 'Launches 6-stage LangGraph orchestration across extraction, financial ratios, risk, compliance, groundedness, and HITL synthesis.',
    delayClass: 'delay-1',
  },
  {
    tag: '02 · PROVENANCE',
    icon: 'fact_check',
    iconBg: 'bg-accent-container text-accent',
    title: 'Grounded RAG Chat',
    summary: 'Every answer links directly to exact document pages and retrieval scores.',
    route: '/chat',
    spec: 'Multi-turn scoped ChromaDB retrieval with inline clickable passage citations showing document name, page or sheet coordinates, and score.',
    delayClass: 'delay-2',
  },
  {
    tag: '03 · VAULT',
    icon: 'folder_managed',
    iconBg: 'bg-primary-container text-primary',
    title: 'Document Vault',
    summary: 'Ingest PDFs, DOCX, XLSX, CSV, and TXT workpapers with tenant isolation.',
    route: '/documents',
    spec: 'Drag-and-drop ingestion pipeline with real-time chunk indexing, structured financial metric extraction, and owner-scoped storage.',
    delayClass: 'delay-3',
  },
  {
    tag: '04 · HITL',
    icon: 'verified_user',
    iconBg: 'bg-accent-container text-accent',
    title: 'HITL Approvals',
    summary: 'Human-in-the-loop sign-off with persistent LangGraph checkpoint resume.',
    route: '/approvals',
    spec: 'Reviewers approve, reject, or request revisions on flagged variances with audit notes before Executive Dossiers are finalized.',
    delayClass: 'delay-4',
  },
  {
    tag: '05 · REPORTS',
    icon: 'picture_as_pdf',
    iconBg: 'bg-primary-container text-primary',
    title: 'Executive Dossiers',
    summary: 'Export board-ready HTML and PDF audit packages in one click.',
    route: '/reports',
    spec: 'Generates entity-scoped Executive Dossier PDFs and standalone HTML audit archives backed by verified ledger citations.',
    delayClass: 'delay-4',
  },
]

export function HomePage() {
  const token = useAuthStore((s) => s.token)
  const trackRef = useRef<HTMLDivElement>(null)
  const [flippedIndices, setFlippedIndices] = useState<Record<number, boolean>>({})
  const [allFlipped, setAllFlipped] = useState(false)
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled())

  const { data: analytics } = useQuery({
    queryKey: ['home-telemetry', Boolean(token)],
    queryFn: getAnalytics,
    enabled: Boolean(token),
    staleTime: 20_000,
  })

  useEffect(() => {
    const onSoundChange = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled: boolean }>).detail
      if (detail && typeof detail.enabled === 'boolean') setSoundOn(detail.enabled)
    }
    window.addEventListener('finovax:sound-changed', onSoundChange)
    return () => window.removeEventListener('finovax:sound-changed', onSoundChange)
  }, [])

  function toggleCard(idx: number) {
    FinovaXAudio.playClick()
    setFlippedIndices((prev) => ({ ...prev, [idx]: !prev[idx] }))
  }

  function handleFlipAll() {
    FinovaXAudio.playClick()
    const next = !allFlipped
    setAllFlipped(next)
    const map: Record<number, boolean> = {}
    FLASHCARDS.forEach((_, idx) => {
      map[idx] = next
    })
    setFlippedIndices(map)
  }

  function slideTrack(delta: number) {
    FinovaXAudio.playClick()
    trackRef.current?.scrollBy({ left: delta, behavior: 'smooth' })
  }

  return (
    <div className="min-h-screen flex flex-col relative overflow-hidden bg-primary">
      {/* Fallback Institutional Deep Gradient Backdrop behind video */}
      <div
        className="absolute inset-0 pointer-events-none z-0"
        style={{
          background:
            'radial-gradient(circle at 18% 22%, rgba(196, 231, 255, 0.16) 0%, transparent 45%), radial-gradient(circle at 82% 72%, rgba(2, 110, 39, 0.22) 0%, transparent 48%), linear-gradient(160deg, #00354A 0%, #005372 52%, #0C1E26 100%)',
        }}
        aria-hidden="true"
      />

      {/* Full-Page Visible Background Video */}
      <video
        src="/videos/home-bg.mp4"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover pointer-events-none z-0 opacity-90"
      />

      {/* Translucent Readability Scrim (keeps video clearly visible while preserving contrast) */}
      <div
        className="absolute inset-0 pointer-events-none z-[1]"
        style={{
          background:
            'linear-gradient(180deg, rgba(0, 53, 74, 0.35) 0%, rgba(0, 83, 114, 0.28) 50%, rgba(12, 30, 38, 0.55) 100%)',
        }}
        aria-hidden="true"
      />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-20 bg-primary/70 backdrop-blur-md border-b border-on-primary/15 px-gutter-lg py-gutter-md">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-gutter-md">
          <Link to="/home" className="flex items-center gap-gutter-sm">
            <div className="w-9 h-9 rounded bg-surface-container-lowest flex items-center justify-center text-primary font-headline font-bold text-title-md">
              FX
            </div>
            <div>
              <span className="font-headline text-headline-md text-on-primary tracking-tight block leading-none">
                FinovaX
              </span>
              <span className="font-label text-label-sm text-accent-container block mt-0.5">
                Audit Intelligence
              </span>
            </div>
          </Link>

          <nav aria-label="Site navigation" className="flex items-center gap-gutter-md sm:gap-gutter-lg">
            <a
              href="#top"
              onClick={() => FinovaXAudio.playClick()}
              className="font-label text-label-lg text-on-primary font-semibold hover:text-accent-container transition-colors duration-state-change"
            >
              Home
            </a>
            <Link
              to="/overview"
              onClick={() => FinovaXAudio.playClick()}
              className="font-label text-label-lg text-on-primary/90 hover:text-accent-container transition-colors duration-state-change"
            >
              {token ? 'Workspace' : 'Overview'}
            </Link>
            {token ? (
              <Link
                to="/dashboard"
                onClick={() => FinovaXAudio.playClick()}
                className="px-gutter-md py-1.5 rounded bg-accent text-on-accent font-label text-label-lg hover:bg-surface-container-lowest hover:text-primary transition-colors duration-state-change"
              >
                Open Console
              </Link>
            ) : (
              <div className="flex items-center gap-gutter-xs font-label text-label-lg">
                <Link
                  to="/login"
                  onClick={() => FinovaXAudio.playClick()}
                  className="text-on-primary/90 hover:text-accent-container transition-colors duration-state-change"
                >
                  Login
                </Link>
                <span className="text-on-primary/40" aria-hidden="true">
                  /
                </span>
                <Link
                  to="/register"
                  onClick={() => FinovaXAudio.playClick()}
                  className="text-accent-container font-semibold hover:text-on-primary transition-colors duration-state-change"
                >
                  Register
                </Link>
              </div>
            )}
            <button
              type="button"
              onClick={() => setSoundOn(toggleSoundEnabled())}
              aria-pressed={soundOn}
              aria-label="Toggle sound effects"
              title={soundOn ? 'Sound effects enabled' : 'Sound effects muted'}
              className="inline-flex items-center justify-center w-8 h-8 rounded-full text-on-primary/85 hover:bg-on-primary/15 hover:text-on-primary transition-colors duration-state-change cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {soundOn ? 'volume_up' : 'volume_off'}
              </span>
            </button>
          </nav>
        </div>
      </header>

      {/* Main Landing Content */}
      <main id="top" className="flex-1 relative z-10">
        {/* Hero Section */}
        <section id="platform" className="relative z-10 px-gutter-lg pt-section pb-gutter-xl border-b border-on-primary/15">
          <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-center">
            <div className="lg:col-span-7 flex flex-col gap-gutter-md">
              <div className="inline-flex items-center gap-gutter-xs self-start px-gutter-sm py-gutter-xs rounded-full bg-accent text-on-accent">
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  verified
                </span>
                <span className="font-label text-label-sm">Institutional Multi-Agent Audit Platform</span>
              </div>

              <h1 className="font-display text-display-md-mobile sm:text-display-md text-on-primary text-balance">
                Every financial figure verified, cited, and audit-ready.
              </h1>

              <p className="font-body text-body-md text-on-primary/95 max-w-prose text-pretty">
                FinovaX orchestrates autonomous audit agents across your 10-K filings, general ledgers, and spreadsheets—delivering grounded RAG answers, interactive provenance trails, and human-in-the-loop sign-off.
              </p>

              <div className="flex flex-wrap items-center gap-gutter-md pt-gutter-sm">
                <Link
                  to={token ? '/overview' : '/login'}
                  onClick={() => FinovaXAudio.playClick()}
                  className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm bg-accent text-on-accent rounded font-label text-label-lg shadow-sm hover:bg-surface-container-lowest hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-primary transition-colors duration-state-change ease-state-change"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    analytics
                  </span>
                  <span>{token ? 'Open Financial Overview' : 'Sign In to Workspace'}</span>
                </Link>

                <a
                  href="#flashcards"
                  onClick={() => FinovaXAudio.playClick()}
                  className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-on-primary/40 bg-primary/60 text-on-primary font-label text-label-lg hover:bg-on-primary/15 transition-colors duration-state-change"
                >
                  <span>Explore Capabilities</span>
                  <span className="material-symbols-outlined text-[18px] text-accent-container" aria-hidden="true">
                    arrow_downward
                  </span>
                </a>
              </div>
            </div>

            {/* Compact Institutional Snapshot Panel — Real backend counts when signed in, architecture summary when unauthenticated */}
            <div className="lg:col-span-5">
              <article className="bg-surface-container-lowest rounded-md border border-outline-variant/50 p-gutter-lg shadow-[0_20px_40px_-12px_rgba(0,0,0,0.35)] flex flex-col gap-gutter-md">
                <header className="flex items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-outline-variant/40">
                  <div>
                    <h2 className="font-title text-title-md text-on-surface">
                      {token ? 'Live Workspace Telemetry' : 'Platform Verification Architecture'}
                    </h2>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      {token ? 'Tenant-isolated live PostgreSQL + ChromaDB state' : 'Sign in to inspect your tenant ledger & workflows'}
                    </p>
                  </div>
                  <span
                    role="status"
                    className="shrink-0 inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-success-container text-on-success-container font-label text-label-sm"
                  >
                    {token ? analytics?.status === 'active' ? 'API Active' : 'Connected' : '6-Agent Mesh'}
                  </span>
                </header>

                <div className="grid grid-cols-2 gap-gutter-md">
                  <div className="bg-surface-container-lowest p-gutter-md rounded border border-outline-variant/40">
                    <span className="font-label text-label-sm text-on-surface-variant block">
                      {token ? 'Documents Indexed' : 'Supported Formats'}
                    </span>
                    <span className="font-mono text-mono-lg text-on-surface tabular-nums block mt-1">
                      {token ? String(analytics?.total_documents ?? '—') : '5 Types'}
                    </span>
                  </div>
                  <div className="bg-surface-container-lowest p-gutter-md rounded border border-outline-variant/40">
                    <span className="font-label text-label-sm text-on-surface-variant block">
                      {token ? 'Audit Workflows' : 'Workflow Nodes'}
                    </span>
                    <span className="font-mono text-mono-lg text-accent tabular-nums block mt-1">
                      {token ? String(analytics?.total_workflows ?? '—') : '6 Stages'}
                    </span>
                  </div>
                </div>

                <div className="bg-surface-container-lowest p-gutter-md rounded border border-outline-variant/40 flex items-center justify-between gap-gutter-sm">
                  <div className="min-w-0">
                    <span className="font-label text-label-sm text-on-surface-variant block">
                      {token ? 'Pending HITL Approvals' : 'Deterministic Engine'}
                    </span>
                    <span className="font-body text-body-sm text-on-surface block mt-0.5 truncate">
                      {token
                        ? `${analytics?.total_findings ?? 0} total agent findings logged`
                        : 'PDF, DOCX, XLSX, CSV & TXT Provenance'}
                    </span>
                  </div>
                  <span className="font-mono text-mono-sm text-success shrink-0">
                    {token ? `${analytics?.pending_approvals ?? 0} pending` : 'HITL Ready'}
                  </span>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* Animated Slidable Flash Cards Section */}
        <section id="flashcards" className="relative z-10 px-gutter-lg py-section">
          <div className="max-w-[1440px] mx-auto flex flex-col gap-gutter-lg">
            <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-gutter-md">
              <div>
                <h2 className="font-headline text-headline-lg text-on-primary">Platform Flashcards</h2>
                <p className="font-body text-body-md text-on-primary/90 mt-1">
                  Slide through capabilities or click any flashcard to flip between summary and technical specs.
                </p>
              </div>

              <div className="flex items-center gap-gutter-sm">
                <button
                  type="button"
                  onClick={() => slideTrack(-408)}
                  aria-label="Previous flashcard"
                  className="inline-flex items-center justify-center w-10 h-10 rounded border border-on-primary/35 bg-primary/70 text-on-primary hover:bg-on-primary/20 transition-colors duration-state-change cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    chevron_left
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => slideTrack(408)}
                  aria-label="Next flashcard"
                  className="inline-flex items-center justify-center w-10 h-10 rounded border border-on-primary/35 bg-primary/70 text-on-primary hover:bg-on-primary/20 transition-colors duration-state-change cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    chevron_right
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleFlipAll}
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-on-primary/35 bg-surface-container-lowest text-primary font-label text-label-lg hover:bg-surface-container-low transition-colors duration-state-change cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                    flip
                  </span>
                  <span>{allFlipped ? 'Reset All Cards' : 'Flip All Cards'}</span>
                </button>
              </div>
            </header>

            <div
              ref={trackRef}
              className="flex gap-gutter-lg overflow-x-auto scroll-smooth snap-x snap-mandatory pb-gutter-sm items-stretch"
            >
              {FLASHCARDS.map((card, idx) => {
                const flipped = Boolean(flippedIndices[idx])
                return (
                  <div
                    key={card.tag}
                    role="button"
                    tabIndex={0}
                    aria-pressed={flipped}
                    onClick={() => toggleCard(idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        toggleCard(idx)
                      }
                    }}
                    className={`flashcard animate-flashcard ${card.delayClass} flex-none w-80 sm:w-96 snap-start bg-surface-container-lowest rounded-md border border-outline-variant/50 p-gutter-lg shadow-[0_2px_10px_-2px_rgba(15,41,66,0.05)] hover:-translate-y-1 hover:border-accent/70 hover:shadow-[0_12px_24px_-6px_rgba(15,41,66,0.12)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary transition-transform duration-surface-enter ease-surface-enter cursor-pointer flex flex-col justify-between gap-gutter-md`}
                  >
                    {!flipped ? (
                      <div className="flex flex-col gap-gutter-md">
                        <div className="flex items-center justify-between gap-gutter-sm">
                          <div className={`w-10 h-10 rounded flex items-center justify-center ${card.iconBg}`}>
                            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                              {card.icon}
                            </span>
                          </div>
                          <span className="font-mono text-mono-sm text-accent">{card.tag}</span>
                        </div>
                        <div>
                          <h3 className="font-headline text-headline-md text-on-surface">{card.title}</h3>
                          <p className="font-body text-body-md text-on-surface-variant mt-gutter-xs">{card.summary}</p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-gutter-md">
                        <div className="flex items-center justify-between gap-gutter-sm">
                          <span className="font-label text-label-sm text-accent uppercase tracking-wider">
                            Technical Spec
                          </span>
                          <Link
                            to={card.route}
                            onClick={(e) => {
                              e.stopPropagation()
                              FinovaXAudio.playClick()
                            }}
                            className="font-mono text-mono-sm text-primary hover:underline"
                          >
                            {card.route}
                          </Link>
                        </div>
                        <p className="font-body text-body-sm text-on-surface leading-relaxed">{card.spec}</p>
                      </div>
                    )}

                    <footer className="pt-gutter-sm border-t border-outline-variant/30 flex items-center justify-between">
                      <span className="font-label text-label-sm text-accent">
                        {flipped ? 'Show summary' : 'Click to flip'}
                      </span>
                      <span className="material-symbols-outlined text-[16px] text-accent" aria-hidden="true">
                        autorenew
                      </span>
                    </footer>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* Website Motive Section */}
        <section id="motive" className="relative z-10 border-t border-on-primary/15 px-gutter-lg py-section">
          <div className="max-w-[1440px] mx-auto flex flex-col gap-gutter-xl">
            <div className="max-w-3xl flex flex-col gap-gutter-sm">
              <span className="inline-flex items-center gap-gutter-xs self-start px-gutter-sm py-gutter-xs rounded-full bg-accent text-on-accent font-label text-label-sm">
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  track_changes
                </span>
                Our Motive
              </span>
              <h2 className="font-headline text-headline-lg text-on-primary text-balance">
                Built to eliminate unverified numbers and audit guesswork.
              </h2>
              <p className="font-body text-body-md text-on-primary/95 text-pretty">
                Corporate controllers and audit teams spend weeks manually cross-checking 10-K filings, ERP general ledgers, and multi-tab spreadsheets—while generic AI tools produce fluent answers without proof. FinovaX exists to make every financial insight deterministic, traceable to its exact source passage, and governed by human sign-off.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
              <article className="bg-surface-container-lowest rounded-md border border-outline-variant/50 p-gutter-lg shadow-[0_20px_40px_-12px_rgba(0,0,0,0.25)] flex flex-col gap-gutter-sm">
                <div className="w-10 h-10 rounded bg-primary-container text-on-primary-container flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    fact_check
                  </span>
                </div>
                <h3 className="font-headline text-headline-md text-on-surface">Zero-Hallucination Provenance</h3>
                <p className="font-body text-body-md text-on-surface-variant">
                  Every KPI, variance alert, and chat response is anchored to its exact document name, page number, sheet, and retrieval score so auditors can verify in one click.
                </p>
              </article>

              <article className="bg-surface-container-lowest rounded-md border border-outline-variant/50 p-gutter-lg shadow-[0_20px_40px_-12px_rgba(0,0,0,0.25)] flex flex-col gap-gutter-sm">
                <div className="w-10 h-10 rounded bg-secondary-container text-on-secondary-container flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    hub
                  </span>
                </div>
                <h3 className="font-headline text-headline-md text-on-surface">Autonomous Reconciliation</h3>
                <p className="font-body text-body-md text-on-surface-variant">
                  Specialized audit agents inspect financial statements, variance thresholds, and compliance rules in parallel—surfacing anomalies before close.
                </p>
              </article>

              <article className="bg-surface-container-lowest rounded-md border border-outline-variant/50 p-gutter-lg shadow-[0_20px_40px_-12px_rgba(0,0,0,0.25)] flex flex-col gap-gutter-sm">
                <div className="w-10 h-10 rounded bg-accent-container text-on-accent-container flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    gavel
                  </span>
                </div>
                <h3 className="font-headline text-headline-md text-on-surface">Human-in-the-Loop Governance</h3>
                <p className="font-body text-body-md text-on-surface-variant">
                  Automation never bypasses accountability. Reviewers hold final sign-off through structured Approve, Reject, and Needs Revision workflows with audit notes.
                </p>
              </article>
            </div>
          </div>
        </section>
      </main>

      {/* Institutional Footer */}
      <footer className="relative z-10 bg-primary/80 border-t border-on-primary/15 px-gutter-lg py-gutter-lg">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-gutter-md">
          <p className="font-body text-body-sm text-on-primary/90">
            FinovaX Institutional Audit Platform · SOC 2 Type II &amp; ASC 606 Ready
          </p>
          <div className="flex items-center gap-gutter-lg">
            <Link to="/login" className="font-label text-label-sm text-on-primary hover:text-accent-container">
              Sign In
            </Link>
            <Link to="/register" className="font-label text-label-sm text-accent-container hover:text-on-primary">
              Create Account
            </Link>
            <Link to="/overview" className="font-label text-label-sm text-on-primary hover:text-accent-container">
              Financial Overview
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
