import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams, Link } from 'react-router-dom'
import {
  ArrowLeft, GitBranch, Terminal, ShieldAlert, AlertTriangle, FileText, Activity,
  Layers, Cpu, Download, Eye, X, Loader2, Printer, CheckCircle, Maximize2,
  RefreshCw, FileBarChart2, Scale, Search, ShieldCheck, FileDown
} from 'lucide-react'
import { getWorkflow } from '@/api/workflows'
import { getReportHtml, downloadWorkflowPdf } from '@/api/reports'
import apiClient from '@/api/client'
import type { WorkflowFinding, WorkflowDocument, WorkflowExecutionLogEntry, WorkflowResponse } from '@/types/api'
import { formatDateTime } from '@/utils/format'
import { severityClass, severityLabel } from '@/utils/severity'
import { AuditEvidenceModal, type AuditTarget } from '@/components/analytics/AuditEvidenceModal'
import { cn } from '@/utils/cn'

const KNOWN_AGENTS = [
  { key: 'FinanceManager', name: 'Finance Manager', role: 'Directive Planning & Agent Routing', short: 'FM' },
  { key: 'DocumentRetriever', name: 'Document Retriever', role: 'Vector Search & Evidence Ingestion', short: 'DR' },
  { key: 'FinancialAnalyzer', name: 'Financial Analyzer', role: 'Deterministic Financial Ratios', short: 'FA' },
  { key: 'RiskAssessor', name: 'Risk Assessor', role: 'Liquidity, Leverage & Solvency Scan', short: 'RA' },
  { key: 'ComplianceAgent', name: 'Compliance Agent', role: 'Regulatory Limits & Debt Covenants', short: 'CA' },
  { key: 'GroundednessService', name: 'Groundedness Verifier', role: 'Evidence Validation & Fact-Check', short: 'GV' },
  { key: 'ConfidenceScorer', name: 'Confidence Scorer', role: 'Confidence Score Weighting', short: 'CS' },
  { key: 'ApprovalGate', name: 'Approval Gate', role: 'Human Review & Governance Check', short: 'AG' },
  { key: 'ReportAgent', name: 'Report Generator', role: 'Executive Intelligence Report & Charts', short: 'RG' },
]

export function WorkflowDetailPage() {
  const { id } = useParams()
  const [activeTab, setActiveTab] = useState<'pipeline' | 'report'>('pipeline')
  const [showModal, setShowModal] = useState(false)
  const [reportHtml, setReportHtml] = useState<string | null>(null)
  const [loadingReport, setLoadingReport] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloadingPdf, setDownloadingPdf] = useState(false)
  const [auditTarget, setAuditTarget] = useState<AuditTarget | null>(null)

  const openAudit = (entityName: string, period: string, metric: string, metricLabel: string, formattedValue: string) => {
    setAuditTarget({
      entityName,
      period,
      metric,
      metricLabel,
      formattedValue,
    })
  }

  const { data: wf, isLoading, error } = useQuery<WorkflowResponse>({
    queryKey: ['workflow', id],
    queryFn: () => getWorkflow(id!),
    enabled: !!id,
    refetchInterval: (q) => {
      const st = q.state.data?.status
      if ((st as string) === 'running' || (st as string) === 'pending') return 2000
      return false
    },
  })

  const isCompleted = wf?.status === 'completed'
  const isRunning = wf?.status === 'running'
  const hasReport = isCompleted || Boolean(wf?.report_html) || Boolean(wf?.steps_completed?.includes('report_generation'))

  // Auto-fetch report when workflow completes or when switching to report tab
  useEffect(() => {
    if ((isCompleted || activeTab === 'report') && !reportHtml && !loadingReport && wf?.id) {
      setLoadingReport(true)
      getReportHtml(wf.id)
        .then((html) => setReportHtml(html))
        .catch(() => setReportHtml('<p style="color:#ef4444;padding:24px;font-family:sans-serif;">Failed to load report content. Please check if the workflow generated the report.</p>'))
        .finally(() => setLoadingReport(false))
    }
  }, [isCompleted, activeTab, reportHtml, loadingReport, wf?.id])

  if (isLoading) {
    return (
      <div className="p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
        <div className="skeleton h-8 w-48 mb-6" />
        <div className="skeleton h-64 w-full" />
      </div>
    )
  }

  if (error || !wf) {
    return (
      <div className="p-6 lg:p-8 max-w-6xl mx-auto">
        <div className="flex items-center gap-2 p-4 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          Failed to load workflow state.
        </div>
      </div>
    )
  }

  const findings: WorkflowFinding[] = wf.findings ?? []
  const documents: WorkflowDocument[] = wf.documents ?? []
  const executionLog: WorkflowExecutionLogEntry[] = wf.execution_log ?? []

  // Derive operational agents dynamically from execution log and steps
  const executedAgentKeys = new Set(executionLog.map((l) => l.agent))
  const operationalAgents = KNOWN_AGENTS.map((agent) => {
    const executed = isCompleted || executedAgentKeys.has(agent.key)
    const running = isRunning && executionLog[executionLog.length - 1]?.agent === agent.key
    return {
      ...agent,
      executed,
      running,
    }
  })

  const handleDownloadReport = async () => {
    setDownloading(true)
    try {
      const res = await apiClient.get(`/api/reports/${wf.id}/download`, { responseType: 'blob' })
      const blob = new Blob([res.data], { type: 'text/html' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `FinovaX_Report_${(wf.entity_name || 'Report').replace(/\s+/g, '_')}.html`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      alert('Download failed. Please try again.')
    } finally {
      setDownloading(false)
    }
  }

  const handleDownloadPdf = async () => {
    if (!id || !wf) return
    try {
      setDownloadingPdf(true)
      await downloadWorkflowPdf(id, wf.entity_name || undefined)
    } catch {
      alert('PDF generation or download failed. Please try again.')
    } finally {
      setDownloadingPdf(false)
    }
  }

  const handlePrint = () => {
    if (!reportHtml) return
    const iframe = document.createElement('iframe')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'
    document.body.appendChild(iframe)
    const doc = iframe.contentWindow?.document
    if (doc) {
      doc.open()
      doc.write(reportHtml)
      doc.close()
      iframe.contentWindow?.focus()
      setTimeout(() => {
        try {
          iframe.contentWindow?.print()
        } finally {
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe)
            }
          }, 1000)
        }
      }, 400)
    }
  }

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      {/* Navigation & Header */}
      <div className="animate-fade-in">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2 text-[13px] font-medium text-fv-muted hover:text-fv-primary transition-colors mb-6 group"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" /> Back to Dashboard
        </Link>

        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-surface border border-white/[0.05] flex items-center justify-center shadow-sm">
                <GitBranch className="w-5 h-5 text-accent-cyan" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-fv-primary tracking-tight">Intelligence Pipeline</h2>
                {wf.entity_name && (
                  <span className="text-xs text-accent-cyan font-mono font-medium">
                    Target: {wf.entity_name}
                  </span>
                )}
              </div>
            </div>
            <p className="text-[13px] text-fv-muted max-w-2xl leading-relaxed mt-1">
              {wf.query}
            </p>
          </div>

          <div className="flex flex-col items-end gap-2 shrink-0">
            <span className={cn('badge uppercase px-3 py-1 text-xs tracking-wider', `badge-${wf.status}`)}>
              {isRunning && <span className="w-2 h-2 rounded-full bg-current animate-pulse mr-2" />}
              {wf.status}
            </span>
            <span className="text-[11px] text-fv-faint font-mono uppercase tracking-wider">
              {wf.created_at ? formatDateTime(wf.created_at) : ''}
            </span>

            {/* Quick Header Actions */}
            {hasReport && (
              <div className="flex items-center gap-2 mt-2">
                <button
                  onClick={() => setActiveTab('report')}
                  className={cn(
                    "flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1.5 rounded-lg border transition-all",
                    activeTab === 'report'
                      ? "bg-accent-cyan text-[#0A0F1C] border-accent-cyan shadow-[0_0_12px_rgba(76,201,240,0.3)]"
                      : "bg-accent-cyan/10 hover:bg-accent-cyan/20 border-accent-cyan/30 text-accent-cyan"
                  )}
                >
                  <Eye className="w-3.5 h-3.5" /> View Report
                </button>
                <button
                  onClick={handleDownloadReport}
                  disabled={downloading}
                  className="flex items-center gap-1.5 text-[12px] font-semibold bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-fv-secondary px-3 py-1.5 rounded-lg transition-colors"
                  title="Download standalone HTML report"
                >
                  {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} HTML
                </button>
                <button
                  onClick={handleDownloadPdf}
                  disabled={downloadingPdf}
                  className="flex items-center gap-1.5 text-[12px] font-semibold bg-accent-emerald/10 hover:bg-accent-emerald/20 border border-accent-emerald/30 text-accent-emerald px-3 py-1.5 rounded-lg transition-colors shadow-emerald"
                  title="Download Institutional Executive PDF Dossier"
                >
                  {downloadingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />} Executive PDF
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Completion Banner */}
      {isCompleted && (
        <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-cyan-500/10 to-transparent border border-emerald-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-fade-in shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Pipeline Execution Completed</p>
              <p className="text-xs text-fv-muted mt-0.5">
                Executive intelligence report generated with {findings.length} findings verified and synthesized across all active specialist agents.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            <button
              onClick={() => setActiveTab('report')}
              className="flex items-center gap-1.5 text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 text-[#04110D] px-3.5 py-2 rounded-lg transition-colors shadow-emerald"
            >
              <FileBarChart2 className="w-4 h-4" /> Open Report Tab
            </button>
            <button
              onClick={handleDownloadReport}
              disabled={downloading}
              className="flex items-center gap-1.5 text-xs font-medium bg-white/5 hover:bg-white/10 text-fv-primary border border-white/10 px-3 py-2 rounded-lg transition-colors"
            >
              {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} HTML
            </button>
          </div>
        </div>
      )}

      {/* Main Tab Navigation */}
      <div className="flex items-center gap-3 border-b border-white/[0.06] pb-1">
        <button
          onClick={() => setActiveTab('pipeline')}
          className={cn(
            "flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-all relative",
            activeTab === 'pipeline'
              ? "text-fv-primary bg-white/[0.05] border border-white/[0.08]"
              : "text-fv-muted hover:text-fv-primary hover:bg-white/[0.02]"
          )}
        >
          <GitBranch className="w-4 h-4 text-accent-cyan" />
          Pipeline Execution
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/5 text-fv-secondary">
            {executionLog.length} steps
          </span>
        </button>

        <button
          onClick={() => setActiveTab('report')}
          className={cn(
            "flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-all relative",
            activeTab === 'report'
              ? "text-fv-primary bg-white/[0.05] border border-white/[0.08]"
              : "text-fv-muted hover:text-fv-primary hover:bg-white/[0.02]"
          )}
        >
          <FileBarChart2 className="w-4 h-4 text-accent-emerald" />
          Executive Report
          {hasReport ? (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              Ready
            </span>
          ) : (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/5 text-fv-muted">
              Generating...
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: PIPELINE VIEW */}
      {activeTab === 'pipeline' && (
        <div className="space-y-6 animate-fade-in">
          {/* Animated Pipeline Graph with ALL pipeline agents */}
          <WorkflowGraph isRunning={isRunning} isCompleted={isCompleted} logs={executionLog} />

          <div className="grid lg:grid-cols-3 gap-6">
            {/* Left Column: Operational Agents & Docs */}
            <div className="space-y-6 animate-fade-up delay-100">
              <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-[11px] font-bold text-fv-primary uppercase tracking-widest flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-accent-emerald" /> Operational Agents ({operationalAgents.filter(a => a.executed).length})
                  </h3>
                  <span className="text-[10px] text-emerald-400 font-mono font-medium">All Active</span>
                </div>
                <div className="space-y-2.5">
                  {operationalAgents.map((agent) => (
                    <div
                      key={agent.key}
                      className={cn(
                        "flex items-center gap-3 p-2.5 rounded-lg border transition-all",
                        agent.executed ? "border-white/[0.05] bg-base/60" : "border-white/[0.02] bg-base/20 opacity-40"
                      )}
                    >
                      <div className={cn(
                        "w-6 h-6 rounded flex items-center justify-center text-[10px] font-bold shrink-0",
                        agent.executed ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
                        agent.running ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/30 border animate-pulse" :
                        "bg-white/5 text-fv-faint"
                      )}>
                        {agent.short}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-semibold text-fv-secondary truncate leading-tight">{agent.name}</p>
                        <p className="text-[10px] text-fv-muted truncate">{agent.role}</p>
                      </div>
                      {agent.executed && <CheckCircle className="w-3.5 h-3.5 text-emerald-400 ml-auto shrink-0" />}
                      {agent.running && <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping ml-auto shrink-0" />}
                    </div>
                  ))}
                </div>
              </div>

              <div className="card p-5">
                <h3 className="text-[11px] font-bold text-fv-primary uppercase tracking-widest mb-4 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-accent-cyan" /> Source Material ({documents.length})
                </h3>
                <div className="space-y-2">
                  {documents.length === 0 ? (
                    <p className="text-fv-muted text-xs italic">All available repository documents ingested.</p>
                  ) : documents.map((doc) => (
                    <div key={doc.id} className="flex items-center gap-2 text-xs text-fv-secondary p-2 rounded bg-base/30 border border-white/[0.02]">
                      <FileText className="w-3.5 h-3.5 text-fv-muted shrink-0" />
                      <span className="truncate">{doc.original_filename}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Column: Execution Log & Findings */}
            <div className="lg:col-span-2 space-y-6 animate-fade-up delay-200">
              <div className="card flex flex-col h-[340px] bg-[#0A0F1C] border-white/[0.05] relative overflow-hidden">
                <div className="absolute top-0 left-0 right-0 h-10 bg-gradient-to-b from-[#0A0F1C] to-transparent z-10 pointer-events-none" />
                <div className="px-5 py-3 border-b border-white/[0.05] flex items-center justify-between shrink-0 relative z-20 bg-[#0A0F1C]">
                  <h3 className="text-[11px] font-bold text-fv-primary uppercase tracking-widest flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-fv-muted" /> Agent Execution Log ({executionLog.length})
                  </h3>
                  {isRunning && (
                    <span className="text-[10px] font-mono text-accent-cyan animate-pulse">EXECUTING...</span>
                  )}
                  {isCompleted && (
                    <span className="text-[10px] font-mono text-emerald-400">PIPELINE FINISHED</span>
                  )}
                </div>
                <div className="flex-1 overflow-y-auto p-5 space-y-1.5 font-mono text-[12px]">
                  {executionLog.length === 0 ? (
                    <p className="text-fv-muted text-xs italic">No log entries yet.</p>
                  ) : executionLog.map((log, i) => (
                    <div key={i} className="flex items-start gap-3 py-1 group">
                      <span className="text-fv-faint shrink-0 w-20">[{new Date(log.timestamp).toISOString().substring(11, 19)}]</span>
                      <span className="text-accent-emerald font-semibold shrink-0">{log.agent}:</span>
                      <span className="text-fv-secondary group-hover:text-fv-primary transition-colors">{log.message}</span>
                    </div>
                  ))}
                  {isRunning && (
                    <div className="flex items-center gap-3 py-2">
                      <span className="w-1.5 h-4 bg-accent-cyan animate-pulse" />
                    </div>
                  )}
                </div>
              </div>

              {findings.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between pl-1">
                    <h3 className="text-[13px] font-bold text-fv-primary uppercase tracking-widest flex items-center gap-2">
                      <Activity className="w-4 h-4 text-accent-emerald" /> Synthesized Findings ({findings.length})
                    </h3>
                    {hasReport && (
                      <button
                        onClick={() => setActiveTab('report')}
                        className="text-xs text-accent-cyan hover:underline font-medium"
                      >
                        View in Full Report →
                      </button>
                    )}
                  </div>
                  <div className="grid gap-4">
                    {findings.map((finding) => (
                      <div key={finding.id} className={cn('card p-5 border-l-4 transition-all hover:translate-x-1', `border-l-${severityClass[finding.severity]?.split('text-')[1] ?? 'white/20'}`)}>
                        <div className="flex items-start justify-between gap-4 mb-3">
                          <h4 className="text-[15px] font-bold text-fv-primary leading-snug">{finding.title}</h4>
                          <span className={cn('badge uppercase px-2 py-0.5 text-[10px]', severityClass[finding.severity] ?? '')}>
                            {severityLabel[finding.severity] ?? finding.severity}
                          </span>
                        </div>
                        <p className="text-[13px] text-fv-secondary leading-relaxed whitespace-pre-wrap">{finding.description}</p>

                        {finding.citations && finding.citations.length > 0 && (
                          <div className="mt-4 pt-4 border-t border-white/[0.04] flex flex-wrap gap-2 items-center">
                            <span className="text-[10px] text-fv-muted font-mono uppercase tracking-wider">
                              Audited Sources:
                            </span>
                            {finding.citations.map((cite) => (
                              <button
                                key={cite}
                                onClick={() => openAudit(wf.entity_name || 'Meridian Technologies', 'FY2024', 'revenue', finding.title, `Source ${cite}`)}
                                className="inline-flex items-center gap-1.5 text-[10px] font-medium px-2.5 py-1 rounded bg-white/[0.03] hover:bg-accent-cyan/10 text-fv-muted hover:text-accent-cyan border border-white/[0.06] hover:border-accent-cyan/30 transition-all cursor-pointer group"
                                title="Click to inspect raw source snippet & confidence score"
                              >
                                <ShieldCheck className="w-3 h-3 text-accent-cyan group-hover:scale-110 transition-transform" />
                                <span>Source {cite}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INLINE EXECUTIVE REPORT VIEW */}
      {activeTab === 'report' && (
        <div className="space-y-4 animate-fade-in">
          {/* Action Toolbar */}
          <div className="card px-6 py-4 flex flex-wrap items-center justify-between gap-4 bg-surface/90 border border-white/[0.06]">
            <div>
              <div className="flex items-center gap-2">
                <FileBarChart2 className="w-5 h-5 text-accent-cyan" />
                <h3 className="text-base font-bold text-fv-primary">
                  Executive Intelligence Report
                </h3>
              </div>
              <p className="text-xs text-fv-muted mt-0.5">
                Entity: <span className="text-white font-medium">{wf.entity_name || 'Target Entity'}</span> • Verified multi-agent output
              </p>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                onClick={() => {
                  setReportHtml(null)
                  setLoadingReport(true)
                  getReportHtml(wf.id)
                    .then((html) => setReportHtml(html))
                    .finally(() => setLoadingReport(false))
                }}
                disabled={loadingReport}
                className="flex items-center gap-1.5 text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] text-fv-secondary hover:text-white px-3 py-2 rounded-lg border border-white/[0.06] transition-colors"
                title="Reload report"
              >
                <RefreshCw className={cn("w-3.5 h-3.5", loadingReport && "animate-spin")} /> Reload
              </button>

              <button
                onClick={handlePrint}
                disabled={!reportHtml || loadingReport}
                className="flex items-center gap-1.5 text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] text-fv-secondary hover:text-white px-3 py-2 rounded-lg border border-white/[0.06] transition-colors"
                title="Print or Save as PDF"
              >
                <Printer className="w-3.5 h-3.5 text-accent-cyan" /> Print / PDF
              </button>

              <button
                onClick={handleDownloadReport}
                disabled={downloading}
                className="flex items-center gap-1.5 text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] text-fv-secondary hover:text-white px-3.5 py-2 rounded-lg border border-white/[0.06] transition-colors"
                title="Download HTML file to your computer"
              >
                {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Download HTML
              </button>

              <button
                onClick={handleDownloadPdf}
                disabled={downloadingPdf}
                className="flex items-center gap-1.5 text-xs font-semibold bg-accent-emerald hover:bg-accent-emerald/90 text-[#04110D] px-3.5 py-2 rounded-lg transition-colors shadow-emerald"
                title="Download Institutional Executive PDF Dossier"
              >
                {downloadingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
                Download Executive PDF
              </button>

              <button
                onClick={() => setShowModal(true)}
                disabled={!reportHtml || loadingReport}
                className="flex items-center gap-1.5 text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] text-fv-secondary hover:text-white px-3 py-2 rounded-lg border border-white/[0.06] transition-colors"
                title="View in full-screen modal"
              >
                <Maximize2 className="w-3.5 h-3.5" /> Fullscreen
              </button>
            </div>
          </div>

          {/* Embedded Report Canvas */}
          <div className="card overflow-hidden bg-white rounded-xl shadow-2xl border border-white/10">
            {loadingReport ? (
              <div className="flex flex-col items-center justify-center py-28 text-slate-800">
                <Loader2 className="w-10 h-10 animate-spin text-blue-600 mb-3" />
                <p className="text-sm font-semibold text-slate-700">Loading intelligence report content…</p>
                <p className="text-xs text-slate-500 mt-1">Retrieving charts, ratios, risk analysis and verified evidence citations</p>
              </div>
            ) : reportHtml ? (
              <iframe
                srcDoc={reportHtml}
                className="w-full h-[850px] border-0 bg-white"
                title="FinovaX Intelligence Report"
                sandbox="allow-same-origin allow-scripts allow-popups"
              />
            ) : (
              <div className="p-12 text-center text-slate-700">
                <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
                <p className="text-sm font-medium">Report content is not available yet.</p>
                <p className="text-xs text-slate-500 mt-1">The workflow might still be generating the final report.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Fullscreen Report Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-stretch bg-black/80 backdrop-blur-sm p-4 sm:p-6"
          onClick={() => setShowModal(false)}
        >
          <div
            className="relative bg-white w-full max-w-6xl mx-auto rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 bg-[#0f172a] border-b border-white/10 shrink-0">
              <div>
                <p className="text-[14px] font-semibold text-white">
                  Intelligence Report — {wf.entity_name || 'Analysis'}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">FinovaX Autonomous Multi-Agent Output</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrint}
                  className="flex items-center gap-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-lg transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  onClick={handleDownloadReport}
                  disabled={downloading}
                  className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-[12px] font-semibold px-4 py-1.5 rounded-lg transition-colors"
                >
                  {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Download
                </button>
                <button
                  onClick={() => setShowModal(false)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-white">
              {reportHtml ? (
                <iframe
                  srcDoc={reportHtml}
                  className="w-full h-full min-h-[75vh]"
                  title="Fullscreen Report Preview"
                  sandbox="allow-same-origin allow-scripts allow-popups"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Slide-over Audit Evidence Inspector Modal */}
      <AuditEvidenceModal
        target={auditTarget}
        onClose={() => setAuditTarget(null)}
      />
    </div>
  )
}

function WorkflowGraph({ isRunning, isCompleted, logs }: { isRunning: boolean, isCompleted: boolean, logs: { agent: string }[] }) {
  const nodes = [
    { id: 'start', label: 'Trigger', icon: GitBranch, agentKey: '' },
    { id: 'FinanceManager', label: 'Finance Manager', icon: Cpu, agentKey: 'FinanceManager' },
    { id: 'DocumentRetriever', label: 'Doc Retriever', icon: Search, agentKey: 'DocumentRetriever' },
    { id: 'FinancialAnalyzer', label: 'Financial Analyzer', icon: Activity, agentKey: 'FinancialAnalyzer' },
    { id: 'RiskAssessor', label: 'Risk Assessor', icon: ShieldAlert, agentKey: 'RiskAssessor' },
    { id: 'ComplianceAgent', label: 'Compliance Agent', icon: Scale, agentKey: 'ComplianceAgent' },
    { id: 'Verification', label: 'Verification', icon: ShieldCheck, agentKey: 'GroundednessService' },
    { id: 'ReportAgent', label: 'Report Generator', icon: FileBarChart2, agentKey: 'ReportAgent' },
  ]

  const executedAgents = new Set(logs.map(l => l.agent))
  const lastExecutedAgent = logs.length > 0 ? logs[logs.length - 1].agent : ''
  const activeIndex = nodes.findIndex(n => n.agentKey === lastExecutedAgent)

  const getNodeStatus = (idx: number, node: typeof nodes[0]) => {
    if (isCompleted) return 'completed'
    if (idx === 0) return 'completed'
    if (node.agentKey && executedAgents.has(node.agentKey)) {
      if (isRunning && node.agentKey === lastExecutedAgent) return 'running'
      return 'completed'
    }
    if (isRunning && idx === Math.max(1, activeIndex)) return 'running'
    return 'pending'
  }

  return (
    <div className="card p-6 overflow-x-auto animate-fade-in delay-50">
      <div className="flex items-center justify-between mb-8">
        <h3 className="text-[11px] font-bold text-fv-primary uppercase tracking-widest flex items-center gap-2">
          <GitBranch className="w-4 h-4 text-accent-cyan" /> End-to-End Multi-Agent Pipeline Graph
        </h3>
        <span className="text-[11px] font-mono text-fv-muted">{nodes.length} Stages</span>
      </div>

      <div className="min-w-[850px] flex items-center justify-between relative px-6 pb-4">
        {/* Connection Background Line */}
        <div className="absolute top-7 left-12 right-12 h-1 bg-white/[0.05] rounded-full z-0 overflow-hidden" />
        
        {/* Animated Active Line */}
        <div className="absolute top-7 left-12 right-12 h-1 z-0 overflow-hidden">
           <div className={cn(
             "h-full bg-gradient-to-r from-accent-emerald to-accent-cyan transition-all duration-1000 ease-in-out shadow-[0_0_10px_rgba(76,201,240,0.5)]", 
             isCompleted ? "w-full" : isRunning ? `w-[${Math.max(12, ((Math.max(0, activeIndex) + 1) / nodes.length) * 100)}%]` : "w-0"
           )} style={isRunning ? { width: `${Math.max(12, ((Math.max(0, activeIndex) + 1) / nodes.length) * 100)}%` } : {}} />
        </div>

        {nodes.map((node, i) => {
          const status = getNodeStatus(i, node)
          const Icon = node.icon
          return (
            <div key={node.id} className="relative z-10 flex flex-col items-center gap-3">
              <div className={cn(
                "w-12 h-12 rounded-xl border-2 flex items-center justify-center transition-all duration-500 relative bg-surface",
                status === 'completed' ? "border-accent-emerald shadow-[0_0_16px_rgba(25,211,162,0.25)]" :
                status === 'running' ? "border-accent-cyan shadow-[0_0_20px_rgba(76,201,240,0.4)] animate-pulse-glow" :
                "border-white/[0.05] opacity-40 bg-base"
              )}>
                {status === 'running' && (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent-cyan opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-accent-cyan border-2 border-surface"></span>
                  </span>
                )}
                <Icon className={cn(
                  "w-5 h-5 transition-colors duration-500",
                  status === 'completed' ? "text-accent-emerald" :
                  status === 'running' ? "text-accent-cyan" :
                  "text-fv-muted"
                )} />
              </div>
              <span className={cn(
                "text-[10px] font-bold uppercase tracking-wider text-center w-24 transition-colors duration-500 leading-tight",
                status === 'completed' ? "text-accent-emerald" :
                status === 'running' ? "text-accent-cyan" :
                "text-fv-muted"
              )}>{node.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
