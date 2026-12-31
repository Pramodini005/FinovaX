import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import DOMPurify from 'dompurify'
import {
  downloadReportHtmlBlob,
  downloadWorkflowPdf,
  getReportHtml,
  listReports,
} from '@/api/reports'
import type { ReportResponse } from '@/types/api'
import { FinovaXAudio } from '@/utils/audio'
import { extractApiError, formatDate } from '@/utils/format'

type CategoryFilter = 'all' | 'completed' | 'other'

export function ReportsPage() {
  const [searchParams] = useSearchParams()
  const preselectedWfId = searchParams.get('workflowId')

  const [periodFilter, setPeriodFilter] = useState<string>('all')
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all')
  const [searchText, setSearchText] = useState<string>('')
  const [selectedReport, setSelectedReport] = useState<ReportResponse | null>(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [downloadingType, setDownloadingType] = useState<'pdf' | 'html' | null>(null)

  // HTML Preview modal
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewHtml, setPreviewHtml] = useState<string>('')

  const { data: reports = [], isLoading, error } = useQuery({
    queryKey: ['reports'],
    queryFn: listReports,
  })

  const periodOptions = useMemo(() => {
    const set = new Set<string>()
    reports.forEach((r) => {
      if (r.period_label) set.add(r.period_label)
    })
    return Array.from(set).sort()
  }, [reports])

  const filteredReports = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    return reports.filter((r) => {
      if (periodFilter !== 'all' && r.period_label !== periodFilter) return false
      if (categoryFilter === 'completed' && r.status !== 'completed') return false
      if (categoryFilter === 'other' && r.status === 'completed') return false
      if (q) {
        const hay = `${r.id} ${r.workflow_id} ${r.entity_name ?? ''} ${r.period_label ?? ''} ${r.status}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [reports, periodFilter, categoryFilter, searchText])

  useEffect(() => {
    if (preselectedWfId && reports.length > 0) {
      const match = reports.find((r) => r.workflow_id === preselectedWfId)
      if (match) {
        setSelectedReport(match)
        return
      }
    }
    if (!selectedReport && filteredReports.length > 0) {
      setSelectedReport(filteredReports[0])
    }
  }, [reports, filteredReports, preselectedWfId, selectedReport])

  async function handlePreviewHtml(r: ReportResponse) {
    FinovaXAudio.playClick()
    setPreviewOpen(true)
    setPreviewLoading(true)
    setErrorMsg(null)
    try {
      const html = await getReportHtml(r.workflow_id)
      setPreviewHtml(DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true, ADD_TAGS: ['style'] }))
      FinovaXAudio.playSuccess()
    } catch (err) {
      setErrorMsg(extractApiError(err))
      setPreviewOpen(false)
      FinovaXAudio.playError()
    } finally {
      setPreviewLoading(false)
    }
  }

  async function handleDownloadPdf(r: ReportResponse) {
    FinovaXAudio.playClick()
    setDownloadingType('pdf')
    setErrorMsg(null)
    try {
      await downloadWorkflowPdf(r.workflow_id, r.entity_name)
      FinovaXAudio.playSuccess()
      setToastMsg(`Executive PDF downloaded for ${r.entity_name || r.workflow_id.slice(0, 8)}.`)
    } catch (err) {
      FinovaXAudio.playError()
      setErrorMsg(extractApiError(err))
    } finally {
      setDownloadingType(null)
    }
  }

  async function handleDownloadHtml(r: ReportResponse) {
    FinovaXAudio.playClick()
    setDownloadingType('html')
    setErrorMsg(null)
    try {
      await downloadReportHtmlBlob(r.workflow_id, r.entity_name)
      FinovaXAudio.playSuccess()
      setToastMsg(`Standalone HTML dossier downloaded for ${r.entity_name || r.workflow_id.slice(0, 8)}.`)
    } catch (err) {
      FinovaXAudio.playError()
      setErrorMsg(extractApiError(err))
    } finally {
      setDownloadingType(null)
    }
  }

  const completedCount = reports.filter((r) => r.status === 'completed').length
  const uniqueEntities = new Set(reports.map((r) => r.entity_name).filter(Boolean)).size

  return (
    <div className="flex flex-col min-h-screen">
      {/* Header */}
      <header className="bg-surface-container-lowest border-b border-outline-variant/60 px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-on-surface tracking-tight">Reports Archive</h1>
          <p className="font-body text-body-md text-on-surface-variant">
            Generated audit packets, controller-approved intelligence reports, and statutory PDF/HTML exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <label htmlFor="period-filter" className="sr-only">
            Filter by fiscal period
          </label>
          <select
            id="period-filter"
            value={periodFilter}
            onChange={(e) => {
              FinovaXAudio.playClick()
              setPeriodFilter(e.target.value)
            }}
            className="rounded-full border border-outline-variant bg-surface-container-lowest pl-gutter-md pr-8 py-2 font-label text-label-lg text-on-surface focus:border-primary focus:ring-primary"
          >
            <option value="all">All Periods</option>
            {periodOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <Link
            to="/workflows"
            onClick={() => FinovaXAudio.playClick()}
            className="btn-shimmer inline-flex items-center gap-gutter-xs px-gutter-md py-2 rounded-full bg-primary text-on-primary font-label text-label-lg hover:bg-primary/90 transition-colors duration-state-change whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              add_task
            </span>
            <span>Generate Audit Packet</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 p-gutter-lg flex flex-col gap-gutter-lg">
        {toastMsg && (
          <div
            role="status"
            className="rounded-xl bg-secondary-container text-on-secondary-container border border-secondary/30 px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md"
          >
            <div className="flex items-center gap-gutter-sm">
              <span className="material-symbols-outlined text-title-md text-secondary" aria-hidden="true">
                verified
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

        {(errorMsg || error) && (
          <div role="alert" className="rounded-md bg-error-container text-on-error-container border border-error/30 px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg || extractApiError(error)}
          </div>
        )}

        {/* Summary KPI Row */}
        <section aria-label="Archive summary metrics" className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/60 p-gutter-lg shadow-sm flex items-center justify-between gap-gutter-md">
            <div>
              <p className="font-label text-label-lg text-on-surface-variant">Archived Reports</p>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums mt-1">
                {isLoading ? '…' : reports.length}
              </p>
              <p className="font-body text-body-sm text-secondary mt-1">Persisted in audit archive</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-headline-md" aria-hidden="true">
                inventory_2
              </span>
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/60 p-gutter-lg shadow-sm flex items-center justify-between gap-gutter-md">
            <div>
              <p className="font-label text-label-lg text-on-surface-variant">Completed Packets</p>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums mt-1">
                {isLoading ? '…' : completedCount}
              </p>
              <p className="font-body text-body-sm text-on-surface-variant mt-1">Ready for PDF / HTML export</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-secondary-container text-on-secondary-container flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-headline-md" aria-hidden="true">
                verified_user
              </span>
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/60 p-gutter-lg shadow-sm flex items-center justify-between gap-gutter-md">
            <div>
              <p className="font-label text-label-lg text-on-surface-variant">Covered Entities</p>
              <p className="font-headline text-headline-lg text-secondary tabular-nums mt-1">
                {isLoading ? '…' : uniqueEntities}
              </p>
              <p className="font-body text-body-sm text-on-surface-variant mt-1">Tenant-isolated packets</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-accent-container text-on-accent-container flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-headline-md" aria-hidden="true">
                shield_lock
              </span>
            </div>
          </div>
        </section>

        {/* Category Filters & Search */}
        <section aria-label="Filter and search reports" className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex flex-wrap items-center gap-gutter-xs" role="tablist" aria-label="Report categories">
            {(
              [
                { id: 'all', label: 'All Reports' },
                { id: 'completed', label: 'Completed' },
                { id: 'other', label: 'Pending / Other' },
              ] as Array<{ id: CategoryFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={categoryFilter === tab.id}
                onClick={() => {
                  FinovaXAudio.playClick()
                  setCategoryFilter(tab.id)
                }}
                className={`px-gutter-md py-1.5 rounded-full font-label text-label-lg transition-colors duration-state-change cursor-pointer ${
                  categoryFilter === tab.id
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <span
              className="material-symbols-outlined text-title-md text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            >
              search
            </span>
            <label htmlFor="archive-search" className="sr-only">
              Search archived reports
            </label>
            <input
              id="archive-search"
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search workflow ID, entity, period..."
              className="w-full pl-9 pr-3 py-1.5 rounded-full border border-outline-variant bg-surface-container-lowest font-body text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-primary"
            />
          </div>
        </section>

        {/* Main Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
          {/* Reports Table */}
          <div className="lg:col-span-8 bg-surface-container-lowest rounded-xl border border-outline-variant/60 shadow-sm overflow-hidden">
            <div className="px-gutter-lg py-gutter-md border-b border-outline-variant/50 flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-on-surface">Generated Audit Packets</h2>
              <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                {filteredReports.length} packet{filteredReports.length === 1 ? '' : 's'} shown
              </span>
            </div>

            {filteredReports.length === 0 ? (
              <div className="p-gutter-xl text-center text-on-surface-variant font-body text-body-md">
                {reports.length === 0 ? (
                  <>
                    No reports generated yet. Run an audit workflow and finalize HITL approvals to synthesize a report.{' '}
                    <Link to="/workflows" className="text-primary font-label hover:underline">
                      Open Agent Workflows →
                    </Link>
                  </>
                ) : (
                  'No reports match the current filters.'
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[640px]">
                  <thead>
                    <tr className="bg-surface-container-low border-b border-outline-variant/60">
                      <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">Workflow ID</th>
                      <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">Entity</th>
                      <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">Period</th>
                      <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">Status</th>
                      <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/40">
                    {filteredReports.map((r) => {
                      const isSelected = selectedReport?.id === r.id
                      return (
                        <tr
                          key={r.id}
                          onClick={() => {
                            FinovaXAudio.playClick()
                            setSelectedReport(r)
                          }}
                          className={`cursor-pointer transition-colors duration-state-change ${
                            isSelected ? 'bg-primary-container/35' : 'hover:bg-surface-container-low/50'
                          }`}
                        >
                          <td className="px-gutter-md py-gutter-md font-mono text-mono-sm text-primary tabular-nums">
                            {r.workflow_id.slice(0, 8).toUpperCase()}
                          </td>
                          <td className="px-gutter-md py-gutter-md font-label text-label-lg text-on-surface">
                            {r.entity_name || 'Corporate Entity'}
                          </td>
                          <td className="px-gutter-md py-gutter-md font-mono text-mono-sm text-on-surface-variant">
                            {r.period_label || 'Latest'}
                          </td>
                          <td className="px-gutter-md py-gutter-md">
                            <span className="px-gutter-sm py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label text-label-sm">
                              {r.status}
                            </span>
                          </td>
                          <td className="px-gutter-md py-gutter-md font-body text-body-sm text-on-surface-variant">
                            {formatDate(r.created_at)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Right Column: Selected Report Inspector */}
          <aside
            aria-label="Selected report provenance"
            className="lg:col-span-4 bg-surface-container-lowest rounded-xl border border-outline-variant/60 p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
          >
            {selectedReport ? (
              <>
                <div className="flex items-start justify-between gap-gutter-sm">
                  <div className="min-w-0">
                    <span className="font-mono text-mono-sm text-primary tabular-nums">
                      WF-{selectedReport.workflow_id.slice(0, 8).toUpperCase()}
                    </span>
                    <h2 className="font-headline text-headline-md text-on-surface mt-0.5 truncate">
                      {selectedReport.entity_name || 'Corporate Entity'} Audit Dossier
                    </h2>
                  </div>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label text-label-sm shrink-0">
                    {selectedReport.status}
                  </span>
                </div>

                <div className="rounded-lg bg-surface-container-low p-gutter-md flex flex-col gap-gutter-xs border border-outline-variant/40">
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-label text-label-sm text-on-surface-variant">Report ID</span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                      {selectedReport.id.slice(0, 12)}…
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-label text-label-sm text-on-surface-variant">Period</span>
                    <span className="font-mono text-mono-sm text-on-surface">
                      {selectedReport.period_label || 'Latest'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-label text-label-sm text-on-surface-variant">Generated At</span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                      {formatDate(selectedReport.created_at)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-gutter-sm pt-gutter-xs">
                  <button
                    type="button"
                    onClick={() => handlePreviewHtml(selectedReport)}
                    className="btn-shimmer w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2 rounded-full bg-primary text-on-primary font-label text-label-lg hover:bg-primary/90 transition-colors duration-state-change cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      visibility
                    </span>
                    <span>Inspect HTML Report</span>
                  </button>

                  <div className="grid grid-cols-2 gap-gutter-sm">
                    <button
                      type="button"
                      disabled={downloadingType !== null}
                      onClick={() => handleDownloadPdf(selectedReport)}
                      className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2 rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-sm hover:bg-surface-container-low cursor-pointer disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-title-md text-accent" aria-hidden="true">
                        picture_as_pdf
                      </span>
                      <span>{downloadingType === 'pdf' ? 'Saving…' : 'PDF Dossier'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={downloadingType !== null}
                      onClick={() => handleDownloadHtml(selectedReport)}
                      className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2 rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-sm hover:bg-surface-container-low cursor-pointer disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-title-md text-primary" aria-hidden="true">
                        download
                      </span>
                      <span>{downloadingType === 'html' ? 'Saving…' : 'HTML File'}</span>
                    </button>
                  </div>

                  <Link
                    to={`/workflows/${selectedReport.workflow_id}`}
                    className="text-center font-label text-label-sm text-primary hover:underline mt-1"
                  >
                    Inspect full workflow execution &amp; findings →
                  </Link>
                </div>
              </>
            ) : (
              <p className="font-body text-body-sm text-on-surface-variant">
                Select a generated report row from the archive to inspect or export it.
              </p>
            )}
          </aside>
        </section>
      </main>

      {/* Report HTML Preview Modal */}
      {previewOpen && selectedReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-gutter-md bg-primary/45 backdrop-blur-[1px]"
          onClick={() => setPreviewOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fx-modal-in rounded-2xl border border-outline-variant bg-surface-container-lowest text-on-surface w-full max-w-4xl h-[85vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-gutter-lg py-gutter-md border-b border-outline-variant/60 flex items-center justify-between gap-gutter-md">
              <div className="min-w-0">
                <span className="font-mono text-mono-sm text-primary tabular-nums">
                  {selectedReport.entity_name || 'Corporate Entity'} · {selectedReport.period_label || 'Latest'}
                </span>
                <h3 className="font-headline text-headline-md text-on-surface truncate">
                  Intelligence Report Preview
                </h3>
              </div>
              <div className="flex items-center gap-gutter-sm shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(selectedReport)}
                  className="px-gutter-md py-1.5 rounded-full bg-primary text-on-primary font-label text-label-sm cursor-pointer"
                >
                  Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  aria-label="Close report preview"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container-low cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            </div>
            <div className="flex-1 bg-white overflow-hidden">
              {previewLoading ? (
                <div className="h-full flex items-center justify-center text-on-surface-variant font-body text-body-md">
                  Rendering report HTML…
                </div>
              ) : (
                <iframe
                  title="FinovaX Intelligence Report"
                  srcDoc={previewHtml}
                  sandbox="allow-same-origin"
                  className="w-full h-full border-0"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
