import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getAnalytics } from '@/api/analytics'
import { listDocuments } from '@/api/documents'
import { listWorkflows } from '@/api/workflows'
import { FinovaXAudio } from '@/utils/audio'
import { formatDate, truncate } from '@/utils/format'

type RunFilter = 'all' | 'completed' | 'flagged'
type WindowFilter = 'all' | '24h' | '7d'

export function DashboardPage() {
  const [windowFilter, setWindowFilter] = useState<WindowFilter>('all')
  const [runFilter, setRunFilter] = useState<RunFilter>('all')

  const { data: analytics, isLoading: analyticsLoading } = useQuery({
    queryKey: ['analytics-summary'],
    queryFn: getAnalytics,
  })

  const { data: workflows = [], isLoading: wfLoading } = useQuery({
    queryKey: ['workflows-list'],
    queryFn: listWorkflows,
  })

  const { data: docsData } = useQuery({
    queryKey: ['documents'],
    queryFn: listDocuments,
  })
  const documents = docsData?.documents ?? []

  const windowedWorkflows = useMemo(() => {
    if (windowFilter === 'all') return workflows
    const cutoffHours = windowFilter === '24h' ? 24 : 24 * 7
    const cutoff = Date.now() - cutoffHours * 3600 * 1000
    return workflows.filter((w) => {
      if (!w.created_at) return false
      return new Date(w.created_at).getTime() >= cutoff
    })
  }, [workflows, windowFilter])

  const filteredRuns = useMemo(() => {
    return windowedWorkflows.filter((w) => {
      if (runFilter === 'completed') return w.status === 'completed'
      if (runFilter === 'flagged') {
        return w.status === 'awaiting_approval' || w.status === 'failed' || w.status === 'rejected' || w.status === 'needs_revision'
      }
      return true
    })
  }, [windowedWorkflows, runFilter])

  // Compute real pipeline stage coverage across user's workflows
  const stageMetrics = useMemo(() => {
    const totalWf = workflows.length
    const stages = [
      { key: 'retrieval', label: 'Document Retrieval & Indexing', icon: 'document_scanner', color: 'bg-primary', textColor: 'text-primary' },
      { key: 'financial_analysis', label: 'Deterministic Ratio Engine', icon: 'balance', color: 'bg-secondary', textColor: 'text-secondary' },
      { key: 'risk_assessment', label: 'Risk & Anomaly Assessment', icon: 'troubleshoot', color: 'bg-accent', textColor: 'text-accent' },
      { key: 'compliance_check', label: 'Compliance & Groundedness', icon: 'fact_check', color: 'bg-primary', textColor: 'text-primary' },
      { key: 'report_generation', label: 'Executive Dossier Synthesizer', icon: 'summarize', color: 'bg-secondary', textColor: 'text-secondary' },
    ]
    return stages.map((st) => {
      const count = workflows.filter((w) => w.steps_completed.includes(st.key)).length
      const pct = totalWf > 0 ? Math.round((count / totalWf) * 100) : 0
      return { ...st, count, pct }
    })
  }, [workflows])

  // Activity chart derived from real workflow & document timestamps
  const activityData = useMemo(() => {
    const byDay: Record<string, { day: string; workflows: number; findings: number }> = {}
    windowedWorkflows.forEach((w) => {
      const d = w.created_at ? new Date(w.created_at) : null
      const key = d && !Number.isNaN(d.getTime())
        ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        : 'Recent'
      if (!byDay[key]) byDay[key] = { day: key, workflows: 0, findings: 0 }
      byDay[key].workflows += 1
      byDay[key].findings += w.findings_count
    })
    return Object.values(byDay).slice(-7)
  }, [windowedWorkflows])

  const completedDocs = documents.filter((d) => d.status === 'completed').length

  return (
    <div className="flex flex-col min-h-screen">
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 bg-surface-container-lowest/95 backdrop-blur-sm border-b border-outline-variant/50 px-gutter-lg py-gutter-md">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg text-on-surface">Operations Dashboard</h1>
            <p className="font-body text-body-sm text-on-surface-variant">
              Real-time autonomous swarm telemetry, queue health, and audit runs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <div>
              <label htmlFor="window-select" className="sr-only">
                Select telemetry window
              </label>
              <select
                id="window-select"
                value={windowFilter}
                onChange={(e) => {
                  FinovaXAudio.playClick()
                  setWindowFilter(e.target.value as WindowFilter)
                }}
                className="rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-lg py-gutter-sm pl-gutter-md pr-8 focus:border-primary focus:ring-1 focus:ring-primary"
              >
                <option value="all">All History</option>
                <option value="24h">Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
              </select>
            </div>

            <Link
              to="/workflows"
              onClick={() => FinovaXAudio.playClick()}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm bg-primary text-on-primary rounded font-label text-label-lg shadow-sm hover:bg-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                play_arrow
              </span>
              <span>Launch Audit Workflow</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 px-gutter-lg py-gutter-lg">
        <div className="max-w-7xl mx-auto flex flex-col gap-gutter-lg">
          {/* Telemetry Banner */}
          <section
            aria-label="Autonomous engine telemetry"
            className="relative overflow-hidden rounded-md bg-surface-container-lowest border border-outline-variant/40 shadow-sm"
            style={{
              background:
                'linear-gradient(120deg, #FFFFFF 55%, #E8F6FF 100%)',
            }}
          >
            <div className="relative z-10 p-gutter-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-gutter-lg">
              <div className="max-w-2xl flex flex-col gap-gutter-sm">
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <span className="inline-flex items-center gap-1.5 px-gutter-sm py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                    <span className="w-2 h-2 rounded-full bg-success" aria-hidden="true" />
                    <span>{analytics?.status === 'active' ? 'Autonomous Engine Active' : 'Initializing'}</span>
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                    6-Stage LangGraph Pipeline
                  </span>
                </div>

                <h2 className="font-headline text-headline-lg text-on-surface">
                  Continuous Multi-Agent Audit Engine
                </h2>
                <p className="font-body text-body-md text-on-surface-variant">
                  Ingesting financial filings, computing deterministic ratios, verifying source groundedness, and routing high-risk findings for controller HITL sign-off.
                </p>

                <div className="flex flex-wrap items-center gap-gutter-md pt-gutter-xs">
                  <div className="px-gutter-md py-gutter-xs rounded bg-surface-container-low border border-outline-variant/40">
                    <span className="font-label text-label-sm text-on-surface-variant block">Indexed Filings</span>
                    <span className="font-mono text-mono-md text-primary tabular-nums">
                      {completedDocs} ready
                    </span>
                  </div>
                  <div className="px-gutter-md py-gutter-xs rounded bg-surface-container-low border border-outline-variant/40">
                    <span className="font-label text-label-sm text-on-surface-variant block">Awaiting Sign-Off</span>
                    <span className="font-mono text-mono-md text-on-surface tabular-nums">
                      {analytics?.pending_approvals ?? 0} pending
                    </span>
                  </div>
                  <div className="px-gutter-md py-gutter-xs rounded bg-surface-container-low border border-outline-variant/40">
                    <span className="font-label text-label-sm text-on-surface-variant block">Total Findings</span>
                    <span className="font-mono text-mono-md text-secondary tabular-nums">
                      {analytics?.total_findings ?? 0} logged
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4-Column Operations KPI Cards */}
          <section aria-label="Operations key performance indicators" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-lg">
            <article className="bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
              <div className="flex items-center justify-between gap-gutter-sm">
                <h3 className="font-label text-label-lg text-on-surface-variant">Documents Processed</h3>
                <span className="w-8 h-8 rounded bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">description</span>
                </span>
              </div>
              <div>
                <p className="font-mono text-mono-lg text-on-surface tabular-nums">
                  {analyticsLoading ? '…' : analytics?.total_documents ?? 0}
                </p>
                <p className="font-mono text-mono-sm text-success tabular-nums mt-1">
                  {completedDocs} indexed in vault
                </p>
              </div>
            </article>

            <article className="bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
              <div className="flex items-center justify-between gap-gutter-sm">
                <h3 className="font-label text-label-lg text-on-surface-variant">Audit Workflows</h3>
                <span className="w-8 h-8 rounded bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">sync</span>
                </span>
              </div>
              <div>
                <p className="font-mono text-mono-lg text-on-surface tabular-nums">
                  {analyticsLoading ? '…' : analytics?.total_workflows ?? 0}
                </p>
                <p className="font-mono text-mono-sm text-on-surface-variant tabular-nums mt-1">
                  {workflows.filter((w) => w.status === 'completed').length} completed
                </p>
              </div>
            </article>

            <article className="bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
              <div className="flex items-center justify-between gap-gutter-sm">
                <h3 className="font-label text-label-lg text-on-surface-variant truncate">Findings Flagged</h3>
                <span className="w-8 h-8 rounded bg-accent-container text-on-accent-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">warning</span>
                </span>
              </div>
              <div>
                <p className="font-mono text-mono-lg text-accent tabular-nums">
                  {analyticsLoading ? '…' : analytics?.total_findings ?? 0}
                </p>
                <p className="font-mono text-mono-sm text-accent tabular-nums mt-1">
                  {analytics?.pending_approvals ?? 0} awaiting HITL review
                </p>
              </div>
            </article>

            <article className="bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
              <div className="flex items-center justify-between gap-gutter-sm">
                <h3 className="font-label text-label-lg text-on-surface-variant truncate">Pending Approvals</h3>
                <span className="w-8 h-8 rounded bg-secondary-container text-on-secondary-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">verified_user</span>
                </span>
              </div>
              <div>
                <p className="font-mono text-mono-lg text-secondary tabular-nums">
                  {analyticsLoading ? '…' : analytics?.pending_approvals ?? 0}
                </p>
                <Link to="/approvals" className="font-mono text-mono-sm text-primary hover:underline mt-1 inline-block">
                  Open HITL queue →
                </Link>
              </div>
            </article>
          </section>

          {/* 2-Column Middle Section */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg">
            {/* Left: Multi-Agent Pipeline Stage Coverage */}
            <section
              aria-label="Multi-agent pipeline status"
              className="lg:col-span-7 bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <div>
                  <h2 className="font-headline text-headline-md text-on-surface">Multi-Agent Pipeline Coverage</h2>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    Stage completion breakdown across {workflows.length} recorded audit runs
                  </p>
                </div>
                <span className="px-gutter-sm py-0.5 rounded-full bg-primary-container text-on-primary-container font-mono text-mono-sm">
                  LangGraph
                </span>
              </div>

              <div className="flex flex-col divide-y divide-outline-variant/30">
                {stageMetrics.map((st) => (
                  <div key={st.key} className="py-gutter-sm flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <div className="flex items-center gap-gutter-sm min-w-0">
                        <span className={`material-symbols-outlined ${st.textColor} text-title-md`} aria-hidden="true">
                          {st.icon}
                        </span>
                        <span className="font-label text-label-lg text-on-surface truncate">{st.label}</span>
                      </div>
                      <div className="flex items-center gap-gutter-sm shrink-0">
                        <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                          {st.count} / {workflows.length} runs
                        </span>
                        <span className="px-gutter-sm py-0.5 rounded-full bg-surface-container text-on-surface font-mono text-mono-sm">
                          {st.pct}%
                        </span>
                      </div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                      <div className={`h-full rounded-full ${st.color} transition-all`} style={{ width: `${st.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Right: Runs & Findings Activity */}
            <section
              aria-label="Audit runs telemetry chart"
              className="lg:col-span-5 bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md"
            >
              <div>
                <h2 className="font-headline text-headline-md text-on-surface">Audit Run &amp; Findings Volume</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Workflows executed and findings generated over recent activity days
                </p>
              </div>

              <div className="w-full h-56 min-w-0">
                {activityData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-center text-on-surface-variant font-body text-body-sm">
                    No audit workflows recorded yet. Launch a workflow to track execution activity.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={activityData}>
                      <CartesianGrid stroke="#D3E5F1" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="day" tick={{ fill: '#3F484E', fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fill: '#3F484E', fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="workflows" name="Workflows" fill="#005372" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="findings" name="Findings" fill="#9D4300" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="flex items-center justify-between border-t border-outline-variant/30 pt-gutter-sm">
                <div className="flex items-center gap-gutter-md">
                  <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface-variant">
                    <span className="w-3 h-3 rounded-sm bg-primary" aria-hidden="true" />
                    <span>Workflows</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface-variant">
                    <span className="w-3 h-3 rounded-sm bg-accent" aria-hidden="true" />
                    <span>Findings</span>
                  </span>
                </div>
                <span className="font-mono text-mono-sm text-secondary tabular-nums">
                  {windowedWorkflows.length} in window
                </span>
              </div>
            </section>
          </div>

          {/* Recent Audit Runs Table */}
          <section aria-label="Recent audit runs" className="bg-surface-container-lowest rounded-md border border-outline-variant/40 shadow-sm overflow-hidden">
            <div className="p-gutter-lg border-b border-outline-variant/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md">
              <div>
                <h2 className="font-headline text-headline-md text-on-surface">Recent Audit Runs</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Persisted workflow executions and HITL checkpoints
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-gutter-xs" role="group" aria-label="Filter audit runs">
                {(
                  [
                    { id: 'all', label: 'All Runs' },
                    { id: 'completed', label: 'Completed' },
                    { id: 'flagged', label: 'Awaiting HITL / Flagged' },
                  ] as Array<{ id: RunFilter; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      FinovaXAudio.playClick()
                      setRunFilter(f.id)
                    }}
                    className={`px-gutter-md py-gutter-xs rounded font-label text-label-sm cursor-pointer transition-colors duration-state-change ${
                      runFilter === f.id
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {wfLoading ? (
              <div className="p-gutter-xl text-center text-on-surface-variant font-body text-body-sm">
                Loading recent workflows…
              </div>
            ) : filteredRuns.length === 0 ? (
              <div className="p-gutter-xl text-center text-on-surface-variant font-body text-body-md">
                No workflows match the selected filter.{' '}
                <Link to="/workflows" className="text-primary font-label hover:underline">
                  Start an audit workflow →
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-surface-container-low border-b border-outline-variant/40">
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant">Run ID</th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant">Entity</th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant">Query</th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant text-right">Steps</th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant text-right">Findings</th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant">Status</th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/30">
                    {filteredRuns.map((wf) => {
                      const statusStyle =
                        wf.status === 'completed'
                          ? 'bg-success-container text-on-success-container'
                          : wf.status === 'awaiting_approval' || wf.status === 'needs_revision'
                            ? 'bg-warning-container text-on-warning-container'
                            : wf.status === 'failed' || wf.status === 'rejected'
                              ? 'bg-error-container text-on-error-container'
                              : 'bg-primary-container text-on-primary-container'
                      return (
                        <tr key={wf.id} className="hover:bg-surface-container-low/50 transition-colors duration-state-change">
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm text-primary tabular-nums">
                            {wf.id.slice(0, 8).toUpperCase()}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-body text-body-md text-on-surface">
                            {wf.entity_name || '—'}
                            <span className="block font-body text-[11px] text-on-surface-variant">
                              {formatDate(wf.created_at)}
                            </span>
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-body text-body-sm text-on-surface-variant max-w-xs truncate">
                            {truncate(wf.query, 60)}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm text-on-surface text-right tabular-nums">
                            {wf.steps_completed.length}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm text-secondary text-right tabular-nums">
                            {wf.findings_count}
                          </td>
                          <td className="px-gutter-lg py-gutter-md">
                            <span className={`px-gutter-sm py-0.5 rounded-full font-label text-label-sm whitespace-nowrap ${statusStyle}`}>
                              {wf.status.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="px-gutter-lg py-gutter-md text-right">
                            <Link
                              to={`/workflows/${wf.id}`}
                              onClick={() => FinovaXAudio.playClick()}
                              className="font-label text-label-sm text-primary hover:text-secondary underline"
                            >
                              Inspect
                            </Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  )
}
