import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { FileBarChart2, Download, AlertCircle, Calendar, Eye, X, Loader2, Database, GitBranch } from 'lucide-react'
import { listReports, getReportHtml } from '@/api/reports'
import apiClient from '@/api/client'
import { getAnalytics } from '@/api/analytics'
import { formatDate } from '@/utils/format'
import type { ReportResponse } from '@/types/api'

export function ReportsPage() {
  const [viewingReport, setViewingReport] = useState<ReportResponse | null>(null)
  const [reportHtml, setReportHtml] = useState<string | null>(null)
  const [loadingView, setLoadingView] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  const { data: analyticsData, isLoading: analyticsLoading } = useQuery({
    queryKey: ['analytics'],
    queryFn: getAnalytics,
  })

  const { data: reports = [], isLoading: reportsLoading, error } = useQuery({
    queryKey: ['reports'],
    queryFn: listReports,
    staleTime: 30_000,
  })

  const handleView = async (report: ReportResponse) => {
    setViewingReport(report)
    setReportHtml(null)
    setLoadingView(true)
    try {
      const html = await getReportHtml(report.workflow_id)
      setReportHtml(html)
    } catch {
      setReportHtml('<p style="color:red;padding:20px">Failed to load report HTML.</p>')
    } finally {
      setLoadingView(false)
    }
  }

  const handleDownload = async (report: ReportResponse) => {
    setDownloadingId(report.id)
    try {
      const res = await apiClient.get(`/api/reports/${report.workflow_id}/download`, {
        responseType: 'blob',
      })
      const blob = new Blob([res.data], { type: 'text/html' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const entity = (report.entity_name || 'Report').replace(/\s+/g, '_')
      const period = (report.period_label || 'Period').replace(/\s+/g, '_')
      a.href = url
      a.download = `FinovaX_Report_${entity}_${period}.html`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      alert('Download failed. Please try again.')
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-8">
      <div className="page-header animate-fade-in">
        <div>
          <h2 className="page-title">Executive Reports</h2>
          <p className="page-subtitle">Exportable intelligence summaries and compliance artifacts.</p>
        </div>
      </div>

      {/* Stats Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-fade-up delay-100">
        <div className="card p-5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-faint block mb-2">Total Intelligence Assets</span>
          {analyticsLoading ? <div className="skeleton h-8 w-16" /> : <span className="metric-value">{analyticsData?.total_documents || 0}</span>}
        </div>
        <div className="card p-5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-faint block mb-2">Extracted Findings</span>
          {analyticsLoading ? <div className="skeleton h-8 w-16" /> : <span className="metric-value text-accent-cyan">{analyticsData?.total_findings || 0}</span>}
        </div>
        <div className="card p-5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-faint block mb-2">Pending Approvals</span>
          {analyticsLoading ? <div className="skeleton h-8 w-16" /> : <span className="metric-value text-warning">{analyticsData?.pending_approvals || 0}</span>}
        </div>
      </div>

      {/* Reports List */}
      <div className="card overflow-hidden animate-fade-up delay-200">
        <div className="px-6 py-4 border-b border-white/[0.05] bg-surface/80 flex items-center justify-between">
          <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
            <Database className="w-4 h-4 text-fv-muted" /> Generated Artifacts
          </h3>
          <span className="text-[11px] text-fv-muted font-mono">{reports.length} report{reports.length !== 1 ? 's' : ''}</span>
        </div>

        {error ? (
          <div className="p-6">
            <div className="flex items-center gap-2 p-4 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm">
              <AlertCircle className="w-5 h-5" /> Failed to load reports.
            </div>
          </div>
        ) : reportsLoading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((i) => <div key={i} className="skeleton h-16 w-full rounded-xl" />)}
          </div>
        ) : reports.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <FileBarChart2 className="w-10 h-10 text-fv-faint mb-4" />
            <p className="text-sm font-medium text-fv-secondary">No reports generated yet</p>
            <p className="text-xs text-fv-muted mt-1">Run a workflow analysis to generate your first intelligence report.</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.02]">
            {reports.map((report) => (
              <div key={report.id} className="flex items-center justify-between px-6 py-4 hover:bg-white/[0.02] transition-colors group">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-lg bg-surface border border-white/[0.05] flex items-center justify-center shrink-0 shadow-sm group-hover:border-accent-cyan/30 transition-colors">
                    <FileBarChart2 className="w-[18px] h-[18px] text-accent-cyan" />
                  </div>
                  <div>
                    <p className="text-[14px] font-medium text-fv-primary mb-1">
                      {report.entity_name || 'Financial Report'}
                      {report.period_label ? <span className="ml-2 text-[11px] font-mono text-fv-muted bg-white/5 px-1.5 py-0.5 rounded">{report.period_label}</span> : null}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-fv-muted font-mono">
                      <span className="px-1.5 py-0.5 rounded bg-white/5 text-fv-secondary font-sans font-medium uppercase tracking-wider">HTML</span>
                      <span className="w-1 h-1 rounded-full bg-white/10" />
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> {report.created_at ? formatDate(report.created_at) : 'Unknown date'}
                      </span>
                      <span className="w-1 h-1 rounded-full bg-white/10" />
                      <span className="capitalize text-positive">{report.status}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Link
                    to={`/workflows/${report.workflow_id}`}
                    className="btn-ghost px-3 py-1.5 flex items-center gap-1.5 text-accent-cyan hover:text-white"
                    title="View workflow pipeline and execution logs"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    <span className="text-[12px]">Pipeline</span>
                  </Link>
                  <button
                    onClick={() => handleView(report)}
                    className="btn-ghost px-3 py-1.5 flex items-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    <span className="text-[12px]">View</span>
                  </button>
                  <button
                    onClick={() => handleDownload(report)}
                    disabled={downloadingId === report.id}
                    className="btn-primary px-3 py-1.5 flex items-center gap-1.5"
                  >
                    {downloadingId === report.id
                      ? <Loader2 className="w-4 h-4 animate-spin" />
                      : <Download className="w-4 h-4" />}
                    <span className="text-[12px]">Download</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Report Viewer Modal */}
      {viewingReport && (
        <div
          className="fixed inset-0 z-50 flex items-stretch bg-black/70 backdrop-blur-sm"
          onClick={() => setViewingReport(null)}
        >
          <div
            className="relative bg-white w-full max-w-5xl mx-auto my-6 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-[#0f172a] border-b border-white/10 shrink-0">
              <div>
                <p className="text-[14px] font-semibold text-white">
                  {viewingReport.entity_name || 'Financial Report'}
                  {viewingReport.period_label
                    ? <span className="ml-2 font-mono text-[11px] text-blue-400 bg-white/5 px-2 py-0.5 rounded">{viewingReport.period_label}</span>
                    : null}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">Intelligence Report Preview</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleDownload(viewingReport)}
                  disabled={downloadingId === viewingReport.id}
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-[12px] font-semibold px-4 py-2 rounded-lg transition-colors"
                >
                  {downloadingId === viewingReport.id
                    ? <Loader2 className="w-4 h-4 animate-spin" />
                    : <Download className="w-4 h-4" />}
                  Download
                </button>
                <button
                  onClick={() => setViewingReport(null)}
                  className="p-2 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-auto">
              {loadingView ? (
                <div className="flex items-center justify-center h-64">
                  <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                  <span className="ml-3 text-slate-600 font-medium">Loading report…</span>
                </div>
              ) : reportHtml ? (
                <iframe
                  srcDoc={reportHtml}
                  className="w-full h-full min-h-[70vh]"
                  title="Report Preview"
                  sandbox="allow-same-origin"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
