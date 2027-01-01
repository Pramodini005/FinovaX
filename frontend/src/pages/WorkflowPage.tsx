import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import DOMPurify from 'dompurify'
import { listDocuments } from '@/api/documents'
import { downloadReportHtmlBlob, downloadWorkflowPdf, getReportHtml } from '@/api/reports'
import {
  getWorkflow,
  listWorkflows,
  previewWorkflowData,
  resumeWorkflow,
  startWorkflow,
} from '@/api/workflows'
import { useWorkflowStore } from '@/store/workflowStore'
import type { WorkflowResponse } from '@/types/api'
import { FinovaXAudio } from '@/utils/audio'
import { extractApiError, formatDate } from '@/utils/format'

interface AgentStageDef {
  id: string
  stepKeys: string[]
  name: string
  shortLabel: string
  icon: string
  role: string
  posClass: string
  borderClass: string
}

const AGENT_RING_NODES: AgentStageDef[] = [
  {
    id: 'retrieval',
    stepKeys: ['routing', 'retrieval'],
    name: '1. Ingestion & Retrieval',
    shortLabel: 'Retrieval',
    icon: 'document_scanner',
    role: 'Plans specialist agent routing and retrieves owner-scoped chunks and structured records.',
    posClass: 'top-0 left-1/2 -translate-x-1/2',
    borderClass: 'border-primary',
  },
  {
    id: 'financial',
    stepKeys: ['financial_analysis'],
    name: '2. Deterministic Ratios',
    shortLabel: 'Ratios',
    icon: 'balance',
    role: 'Computes deterministic profitability, liquidity, and leverage ratios from ledger records.',
    posClass: 'top-1/4 right-1 sm:right-2 -translate-y-1/2',
    borderClass: 'border-secondary',
  },
  {
    id: 'risk',
    stepKeys: ['risk_assessment'],
    name: '3. Risk & Anomaly',
    shortLabel: 'Anomaly',
    icon: 'troubleshoot',
    role: 'Detects liquidity stress, solvency anomalies, and material variance indicators.',
    posClass: 'bottom-1/4 right-1 sm:right-2 translate-y-1/2',
    borderClass: 'border-accent',
  },
  {
    id: 'provenance',
    stepKeys: ['compliance_check', 'groundedness', 'confidence'],
    name: '4. Provenance & Compliance',
    shortLabel: 'Provenance',
    icon: 'fact_check',
    role: 'Evaluates compliance posture, cross-verifies claims, and assigns grounded confidence scores.',
    posClass: 'bottom-0 left-1/2 -translate-x-1/2',
    borderClass: 'border-primary',
  },
  {
    id: 'hitl',
    stepKeys: ['human_approval'],
    name: '5. HITL Approval Gate',
    shortLabel: 'HITL Gate',
    icon: 'verified_user',
    role: 'Pauses high-risk findings at LangGraph checkpoint for controller sign-off.',
    posClass: 'bottom-1/4 left-1 sm:left-2 translate-y-1/2',
    borderClass: 'border-accent',
  },
  {
    id: 'synthesis',
    stepKeys: ['report_generation'],
    name: '6. Dossier Synthesis',
    shortLabel: 'Synthesis',
    icon: 'summarize',
    role: 'Compiles HTML and Executive PDF audit dossiers backed by verified findings.',
    posClass: 'top-1/4 left-1 sm:left-2 -translate-y-1/2',
    borderClass: 'border-secondary',
  },
]

export function WorkflowPage() {
  const { id: routeWorkflowId } = useParams<{ id?: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { activeWorkflow, setActiveWorkflow } = useWorkflowStore()

  const [selectedNodeId, setSelectedNodeId] = useState<string>('retrieval')
  const [loopPaused, setLoopPaused] = useState(false)
  const [showLauncher, setShowLauncher] = useState(false)

  // Workflow launch form state
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([])
  const [entityName, setEntityName] = useState('')
  const [periodInput, setPeriodInput] = useState('')
  const [periodDirty, setPeriodDirty] = useState(false)
  const [queryText, setQueryText] = useState(
    'Perform a comprehensive financial health, risk, and compliance audit across the selected filings.'
  )

  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [reportPreviewHtml, setReportPreviewHtml] = useState<string | null>(null)

  const { data: workflows = [] } = useQuery({
    queryKey: ['workflows-list'],
    queryFn: listWorkflows,
  })

  const { data: docsData } = useQuery({
    queryKey: ['documents'],
    queryFn: listDocuments,
  })
  const completedDocs = useMemo(
    () => (docsData?.documents ?? []).filter((d) => d.status === 'completed'),
    [docsData]
  )

  const targetWfId = routeWorkflowId || activeWorkflow?.id || workflows[0]?.id || null

  const { data: detailData } = useQuery({
    queryKey: ['workflow-detail', targetWfId],
    queryFn: () => getWorkflow(targetWfId!),
    enabled: Boolean(targetWfId),
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 2500 : false),
  })

  const currentWf: WorkflowResponse | null = detailData || activeWorkflow || null

  useEffect(() => {
    if (detailData) setActiveWorkflow(detailData)
  }, [detailData, setActiveWorkflow])

  // Auto-select indexed filings in launcher (preferring financial statements if available)
  useEffect(() => {
    if (showLauncher && selectedDocIds.length === 0 && completedDocs.length > 0) {
      const statementDocs = completedDocs.filter(
        (d) =>
          d.document_type === 'xlsx' ||
          d.document_type === 'csv' ||
          !d.original_filename.toLowerCase().includes('policy')
      )
      const initial = (statementDocs.length > 0 ? statementDocs : completedDocs).slice(0, 3).map((d) => d.id)
      setSelectedDocIds(initial)
    }
  }, [showLauncher, completedDocs, selectedDocIds.length])

  const periodLabels = useMemo(
    () =>
      periodInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [periodInput]
  )

  const { data: previewData, isFetching: previewLoading } = useQuery({
    queryKey: ['workflow-preview', selectedDocIds, periodLabels],
    queryFn: () => previewWorkflowData(selectedDocIds, periodLabels),
    enabled: showLauncher && selectedDocIds.length > 0,
  })

  useEffect(() => {
    if (previewData) {
      if (previewData.entity_name && previewData.entity_name !== 'Unknown Entity' && previewData.entity_name !== 'Unknown') {
        setEntityName(previewData.entity_name)
      }
      const keys = Object.keys(previewData.periods || {})
      if (!periodDirty && keys.length > 0) {
        setPeriodInput(keys.join(', '))
      }
    }
  }, [previewData, periodDirty])

  const startMutation = useMutation({
    mutationFn: startWorkflow,
    onSuccess: (wf) => {
      FinovaXAudio.playAiDone()
      setActiveWorkflow(wf)
      setShowLauncher(false)
      setErrorMsg(null)
      setToastMsg(`Workflow ${wf.id.slice(0, 8).toUpperCase()} completed stage (${wf.status.replace('_', ' ')}).`)
      queryClient.invalidateQueries({ queryKey: ['workflows-list'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-summary'] })
      queryClient.invalidateQueries({ queryKey: ['pending-approvals'] })
      queryClient.invalidateQueries({ queryKey: ['reports'] })
      navigate(`/workflows/${wf.id}`)
    },
    onError: (err) => {
      FinovaXAudio.playError()
      setErrorMsg(extractApiError(err))
    },
  })

  const resumeMutation = useMutation({
    mutationFn: resumeWorkflow,
    onSuccess: (wf) => {
      FinovaXAudio.playSuccess()
      setActiveWorkflow(wf)
      setToastMsg(`Checkpoint resumed — workflow status is now ${wf.status}.`)
      queryClient.invalidateQueries({ queryKey: ['workflow-detail', wf.id] })
      queryClient.invalidateQueries({ queryKey: ['workflows-list'] })
      queryClient.invalidateQueries({ queryKey: ['pending-approvals'] })
      queryClient.invalidateQueries({ queryKey: ['reports'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-summary'] })
    },
    onError: (err) => {
      FinovaXAudio.playError()
      setErrorMsg(extractApiError(err))
    },
  })

  function handleStartSubmit(e: FormEvent) {
    e.preventDefault()
    if (selectedDocIds.length === 0) {
      setErrorMsg('Select at least one indexed document from Document Vault.')
      FinovaXAudio.playError()
      return
    }
    if (!entityName.trim() || periodLabels.length === 0 || !queryText.trim()) {
      setErrorMsg('Provide entity name, at least one period label (e.g. FY2024), and an audit query.')
      FinovaXAudio.playError()
      return
    }
    FinovaXAudio.playClick()
    setErrorMsg(null)
    startMutation.mutate({
      query: queryText.trim(),
      entity_name: entityName.trim(),
      period_labels: periodLabels,
      document_ids: selectedDocIds,
    })
  }

  function toggleDoc(id: string) {
    FinovaXAudio.playClick()
    setPeriodDirty(false)
    setSelectedDocIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function handlePreviewReport(wfId: string) {
    FinovaXAudio.playClick()
    try {
      const html = await getReportHtml(wfId)
      setReportPreviewHtml(DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true, ADD_TAGS: ['style'] }))
    } catch (err) {
      setErrorMsg(extractApiError(err))
    }
  }

  const activeStage = AGENT_RING_NODES.find((n) => n.id === selectedNodeId) ?? AGENT_RING_NODES[0]
  const activeStageCompleted = currentWf
    ? activeStage.stepKeys.some((k) => currentWf.steps_completed.includes(k))
    : false

  const activeStageLogs = useMemo(() => {
    if (!currentWf) return []
    return currentWf.execution_log
  }, [currentWf])

  const shouldSpin = !loopPaused && (startMutation.isPending || currentWf?.status === 'running')

  return (
    <div className="flex flex-col min-h-screen relative overflow-hidden">
      {/* Subtle institutional ambient backdrop */}
      <div
        className="absolute inset-0 pointer-events-none z-0 opacity-40"
        style={{
          background:
            'radial-gradient(circle at 25% 30%, rgba(196, 231, 255, 0.5) 0%, transparent 50%), radial-gradient(circle at 80% 70%, rgba(0, 83, 114, 0.08) 0%, transparent 55%)',
        }}
        aria-hidden="true"
      />

      {/* Sticky Header */}
      <header className="sticky top-0 z-20 bg-surface-container-lowest/95 backdrop-blur-sm border-b border-outline-variant/50 px-gutter-lg py-gutter-md">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg text-on-surface">Agent Workflows</h1>
            <p className="font-body text-body-sm text-on-surface-variant">
              6-stage closed-loop LangGraph orchestration, telemetry, and deterministic synthesis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <button
              type="button"
              onClick={() => {
                FinovaXAudio.playClick()
                setLoopPaused((p) => !p)
              }}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-surface-container text-on-surface font-label text-label-lg hover:bg-surface-container-high cursor-pointer transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {loopPaused ? 'play_circle' : 'pause_circle'}
              </span>
              <span>{loopPaused ? 'Resume Animation' : 'Pause Animation'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                FinovaXAudio.playClick()
                setShowLauncher((s) => !s)
              }}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-full font-label text-label-lg shadow-sm hover:bg-secondary cursor-pointer transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {showLauncher ? 'close' : 'autorenew'}
              </span>
              <span>{showLauncher ? 'Close Launcher' : 'Launch New Workflow'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 px-gutter-lg py-gutter-lg">
        <div className="max-w-7xl mx-auto flex flex-col gap-gutter-lg">
          {toastMsg && (
            <div
              role="status"
              className="rounded-full bg-success-container text-on-success-container border border-success/30 px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md"
            >
              <div className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  autorenew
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

          {errorMsg && (
            <div role="alert" className="rounded-md bg-error-container text-on-error-container border border-error/30 px-gutter-md py-gutter-sm font-body text-body-sm">
              {errorMsg}
            </div>
          )}

          {currentWf?.status === 'awaiting_approval' && (
            <div
              role="status"
              className="rounded-lg bg-warning-container text-on-warning-container border border-accent/40 px-gutter-lg py-gutter-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-sm"
            >
              <div className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                  verified_user
                </span>
                <div>
                  <p className="font-label text-label-lg">HITL Controller Sign-Off Required</p>
                  <p className="font-body text-body-sm">
                    This workflow paused at the human approval gate. Review and approve/reject the flagged findings to release the final report.
                  </p>
                </div>
              </div>
              <Link
                to="/approvals"
                className="btn-shimmer inline-flex items-center justify-center gap-1.5 px-gutter-md py-gutter-sm rounded-full bg-primary text-on-primary font-label text-label-sm shrink-0"
              >
                <span>Open HITL Approvals</span>
                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                  arrow_forward
                </span>
              </Link>
            </div>
          )}

          {/* Launch New Workflow Panel */}
          {showLauncher && (
            <section
              aria-label="Configure and launch multi-agent workflow"
              className="rounded-lg bg-surface-container-lowest border border-primary/40 p-gutter-lg shadow-md flex flex-col gap-gutter-md"
            >
              <div className="flex items-center justify-between gap-gutter-md border-b border-outline-variant/40 pb-gutter-sm">
                <div>
                  <h2 className="font-headline text-headline-md text-on-surface">Configure Multi-Agent Audit Cycle</h2>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    Select indexed filings from Document Vault; data readiness is verified before execution.
                  </p>
                </div>
                {previewLoading && (
                  <span className="font-mono text-mono-sm text-primary">Checking extracted records…</span>
                )}
              </div>

              {completedDocs.length === 0 ? (
                <div className="p-gutter-md rounded bg-surface-container-low text-on-surface-variant font-body text-body-md flex items-center justify-between gap-4">
                  <span>No indexed documents available yet. Upload a financial filing first.</span>
                  <Link to="/documents" className="px-gutter-md py-1.5 rounded bg-primary text-on-primary font-label text-label-sm">
                    Open Document Vault
                  </Link>
                </div>
              ) : (
                <form onSubmit={handleStartSubmit} className="flex flex-col gap-gutter-md">
                  <div>
                    <span className="block font-label text-label-sm text-on-surface-variant mb-gutter-xs">
                      Select Source Documents ({selectedDocIds.length} selected)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-xs max-h-40 overflow-y-auto p-1">
                      {completedDocs.map((doc) => {
                        const checked = selectedDocIds.includes(doc.id)
                        return (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => toggleDoc(doc.id)}
                            className={`text-left px-gutter-md py-2 rounded border font-body text-body-sm transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                              checked
                                ? 'bg-primary-container/60 border-primary text-on-primary-container font-medium'
                                : 'bg-surface-container-low border-outline-variant/50 text-on-surface hover:bg-surface-container'
                            }`}
                          >
                            <span className="truncate">{doc.original_filename}</span>
                            <span className="font-mono text-[11px] shrink-0">{doc.reporting_period || doc.document_type}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {previewData && (
                    <div
                      className={`p-gutter-sm rounded border text-body-sm ${
                        previewData.ready
                          ? 'bg-success-container/60 border-success/40 text-on-success-container'
                          : 'bg-warning-container/60 border-warning/40 text-on-warning-container'
                      }`}
                    >
                      <strong>{previewData.ready ? 'Financial Data Ready' : 'Preview Status'}:</strong> Entity{' '}
                      <code>{previewData.entity_name}</code> · Periods found:{' '}
                      <code>{Object.keys(previewData.periods || {}).join(', ') || 'None'}</code>
                      {!previewData.ready && previewData.hint_financial_docs && previewData.hint_financial_docs.length > 0 && (
                        <span> · Structured filings available: {previewData.hint_financial_docs.join(', ')}</span>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                    <div>
                      <label htmlFor="wf-entity" className="block font-label text-label-sm text-on-surface-variant mb-1">
                        Entity Name
                      </label>
                      <input
                        id="wf-entity"
                        type="text"
                        required
                        value={entityName}
                        onChange={(e) => setEntityName(e.target.value)}
                        placeholder="e.g. Meridian Technologies"
                        className="w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-md py-2 font-body text-body-md text-on-surface focus:border-primary focus:ring-primary"
                      />
                    </div>
                    <div>
                      <label htmlFor="wf-periods" className="block font-label text-label-sm text-on-surface-variant mb-1">
                        Reporting Periods (comma-separated)
                      </label>
                      <input
                        id="wf-periods"
                        type="text"
                        required
                        value={periodInput}
                        onChange={(e) => {
                          setPeriodDirty(true)
                          setPeriodInput(e.target.value)
                        }}
                        placeholder="e.g. FY2024, FY2025"
                        className="w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-md py-2 font-mono text-mono-md text-on-surface focus:border-primary focus:ring-primary"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="wf-query" className="block font-label text-label-sm text-on-surface-variant mb-1">
                      Audit Objective / Query
                    </label>
                    <input
                      id="wf-query"
                      type="text"
                      required
                      value={queryText}
                      onChange={(e) => setQueryText(e.target.value)}
                      className="w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-md py-2 font-body text-body-md text-on-surface focus:border-primary focus:ring-primary"
                    />
                  </div>

                  <div className="flex justify-end gap-gutter-sm">
                    <button
                      type="button"
                      onClick={() => setShowLauncher(false)}
                      className="px-gutter-md py-2 rounded-full border border-outline-variant text-on-surface font-label text-label-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={startMutation.isPending}
                      className="btn-shimmer inline-flex items-center gap-gutter-xs px-gutter-lg py-2 rounded-full bg-primary text-on-primary font-label text-label-lg hover:bg-secondary disabled:opacity-50 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                        {startMutation.isPending ? 'progress_activity' : 'play_arrow'}
                      </span>
                      <span>{startMutation.isPending ? 'Running 6-Agent Workflow…' : 'Execute Audit Workflow'}</span>
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          {/* Ring + Right Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
            {/* Left 7 Cols: Circular Closed-Loop Agent Ring */}
            <section
              aria-label="Circular multi-agent audit loop"
              className={`lg:col-span-7 rounded-lg bg-surface-container-lowest/95 border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col items-center gap-gutter-md ${
                !shouldSpin ? 'loop-paused' : ''
              }`}
            >
              <div className="w-full flex flex-wrap items-center justify-between gap-gutter-sm">
                <div>
                  <h2 className="font-headline text-headline-md text-on-surface">Closed-Loop Agent Ring</h2>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    Click any circular agent node to inspect stage status and findings
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded-full font-label text-label-sm shrink-0 whitespace-nowrap ${
                    currentWf?.status === 'completed'
                      ? 'bg-success-container text-on-success-container'
                      : currentWf?.status === 'awaiting_approval'
                        ? 'bg-warning-container text-on-warning-container'
                        : 'bg-primary-container text-on-primary-container'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-current" aria-hidden="true" />
                  <span>{currentWf ? currentWf.status.replace('_', ' ').toUpperCase() : 'IDLE READY'}</span>
                </span>
              </div>

              <div className="relative w-full max-w-[440px] aspect-square flex items-center justify-center my-2">
                <svg viewBox="0 0 480 480" className="w-full h-full" aria-hidden="true">
                  <circle cx="240" cy="240" r="176" fill="none" stroke="#C4E7FF" strokeWidth="2" />
                  <circle
                    cx="240"
                    cy="240"
                    r="160"
                    fill="none"
                    stroke="#005372"
                    strokeWidth="4"
                    strokeDasharray="18 12"
                    className="loop-ring-flow"
                  />
                  <circle
                    cx="240"
                    cy="240"
                    r="92"
                    fill="none"
                    stroke="#026E27"
                    strokeWidth="2"
                    strokeDasharray="8 10"
                    className="loop-orbit-spin-reverse"
                  />
                  <g className="loop-orbit-spin">
                    <circle cx="240" cy="80" r="7" fill="#9D4300" />
                    <circle cx="240" cy="400" r="6" fill="#026E27" />
                  </g>
                </svg>

                {/* Center Core */}
                <div className="absolute w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-primary text-on-primary shadow-lg flex flex-col items-center justify-center text-center p-2 border-4 border-primary-container z-10">
                  <span className="material-symbols-outlined text-headline-lg" aria-hidden="true">
                    hub
                  </span>
                  <span className="font-headline text-label-lg sm:text-title-md leading-tight mt-0.5">FinovaX Core</span>
                  <span className="font-mono text-[11px] sm:text-mono-sm text-primary-container tabular-nums">
                    {currentWf ? currentWf.id.slice(0, 6).toUpperCase() : `${workflows.length} runs`}
                  </span>
                </div>

                {/* 6 Circular Nodes */}
                {AGENT_RING_NODES.map((node) => {
                  const isSelected = selectedNodeId === node.id
                  const isDone = currentWf
                    ? node.stepKeys.some((k) => currentWf.steps_completed.includes(k))
                    : false
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => {
                        FinovaXAudio.playClick()
                        setSelectedNodeId(node.id)
                      }}
                      className={`loop-node-btn absolute ${node.posClass} w-20 h-20 sm:w-24 sm:h-24 rounded-full shadow-md flex flex-col items-center justify-center text-center p-1.5 hover:scale-105 transition-transform duration-state-change cursor-pointer z-20 ${
                        isSelected
                          ? 'bg-primary text-on-primary border-4 border-surface-container-lowest'
                          : isDone
                            ? 'bg-secondary-container text-on-secondary-container border-2 border-secondary'
                            : `bg-surface-container-lowest text-on-surface border-2 ${node.borderClass}`
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-title-md ${
                          isSelected ? 'text-on-primary' : isDone ? 'text-secondary' : 'text-primary'
                        }`}
                        aria-hidden="true"
                      >
                        {isDone && !isSelected ? 'check_circle' : node.icon}
                      </span>
                      <span className="font-label text-[11px] sm:text-label-sm leading-tight mt-0.5 max-w-full truncate">
                        {node.shortLabel}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Right 5 Cols: Inspector & Recent Cycles */}
            <div className="lg:col-span-5 flex flex-col gap-gutter-lg">
              <section
                aria-label="Selected agent node inspector"
                className="rounded-lg bg-surface-container-lowest/95 border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
              >
                <div className="flex items-center justify-between gap-gutter-sm border-b border-outline-variant/30 pb-gutter-sm">
                  <div className="min-w-0">
                    <h2 className="font-headline text-headline-md text-on-surface truncate">{activeStage.name}</h2>
                    <p className="font-label text-label-sm text-secondary">
                      {currentWf
                        ? activeStageCompleted
                          ? 'Completed in active workflow'
                          : 'Pending / Skipped in active workflow'
                        : 'Ready in 6-agent graph'}
                    </p>
                  </div>
                  <span className="w-10 h-10 rounded-full bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      {activeStage.icon}
                    </span>
                  </span>
                </div>

                <p className="font-body text-body-md text-on-surface-variant">{activeStage.role}</p>

                <div className="grid grid-cols-2 gap-gutter-md">
                  <div className="p-gutter-md rounded-lg bg-surface-container-low border border-outline-variant/40 min-w-0">
                    <span className="font-label text-label-sm text-on-surface-variant block">Steps Completed</span>
                    <span className="font-mono text-mono-lg text-primary tabular-nums block truncate">
                      {currentWf ? currentWf.steps_completed.length : '—'}
                    </span>
                  </div>
                  <div className="p-gutter-md rounded-lg bg-surface-container-low border border-outline-variant/40 min-w-0">
                    <span className="font-label text-label-sm text-on-surface-variant block">Findings Logged</span>
                    <span className="font-mono text-mono-lg text-secondary tabular-nums block truncate">
                      {currentWf ? currentWf.findings.length : '—'}
                    </span>
                  </div>
                </div>
              </section>

              <section
                aria-label="Loop cycle history"
                className="rounded-lg bg-surface-container-lowest/95 border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col gap-gutter-sm"
              >
                <h2 className="font-headline text-headline-md text-on-surface">Recent Workflow Cycles</h2>
                {workflows.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-variant py-2">
                    No workflows executed yet. Click &ldquo;Launch New Workflow&rdquo; to start your first audit cycle.
                  </p>
                ) : (
                  <ul className="divide-y divide-outline-variant/30 max-h-64 overflow-y-auto">
                    {workflows.slice(0, 8).map((w) => {
                      const isCurr = currentWf?.id === w.id
                      return (
                        <li key={w.id}>
                          <button
                            type="button"
                            onClick={() => {
                              FinovaXAudio.playClick()
                              navigate(`/workflows/${w.id}`)
                            }}
                            className={`w-full text-left py-gutter-sm px-2 -mx-2 rounded flex items-center justify-between gap-gutter-sm cursor-pointer transition-colors ${
                              isCurr ? 'bg-primary-container/40' : 'hover:bg-surface-container-low'
                            }`}
                          >
                            <div className="flex items-center gap-gutter-sm min-w-0">
                              <span
                                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                                  w.status === 'completed'
                                    ? 'bg-success-container text-on-success-container'
                                    : w.status === 'awaiting_approval'
                                      ? 'bg-warning-container text-on-warning-container'
                                      : 'bg-primary-container text-on-primary-container'
                                }`}
                              >
                                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                                  {w.status === 'completed' ? 'check' : w.status === 'awaiting_approval' ? 'flag' : 'sync'}
                                </span>
                              </span>
                              <div className="min-w-0">
                                <p className="font-mono text-mono-sm text-on-surface truncate">
                                  {w.id.slice(0, 8).toUpperCase()} · {w.entity_name || 'Entity'}
                                </p>
                                <p className="font-body text-body-sm text-on-surface-variant truncate">
                                  {w.steps_completed.length} stages · {w.findings_count} findings
                                </p>
                              </div>
                            </div>
                            <span className="font-mono text-[11px] text-secondary shrink-0">
                              {w.status.replace('_', ' ')}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            </div>
          </div>

          {/* Active Workflow Detail Inspector */}
          {currentWf && (
            <section
              aria-label="Active workflow execution details"
              className="rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
            >
              <div className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-outline-variant/30 pb-gutter-md">
                <div className="min-w-0">
                  <span className="font-mono text-mono-sm text-primary">
                    WORKFLOW {currentWf.id.slice(0, 8).toUpperCase()} · {currentWf.entity_name || 'Entity'} · {formatDate(currentWf.created_at)}
                  </span>
                  <h2 className="font-headline text-headline-md text-on-surface mt-0.5">{currentWf.query}</h2>
                </div>

                <div className="flex flex-wrap items-center gap-gutter-sm">
                  {currentWf.status === 'awaiting_approval' && (
                    <>
                      <Link
                        to="/approvals"
                        className="px-gutter-md py-1.5 rounded-full bg-accent text-on-accent font-label text-label-sm hover:bg-primary transition-colors"
                      >
                        Review HITL Approvals
                      </Link>
                      <button
                        type="button"
                        disabled={resumeMutation.isPending}
                        onClick={() => resumeMutation.mutate(currentWf.id)}
                        className="px-gutter-md py-1.5 rounded-full border border-primary text-primary font-label text-label-sm hover:bg-primary-container cursor-pointer disabled:opacity-50"
                      >
                        {resumeMutation.isPending ? 'Resuming…' : 'Resume Checkpoint'}
                      </button>
                    </>
                  )}
                  {currentWf.report_html && (
                    <>
                      <button
                        type="button"
                        onClick={() => handlePreviewReport(currentWf.id)}
                        className="px-gutter-md py-1.5 rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-secondary cursor-pointer"
                      >
                        Preview Report
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadWorkflowPdf(currentWf.id, currentWf.entity_name)}
                        className="px-gutter-md py-1.5 rounded-full border border-outline-variant text-on-surface font-label text-label-sm hover:bg-surface-container-low cursor-pointer"
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadReportHtmlBlob(currentWf.id, currentWf.entity_name)}
                        className="px-gutter-md py-1.5 rounded-full border border-outline-variant text-on-surface font-label text-label-sm hover:bg-surface-container-low cursor-pointer"
                      >
                        HTML
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Findings & Execution Log Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg">
                <div className="lg:col-span-7 flex flex-col gap-gutter-sm">
                  <h3 className="font-title text-title-md text-on-surface">
                    Agent Findings ({currentWf.findings.length})
                  </h3>
                  {currentWf.findings.length === 0 ? (
                    <p className="font-body text-body-sm text-on-surface-variant">
                      No findings recorded for this workflow.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-gutter-sm">
                      {currentWf.findings.map((f) => {
                        const sevLower = (f.severity || 'low').toLowerCase()
                        const sevBadge =
                          sevLower === 'critical' || sevLower === 'high'
                            ? 'bg-error-container text-on-error-container'
                            : sevLower === 'medium'
                              ? 'bg-warning-container text-on-warning-container'
                              : 'bg-success-container text-on-success-container'
                        return (
                          <div
                            key={f.id}
                            className="p-gutter-md rounded border border-outline-variant/40 bg-surface-container-low/50 flex flex-col gap-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-label text-label-lg text-on-surface">{f.title}</span>
                              <span className={`px-2 py-0.5 rounded-full font-label text-[11px] uppercase shrink-0 ${sevBadge}`}>
                                {f.severity}
                              </span>
                            </div>
                            <p className="font-body text-body-sm text-on-surface-variant">{f.description}</p>
                            {f.citations && f.citations.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-1">
                                {f.citations.map((c, i) => (
                                  <span
                                    key={i}
                                    className="px-2 py-0.5 rounded bg-surface-container text-primary font-mono text-[11px]"
                                  >
                                    {c}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 flex flex-col gap-gutter-sm">
                  <h3 className="font-title text-title-md text-on-surface">
                    Execution Trail ({activeStageLogs.length})
                  </h3>
                  <div className="p-gutter-md rounded border border-outline-variant/40 bg-surface-container-low/40 flex flex-col gap-gutter-xs max-h-80 overflow-y-auto">
                    {activeStageLogs.length === 0 ? (
                      <span className="font-body text-body-sm text-on-surface-variant">No step trace recorded.</span>
                    ) : (
                      activeStageLogs.map((entry, idx) => (
                        <div key={idx} className="py-1 border-b border-outline-variant/30 last:border-b-0">
                          <span className="font-mono text-mono-sm text-primary font-medium">{entry.agent}</span>
                          <p className="font-body text-body-sm text-on-surface-variant">{entry.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Inline HTML Report Modal */}
      {reportPreviewHtml && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-gutter-md bg-primary/45 backdrop-blur-[1px]"
          onClick={() => setReportPreviewHtml(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fx-modal-in rounded-2xl border border-outline-variant bg-surface-container-lowest w-full max-w-4xl h-[85vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-gutter-lg py-gutter-md border-b border-outline-variant/60 flex items-center justify-between">
              <h3 className="font-headline text-headline-md text-on-surface">Generated Audit Report</h3>
              <button
                type="button"
                onClick={() => setReportPreviewHtml(null)}
                aria-label="Close report"
                className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container-low cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
            <iframe
              title="Workflow Report Preview"
              srcDoc={reportPreviewHtml}
              sandbox="allow-same-origin"
              className="flex-1 w-full bg-white border-0"
            />
          </div>
        </div>
      )}
    </div>
  )
}
