import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { actionApproval } from '@/api/approvals'
import { approveFinding, getPendingApprovals } from '@/api/workflows'
import { useAuthStore } from '@/store/authStore'
import type { ApprovalStatus, PendingFindingApproval } from '@/types/api'
import { FinovaXAudio } from '@/utils/audio'
import { extractApiError, formatDate } from '@/utils/format'

interface SignOffEntry {
  id: string
  title: string
  decision: ApprovalStatus
  reviewer: string
  timestamp: string
}

const NODE_POSITIONS = [
  'top-1 left-1/2 -translate-x-1/2',
  'right-1 top-1/2 -translate-y-1/2',
  'bottom-1 left-1/2 -translate-x-1/2',
  'left-1 top-1/2 -translate-y-1/2',
]

export function ApprovalsPage() {
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const [severityFilter, setSeverityFilter] = useState<string>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [reviewerNotes, setReviewerNotes] = useState<string>('')
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [sessionLog, setSessionLog] = useState<SignOffEntry[]>([])

  const { data: approvals = [], isLoading, error } = useQuery({
    queryKey: ['pending-approvals'],
    queryFn: getPendingApprovals,
    refetchOnMount: 'always',
  })

  const filtered = useMemo(() => {
    if (severityFilter === 'all') return approvals
    return approvals.filter((a) => (a.severity || '').toLowerCase() === severityFilter)
  }, [approvals, severityFilter])

  useEffect(() => {
    if (filtered.length > 0 && (!selectedId || !filtered.some((a) => a.id === selectedId))) {
      setSelectedId(filtered[0].id)
    } else if (filtered.length === 0) {
      setSelectedId(null)
    }
  }, [filtered, selectedId])

  const activeItem: PendingFindingApproval | undefined =
    filtered.find((a) => a.id === selectedId) ?? filtered[0]

  const decisionMutation = useMutation({
    mutationFn: async ({
      item,
      decision,
      notes,
    }: {
      item: PendingFindingApproval
      decision: 'APPROVED' | 'REJECTED' | 'NEEDS_REVISION'
      notes?: string
    }) => {
      if (item.approval_id) {
        return actionApproval(item.approval_id, {
          action: decision,
          reviewer_notes: notes || undefined,
        })
      }
      return approveFinding(item.id, decision === 'APPROVED', notes || undefined, decision)
    },
    onSuccess: (_res, vars) => {
      FinovaXAudio.playSuccess()
      setReviewerNotes('')
      setErrorMsg(null)
      setToastMsg(`Finding "${vars.item.title}" recorded as ${vars.decision}.`)
      setSessionLog((prev) => [
        {
          id: vars.item.id,
          title: vars.item.title,
          decision: vars.decision,
          reviewer: user?.full_name || user?.username || 'Controller',
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ])
      queryClient.invalidateQueries({ queryKey: ['pending-approvals'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-summary'] })
      queryClient.invalidateQueries({ queryKey: ['workflows-list'] })
      queryClient.invalidateQueries({ queryKey: ['workflow-detail'] })
      queryClient.invalidateQueries({ queryKey: ['reports'] })
    },
    onError: (err) => {
      FinovaXAudio.playError()
      setErrorMsg(extractApiError(err))
    },
  })

  async function handleBatchApproveAll() {
    if (filtered.length === 0 || decisionMutation.isPending) return
    FinovaXAudio.playClick()
    setErrorMsg(null)
    for (const item of filtered) {
      try {
        await decisionMutation.mutateAsync({
          item,
          decision: 'APPROVED',
          notes: 'Batch approved via HITL Controller Sign-Off Loop',
        })
      } catch {
        break
      }
    }
  }

  const ringNodes = filtered.slice(0, 4)

  return (
    <div className="flex flex-col min-h-screen bg-surface">
      {/* Sticky Approvals Header */}
      <header className="sticky top-0 z-20 bg-surface-container-lowest/95 backdrop-blur-sm border-b border-outline-variant/50 px-gutter-lg py-gutter-md">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg text-on-surface">HITL Approvals</h1>
            <p className="font-body text-body-sm text-on-surface-variant">
              Circular exception review loop — inspect grounded evidence and record binding controller sign-off.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <div>
              <label htmlFor="severity-filter" className="sr-only">
                Filter by severity
              </label>
              <select
                id="severity-filter"
                value={severityFilter}
                onChange={(e) => {
                  FinovaXAudio.playClick()
                  setSeverityFilter(e.target.value)
                }}
                className="rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-lg py-gutter-sm pl-gutter-md pr-8 focus:border-primary focus:ring-1 focus:ring-primary"
              >
                <option value="all">All Severities ({approvals.length})</option>
                <option value="critical">Critical Only</option>
                <option value="high">High Only</option>
                <option value="medium">Medium Only</option>
                <option value="low">Low Only</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleBatchApproveAll}
              disabled={filtered.length === 0 || decisionMutation.isPending}
              className="btn-shimmer inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm bg-secondary text-on-secondary rounded-full font-label text-label-lg shadow-sm hover:bg-primary disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary transition-colors duration-state-change cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                done_all
              </span>
              <span>Approve All ({filtered.length})</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 px-gutter-lg py-gutter-lg">
        <div className="max-w-7xl mx-auto flex flex-col gap-gutter-lg">
          {toastMsg && (
            <div
              role="status"
              className="rounded-full bg-success-container text-on-success-container border border-success/30 px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md"
            >
              <div className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  verified
                </span>
                <span className="font-label text-label-lg">{toastMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setToastMsg(null)}
                aria-label="Dismiss notification"
                className="text-on-success-container hover:opacity-75 cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
          )}

          {(errorMsg || error) && (
            <div role="alert" className="rounded-md bg-error-container text-on-error-container border border-error/30 px-gutter-md py-gutter-sm font-body text-body-sm">
              {errorMsg || extractApiError(error)}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
            {/* Left 7 Cols: Circular HITL Approval Loop */}
            <section
              aria-label="Circular approval loop"
              className="lg:col-span-7 rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col items-center gap-gutter-md"
            >
              <div className="w-full flex items-center justify-between gap-gutter-sm">
                <div>
                  <h2 className="font-headline text-headline-md text-on-surface">Controller Sign-Off Loop</h2>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {filtered.length > 0
                      ? 'Select a circular exception node to review and sign off'
                      : 'All pending findings reviewed'}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded-full font-label text-label-sm shrink-0 whitespace-nowrap ${
                    filtered.length > 0
                      ? 'bg-warning-container text-on-warning-container'
                      : 'bg-success-container text-on-success-container'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-current" aria-hidden="true" />
                  <span>{isLoading ? 'Loading…' : `${filtered.length} Pending`}</span>
                </span>
              </div>

              <div className={`relative w-full max-w-[420px] aspect-square flex items-center justify-center my-2 ${filtered.length === 0 ? 'loop-paused' : ''}`}>
                <svg viewBox="0 0 440 440" className="w-full h-full" aria-hidden="true">
                  <circle cx="220" cy="220" r="164" fill="none" stroke="#C4E7FF" strokeWidth="2" />
                  <circle
                    cx="220"
                    cy="220"
                    r="148"
                    fill="none"
                    stroke="#005372"
                    strokeWidth="4"
                    strokeDasharray="16 12"
                    className="loop-ring-flow"
                  />
                  <circle
                    cx="220"
                    cy="220"
                    r="88"
                    fill="none"
                    stroke="#9D4300"
                    strokeWidth="2"
                    strokeDasharray="8 10"
                    className="loop-orbit-spin-reverse"
                  />
                  <g className="loop-orbit-spin">
                    <circle cx="220" cy="72" r="7" fill="#9D4300" />
                    <circle cx="220" cy="368" r="6" fill="#026E27" />
                  </g>
                </svg>

                {/* Center Circular Controller Gate */}
                <div className="absolute w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-primary text-on-primary shadow-lg flex flex-col items-center justify-center text-center p-2 border-4 border-primary-container z-10">
                  <span className="material-symbols-outlined text-headline-lg" aria-hidden="true">
                    verified_user
                  </span>
                  <span className="font-headline text-label-lg sm:text-title-md leading-tight mt-0.5">HITL Gate</span>
                  <span className="font-mono text-mono-sm text-primary-container tabular-nums">
                    {filtered.length} open
                  </span>
                </div>

                {/* Up to 4 Orbiting Circular Exception Nodes */}
                {ringNodes.map((node, idx) => {
                  const isSel = activeItem?.id === node.id
                  const isCrit = ['CRITICAL', 'HIGH'].includes((node.severity || '').toUpperCase())
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => {
                        FinovaXAudio.playClick()
                        setSelectedId(node.id)
                      }}
                      className={`absolute ${NODE_POSITIONS[idx]} w-24 h-24 sm:w-28 sm:h-28 rounded-full shadow-md flex items-center justify-center hover:scale-105 transition-transform duration-state-change cursor-pointer z-20 ${
                        isSel
                          ? 'bg-primary text-on-primary border-4 border-surface-container-lowest'
                          : isCrit
                            ? 'bg-surface-container-lowest text-on-surface border-2 border-error'
                            : 'bg-surface-container-lowest text-on-surface border-2 border-accent'
                      }`}
                    >
                      <span className="flex flex-col items-center justify-center text-center p-2 max-w-full">
                        <span className={`font-mono text-[11px] truncate max-w-full ${isSel ? 'text-primary-container' : 'text-primary'}`}>
                          {node.id.slice(0, 6).toUpperCase()}
                        </span>
                        <span className="font-mono text-mono-sm tabular-nums mt-0.5">
                          {Math.round((node.confidence || 0) * 100)}%
                        </span>
                        <span
                          className={`font-label text-[11px] ${
                            isSel ? 'text-on-primary/90' : isCrit ? 'text-error' : 'text-accent'
                          }`}
                        >
                          {node.severity}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>

              {/* Overflow Queue Selector if > 4 pending */}
              {filtered.length > 4 && (
                <div className="w-full pt-gutter-sm border-t border-outline-variant/30 flex flex-wrap gap-gutter-xs">
                  {filtered.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`px-3 py-1 rounded-full font-mono text-[11px] cursor-pointer ${
                        activeItem?.id === item.id
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-container text-on-surface-variant'
                      }`}
                    >
                      {item.id.slice(0, 6).toUpperCase()} · {item.severity}
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Right 5 Cols: Inspector & Sign-Off Log */}
            <div className="lg:col-span-5 flex flex-col gap-gutter-lg">
              <section
                aria-label="Selected exception sign-off"
                className="rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
              >
                {activeItem ? (
                  <>
                    <div className="flex items-center justify-between gap-gutter-sm border-b border-outline-variant/30 pb-gutter-sm">
                      <div className="flex items-center gap-gutter-sm">
                        <span className="font-mono text-mono-sm text-primary">
                          FINDING-{activeItem.id.slice(0, 8).toUpperCase()}
                        </span>
                        <span
                          className={`px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${
                            ['CRITICAL', 'HIGH'].includes((activeItem.severity || '').toUpperCase())
                              ? 'bg-error-container text-on-error-container'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {activeItem.severity}
                        </span>
                      </div>
                      <span className="font-mono text-mono-sm text-secondary tabular-nums">
                        {Math.round((activeItem.confidence || 0) * 100)}% conf
                      </span>
                    </div>

                    <div>
                      <h2 className="font-headline text-headline-md text-on-surface">{activeItem.title}</h2>
                      <p className="font-body text-body-sm text-on-surface-variant mt-1">{activeItem.description}</p>
                    </div>

                    <div className="p-gutter-sm rounded bg-surface-container-low border border-outline-variant/30 flex items-center justify-between gap-gutter-sm min-w-0">
                      <span className="font-mono text-mono-sm text-primary truncate">
                        {activeItem.entity_name ? `${activeItem.entity_name} · ` : ''}
                        {activeItem.citations.length > 0 ? activeItem.citations.join(', ') : 'Workflow Finding'}
                      </span>
                      <Link
                        to={`/workflows/${activeItem.workflow_id}`}
                        className="font-label text-label-sm text-accent hover:underline shrink-0"
                      >
                        View Run →
                      </Link>
                    </div>

                    <div>
                      <label htmlFor="reviewer-notes" className="block font-label text-label-sm text-on-surface-variant mb-1">
                        Controller Sign-Off Notes (optional)
                      </label>
                      <textarea
                        id="reviewer-notes"
                        rows={2}
                        value={reviewerNotes}
                        onChange={(e) => setReviewerNotes(e.target.value)}
                        placeholder="Add rationale or remediation instructions..."
                        className="w-full rounded border border-outline-variant bg-surface-container-lowest p-gutter-sm font-body text-body-sm text-on-surface focus:border-primary focus:ring-primary"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-gutter-xs pt-gutter-sm border-t border-outline-variant/30">
                      <button
                        type="button"
                        disabled={decisionMutation.isPending}
                        onClick={() =>
                          decisionMutation.mutate({
                            item: activeItem,
                            decision: 'REJECTED',
                            notes: reviewerNotes,
                          })
                        }
                        className="px-gutter-md py-gutter-xs rounded-full border border-error/40 text-error hover:bg-error-container font-label text-label-sm cursor-pointer disabled:opacity-50"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={decisionMutation.isPending}
                        onClick={() =>
                          decisionMutation.mutate({
                            item: activeItem,
                            decision: 'NEEDS_REVISION',
                            notes: reviewerNotes,
                          })
                        }
                        className="px-gutter-md py-gutter-xs rounded-full border border-accent/40 text-accent hover:bg-accent-container font-label text-label-sm cursor-pointer disabled:opacity-50"
                      >
                        Needs Revision
                      </button>
                      <button
                        type="button"
                        disabled={decisionMutation.isPending}
                        onClick={() =>
                          decisionMutation.mutate({
                            item: activeItem,
                            decision: 'APPROVED',
                            notes: reviewerNotes,
                          })
                        }
                        className="btn-shimmer inline-flex items-center gap-1 px-gutter-md py-gutter-xs rounded-full bg-secondary text-on-secondary hover:bg-primary font-label text-label-sm cursor-pointer disabled:opacity-50"
                      >
                        <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                          check
                        </span>
                        <span>Approve</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="py-gutter-lg text-center flex flex-col items-center gap-gutter-sm">
                    <span className="material-symbols-outlined text-[32px] text-secondary" aria-hidden="true">
                      task_alt
                    </span>
                    <h2 className="font-headline text-headline-md text-on-surface">Queue Clear</h2>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      No pending findings await human approval. Launch an audit workflow to review new variances.
                    </p>
                    <Link
                      to="/workflows"
                      className="mt-1 px-gutter-md py-1.5 rounded-full bg-primary text-on-primary font-label text-label-sm"
                    >
                      Open Agent Workflows
                    </Link>
                  </div>
                )}
              </section>

              <section
                aria-label="Controller sign-off audit log"
                className="rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col gap-gutter-sm"
              >
                <div className="flex items-center justify-between gap-gutter-sm">
                  <h2 className="font-headline text-headline-md text-on-surface truncate">Session Sign-Off Log</h2>
                  <span className="font-mono text-mono-sm text-on-surface-variant shrink-0">Persisted to DB</span>
                </div>
                {sessionLog.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-variant py-1">
                    Decisions made in this session appear here and resume their LangGraph checkpoints automatically.
                  </p>
                ) : (
                  <ul className="divide-y divide-outline-variant/30 max-h-56 overflow-y-auto">
                    {sessionLog.map((entry, idx) => (
                      <li key={`${entry.id}-${idx}`} className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                        <div className="min-w-0">
                          <span className="font-body text-body-sm text-on-surface block truncate">
                            <strong className="font-mono text-primary">{entry.id.slice(0, 6).toUpperCase()}</strong> · {entry.title}
                          </span>
                          <span className="font-body text-[11px] text-on-surface-variant">
                            {entry.reviewer} · {formatDate(entry.timestamp)}
                          </span>
                        </div>
                        <span
                          className={`px-gutter-sm py-0.5 rounded-full font-label text-label-sm shrink-0 ${
                            entry.decision === 'APPROVED'
                              ? 'bg-success-container text-on-success-container'
                              : entry.decision === 'NEEDS_REVISION'
                                ? 'bg-warning-container text-on-warning-container'
                                : 'bg-error-container text-on-error-container'
                          }`}
                        >
                          {entry.decision}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
