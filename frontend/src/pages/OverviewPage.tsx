import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  downloadExecutivePdf,
  getAuditEvidence,
  getEntities,
  getHistoricalAnalytics,
  type AuditEvidenceResponse,
  type HistoricalPeriodData,
} from '@/api/analytics'
import { AuditEvidenceModal } from '@/components/analytics/AuditEvidenceModal'
import { FinovaXAudio } from '@/utils/audio'
import { extractApiError, formatCurrencyCompact } from '@/utils/format'

type ChartTab = 'revenue' | 'profit' | 'margin'

function computeDelta(
  curr: number | null | undefined,
  prev: number | null | undefined,
  suffix = ''
): string | null {
  if (
    curr === null ||
    curr === undefined ||
    prev === null ||
    prev === undefined ||
    prev === 0 ||
    !Number.isFinite(curr) ||
    !Number.isFinite(prev)
  ) {
    return null
  }
  const pct = ((curr - prev) / Math.abs(prev)) * 100
  const sign = pct >= 0 ? '+' : ''
  return `${sign}${pct.toFixed(1)}%${suffix}`
}

export function OverviewPage() {
  const [selectedEntity, setSelectedEntity] = useState<string>('')
  const [selectedPeriod, setSelectedPeriod] = useState<string>('ALL')
  const [chartTab, setChartTab] = useState<ChartTab>('revenue')
  const [exporting, setExporting] = useState(false)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Provenance modal state
  const [provOpen, setProvOpen] = useState(false)
  const [provLoading, setProvLoading] = useState(false)
  const [provError, setProvError] = useState<string | null>(null)
  const [provData, setProvData] = useState<AuditEvidenceResponse | null>(null)
  const [provTitle, setProvTitle] = useState<string>('')

  const {
    data: entities = [],
    isLoading: entitiesLoading,
  } = useQuery({
    queryKey: ['analytics-entities'],
    queryFn: getEntities,
  })

  useEffect(() => {
    if (!selectedEntity && entities.length > 0) {
      setSelectedEntity(entities[0])
    } else if (selectedEntity && entities.length > 0 && !entities.includes(selectedEntity)) {
      setSelectedEntity(entities[0])
    }
  }, [entities, selectedEntity])

  const {
    data: historical = [],
    isLoading: histLoading,
    error: histError,
  } = useQuery({
    queryKey: ['analytics-historical', selectedEntity],
    queryFn: () => getHistoricalAnalytics(selectedEntity || undefined),
    enabled: Boolean(selectedEntity) || entities.length === 0,
  })

  const filteredPeriods = useMemo(() => {
    if (selectedPeriod === 'ALL') return historical
    return historical.filter((p) => p.period === selectedPeriod)
  }, [historical, selectedPeriod])

  const activePeriodRow: HistoricalPeriodData | undefined =
    filteredPeriods[filteredPeriods.length - 1] ?? historical[historical.length - 1]

  const prevPeriodRow: HistoricalPeriodData | undefined = useMemo(() => {
    if (!activePeriodRow) return undefined
    const idx = historical.findIndex((p) => p.period === activePeriodRow.period)
    return idx > 0 ? historical[idx - 1] : undefined
  }, [historical, activePeriodRow])

  async function inspectMetric(metric: string, period?: string, title?: string) {
    if (!selectedEntity && !activePeriodRow) return
    const entity = selectedEntity || activePeriodRow?.entity_name || ''
    const targetPeriod = period || activePeriodRow?.period || ''
    if (!entity || !targetPeriod) return

    FinovaXAudio.playClick()
    setProvTitle(title || `${metric} (${targetPeriod})`)
    setProvOpen(true)
    setProvLoading(true)
    setProvError(null)
    setProvData(null)
    try {
      const evidence = await getAuditEvidence(entity, targetPeriod, metric)
      setProvData(evidence)
      FinovaXAudio.playSuccess()
    } catch (err) {
      setProvError(extractApiError(err))
      FinovaXAudio.playError()
    } finally {
      setProvLoading(false)
    }
  }

  async function handleExportPdf() {
    FinovaXAudio.playClick()
    setExporting(true)
    setActionError(null)
    try {
      await downloadExecutivePdf(selectedEntity || undefined)
      FinovaXAudio.playSuccess()
      setToastMsg(`Executive Dossier PDF downloaded for ${selectedEntity || 'Entity'}.`)
    } catch (err) {
      FinovaXAudio.playError()
      setActionError(extractApiError(err))
    } finally {
      setExporting(false)
    }
  }

  const revDelta = activePeriodRow ? computeDelta(activePeriodRow.revenue, prevPeriodRow?.revenue, ' vs prior') : null
  const ebitDelta = activePeriodRow
    ? computeDelta(activePeriodRow.operating_profit, prevPeriodRow?.operating_profit, ' vs prior')
    : null
  const cashDelta = activePeriodRow ? computeDelta(activePeriodRow.cash, prevPeriodRow?.cash, ' vs prior') : null

  return (
    <div className="relative flex flex-col min-h-screen overflow-hidden bg-primary/10">
      {/* Visible Background Video */}
      <video
        src="/videos/overview-bg.mp4"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover pointer-events-none z-0 opacity-90"
      />
      {/* Light Translucent Scrim (keeps video visible while cards remain crisp) */}
      <div
        className="absolute inset-0 pointer-events-none z-[1]"
        style={{
          background:
            'linear-gradient(180deg, rgba(244, 250, 255, 0.38) 0%, rgba(244, 250, 255, 0.28) 50%, rgba(232, 246, 255, 0.42) 100%)',
        }}
        aria-hidden="true"
      />

      {/* Sticky Entity & Export Header */}
      <header className="sticky top-0 z-20 bg-surface-container-lowest/90 backdrop-blur-md border-b border-outline-variant/50 px-gutter-lg py-gutter-md">
        <div className="max-w-[1440px] mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg text-on-surface">Financial Overview</h1>
            <p className="font-body text-body-sm text-on-surface-variant">
              Click any metric or ledger citation to inspect source document provenance.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <div>
              <label htmlFor="entity-select" className="sr-only">
                Select legal entity
              </label>
              <select
                id="entity-select"
                value={selectedEntity}
                onChange={(e) => {
                  FinovaXAudio.playClick()
                  setSelectedEntity(e.target.value)
                  setSelectedPeriod('ALL')
                }}
                disabled={entities.length === 0}
                className="rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-lg py-gutter-sm pl-gutter-md pr-8 focus:border-primary focus:ring-1 focus:ring-primary"
              >
                {entities.length === 0 ? (
                  <option value="">No entities indexed</option>
                ) : (
                  entities.map((ent) => (
                    <option key={ent} value={ent}>
                      {ent}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label htmlFor="period-select" className="sr-only">
                Select reporting period
              </label>
              <select
                id="period-select"
                value={selectedPeriod}
                onChange={(e) => {
                  FinovaXAudio.playClick()
                  setSelectedPeriod(e.target.value)
                }}
                disabled={historical.length === 0}
                className="rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-lg py-gutter-sm pl-gutter-md pr-8 focus:border-primary focus:ring-1 focus:ring-primary"
              >
                <option value="ALL">All Periods ({historical.length})</option>
                {historical.map((h) => (
                  <option key={h.period} value={h.period}>
                    {h.period}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exporting || historical.length === 0}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm bg-primary text-on-primary rounded font-label text-label-lg shadow-sm hover:bg-secondary disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-colors duration-state-change cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                picture_as_pdf
              </span>
              <span>{exporting ? 'Exporting…' : 'Export Executive Dossier'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 px-gutter-lg py-gutter-lg">
        <div className="max-w-[1440px] mx-auto flex flex-col gap-gutter-lg">
          {toastMsg && (
            <div
              role="status"
              className="rounded-md bg-success-container text-on-success-container border border-success/30 px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md"
            >
              <div className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  check_circle
                </span>
                <span className="font-label text-label-lg">{toastMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setToastMsg(null)}
                aria-label="Dismiss notification"
                className="text-on-success-container hover:opacity-75 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
          )}

          {(actionError || histError) && (
            <div role="alert" className="rounded-md bg-error-container text-on-error-container border border-error/30 px-gutter-md py-gutter-sm font-body text-body-sm">
              {actionError || extractApiError(histError)}
            </div>
          )}

          {!entitiesLoading && !histLoading && historical.length === 0 ? (
            <div className="bg-surface-container-lowest rounded-md border border-outline-variant/50 p-section text-center flex flex-col items-center gap-gutter-md">
              <div className="w-14 h-14 rounded-full bg-primary-container text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
                  upload_file
                </span>
              </div>
              <div className="max-w-lg">
                <h2 className="font-headline text-headline-md text-on-surface">
                  No Financial Statements Extracted Yet
                </h2>
                <p className="font-body text-body-md text-on-surface-variant mt-1">
                  Upload a corporate financial report (CSV, XLSX, PDF, or TXT) in Document Vault to populate verified historical metrics, ratios, and source provenance.
                </p>
              </div>
              <Link
                to="/documents"
                onClick={() => FinovaXAudio.playClick()}
                className="inline-flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-lg hover:bg-secondary transition-colors duration-state-change"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  folder_managed
                </span>
                <span>Open Document Vault</span>
              </Link>
            </div>
          ) : (
            <>
              {/* 3-Column Financial Health Cards */}
              <section aria-label="Key financial health metrics" className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg items-stretch">
                {/* Revenue */}
                <button
                  type="button"
                  onClick={() => inspectMetric('revenue', activePeriodRow?.period, 'Total Revenue')}
                  className="text-left h-full bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-[0_2px_10px_-2px_rgba(15,41,66,0.05)] hover:border-accent/60 hover:shadow-[0_6px_20px_-4px_rgba(15,41,66,0.09)] transition-colors duration-state-change cursor-pointer flex flex-col justify-between gap-gutter-md"
                >
                  <header className="w-full flex items-center justify-between gap-gutter-sm">
                    <span className="font-label text-label-lg text-on-surface-variant">Total Revenue</span>
                    <span className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-full bg-accent-container text-on-accent-container font-mono text-mono-sm">
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        fact_check
                      </span>
                      {activePeriodRow?.period || '—'}
                    </span>
                  </header>
                  <div className="w-full flex items-end justify-between gap-gutter-md">
                    <div>
                      <p className="font-mono text-mono-lg text-on-surface tabular-nums">
                        {histLoading ? '…' : activePeriodRow ? formatCurrencyCompact(activePeriodRow.revenue) : '—'}
                      </p>
                      <p className="font-mono text-mono-sm text-success tabular-nums mt-1">
                        {revDelta ?? 'Inspect source provenance'}
                      </p>
                    </div>
                    <svg className="w-24 h-10 text-primary shrink-0" viewBox="0 0 96 40" fill="none" aria-hidden="true">
                      <polyline points="2,34 22,28 42,30 62,18 80,14 94,6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      <circle cx="94" cy="6" r="3" fill="#9D4300" />
                    </svg>
                  </div>
                </button>

                {/* Operating Profit */}
                <button
                  type="button"
                  onClick={() => inspectMetric('operating_profit', activePeriodRow?.period, 'Operating Profit (EBIT)')}
                  className="text-left h-full bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-[0_2px_10px_-2px_rgba(15,41,66,0.05)] hover:border-accent/60 hover:shadow-[0_6px_20px_-4px_rgba(15,41,66,0.09)] transition-colors duration-state-change cursor-pointer flex flex-col justify-between gap-gutter-md"
                >
                  <header className="w-full flex items-center justify-between gap-gutter-sm">
                    <span className="font-label text-label-lg text-on-surface-variant">Operating Profit (EBIT)</span>
                    <span className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-full bg-accent-container text-on-accent-container font-mono text-mono-sm">
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        fact_check
                      </span>
                      Margin {activePeriodRow?.profit_margin !== null && activePeriodRow?.profit_margin !== undefined ? `${activePeriodRow.profit_margin}%` : '—'}
                    </span>
                  </header>
                  <div className="w-full flex items-end justify-between gap-gutter-md">
                    <div>
                      <p className="font-mono text-mono-lg text-on-surface tabular-nums">
                        {histLoading ? '…' : activePeriodRow ? formatCurrencyCompact(activePeriodRow.operating_profit) : '—'}
                      </p>
                      <p className="font-mono text-mono-sm text-success tabular-nums mt-1">
                        {ebitDelta ?? 'Click to verify ledger line'}
                      </p>
                    </div>
                    <svg className="w-24 h-10 text-primary shrink-0" viewBox="0 0 96 40" fill="none" aria-hidden="true">
                      <polyline points="2,30 22,26 42,22 62,24 80,12 94,9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      <circle cx="94" cy="9" r="3" fill="#9D4300" />
                    </svg>
                  </div>
                </button>

                {/* Net Income / Cash */}
                <button
                  type="button"
                  onClick={() => inspectMetric('profit', activePeriodRow?.period, 'Net Income')}
                  className="text-left h-full bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-[0_2px_10px_-2px_rgba(15,41,66,0.05)] hover:border-accent/60 hover:shadow-[0_6px_20px_-4px_rgba(15,41,66,0.09)] transition-colors duration-state-change cursor-pointer flex flex-col justify-between gap-gutter-md"
                >
                  <header className="w-full flex items-center justify-between gap-gutter-sm">
                    <span className="font-label text-label-lg text-on-surface-variant">Net Income</span>
                    <span className="inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-full bg-accent-container text-on-accent-container font-mono text-mono-sm">
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        fact_check
                      </span>
                      Cash {activePeriodRow ? formatCurrencyCompact(activePeriodRow.cash) : '—'}
                    </span>
                  </header>
                  <div className="w-full flex items-end justify-between gap-gutter-md">
                    <div>
                      <p className="font-mono text-mono-lg text-on-surface tabular-nums">
                        {histLoading ? '…' : activePeriodRow ? formatCurrencyCompact(activePeriodRow.profit) : '—'}
                      </p>
                      <p className="font-mono text-mono-sm text-success tabular-nums mt-1">
                        {cashDelta ?? `D/E: ${activePeriodRow?.debt_to_equity !== null && activePeriodRow?.debt_to_equity !== undefined ? `${activePeriodRow.debt_to_equity}x` : '—'}`}
                      </p>
                    </div>
                    <svg className="w-24 h-10 text-primary shrink-0" viewBox="0 0 96 40" fill="none" aria-hidden="true">
                      <polyline points="2,32 22,33 42,24 62,21 80,16 94,10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      <circle cx="94" cy="10" r="3" fill="#9D4300" />
                    </svg>
                  </div>
                </button>
              </section>

              {/* Main 12-Column Split: Historical Chart (8 cols) + Provenance Shortcuts (4 cols) */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch">
                <article className="lg:col-span-8 bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-[0_2px_10px_-2px_rgba(15,41,66,0.05)] flex flex-col justify-between gap-gutter-md min-w-0">
                  <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md">
                    <div>
                      <h2 className="font-headline text-headline-md text-on-surface">Historical Financial Performance</h2>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {selectedEntity} · Extracted Period Series
                      </p>
                    </div>

                    <div role="tablist" aria-label="Chart metric view" className="inline-flex rounded bg-surface-container-low p-1 border border-outline-variant/40 self-start">
                      {[
                        { key: 'revenue', label: 'Revenue & EBIT' },
                        { key: 'profit', label: 'Net Income & Cash' },
                        { key: 'margin', label: 'Margin %' },
                      ].map((tab) => (
                        <button
                          key={tab.key}
                          type="button"
                          role="tab"
                          aria-selected={chartTab === tab.key}
                          onClick={() => {
                            FinovaXAudio.playClick()
                            setChartTab(tab.key as ChartTab)
                          }}
                          className={`px-gutter-sm py-1 rounded font-label text-label-sm cursor-pointer transition-colors ${
                            chartTab === tab.key
                              ? 'bg-surface-container-lowest text-primary shadow-sm'
                              : 'text-on-surface-variant hover:text-on-surface'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </header>

                  <div className="w-full h-64 min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={filteredPeriods} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="#D3E5F1" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="period" tick={{ fill: '#3F484E', fontSize: 12 }} />
                        <YAxis
                          tick={{ fill: '#3F484E', fontSize: 11 }}
                          tickFormatter={(val: number) =>
                            chartTab === 'margin' ? `${val}%` : formatCurrencyCompact(val)
                          }
                        />
                        <Tooltip
                          formatter={(value: number, name: string) =>
                            chartTab === 'margin' ? [`${value}%`, name] : [formatCurrencyCompact(value), name]
                          }
                        />
                        {chartTab === 'revenue' && (
                          <>
                            <Bar dataKey="revenue" name="Total Revenue" fill="#005372" radius={[4, 4, 0, 0]} />
                            <Line type="monotone" dataKey="operating_profit" name="Operating Profit" stroke="#9D4300" strokeWidth={2.5} dot={{ r: 4 }} />
                          </>
                        )}
                        {chartTab === 'profit' && (
                          <>
                            <Bar dataKey="profit" name="Net Income" fill="#026E27" radius={[4, 4, 0, 0]} />
                            <Line type="monotone" dataKey="cash" name="Cash & Equivalents" stroke="#005372" strokeWidth={2.5} dot={{ r: 4 }} />
                          </>
                        )}
                        {chartTab === 'margin' && (
                          <Line type="monotone" dataKey="profit_margin" name="Net Profit Margin (%)" stroke="#9D4300" strokeWidth={2.5} dot={{ r: 4 }} />
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </article>

                {/* Balance Sheet & Ratio Provenance Card */}
                <article className="lg:col-span-4 bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-[0_2px_10px_-2px_rgba(15,41,66,0.05)] flex flex-col justify-between gap-gutter-md">
                  <header className="flex items-center justify-between gap-gutter-sm">
                    <div className="min-w-0">
                      <h2 className="font-headline text-headline-md text-on-surface">Verified Ratio Provenance</h2>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        Active period: {activePeriodRow?.period || '—'}
                      </p>
                    </div>
                    <span className="shrink-0 inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                      Deterministic
                    </span>
                  </header>

                  <div className="flex flex-col divide-y divide-outline-variant/30">
                    {[
                      {
                        metric: 'profit_margin',
                        label: 'Net Profit Margin',
                        sub: 'Derived: Net Income / Revenue',
                        val: activePeriodRow?.profit_margin !== null && activePeriodRow?.profit_margin !== undefined ? `${activePeriodRow.profit_margin}%` : '—',
                      },
                      {
                        metric: 'debt_to_equity',
                        label: 'Debt-to-Equity Ratio',
                        sub: 'Derived: Total Debt / Equity',
                        val: activePeriodRow?.debt_to_equity !== null && activePeriodRow?.debt_to_equity !== undefined ? `${activePeriodRow.debt_to_equity}x` : '—',
                      },
                      {
                        metric: 'total_assets',
                        label: 'Total Assets',
                        sub: 'Balance sheet line item',
                        val: activePeriodRow ? formatCurrencyCompact(activePeriodRow.total_assets) : '—',
                      },
                      {
                        metric: 'total_liabilities',
                        label: 'Total Liabilities',
                        sub: 'Balance sheet line item',
                        val: activePeriodRow ? formatCurrencyCompact(activePeriodRow.total_liabilities) : '—',
                      },
                    ].map((row) => (
                      <button
                        key={row.metric}
                        type="button"
                        onClick={() => inspectMetric(row.metric, activePeriodRow?.period, row.label)}
                        className="py-gutter-sm text-left hover:bg-surface-container-low/60 px-gutter-sm -mx-gutter-sm rounded transition-colors duration-state-change cursor-pointer flex items-center justify-between gap-gutter-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-label text-label-lg text-on-surface truncate">{row.label}</p>
                          <p className="font-body text-body-sm text-on-surface-variant truncate">{row.sub}</p>
                        </div>
                        <span className="font-mono text-mono-sm text-accent shrink-0 tabular-nums">{row.val}</span>
                      </button>
                    ))}
                  </div>

                  <footer className="pt-gutter-sm border-t border-outline-variant/30 flex items-center justify-between">
                    <span className="font-body text-body-sm text-on-surface-variant">Click any line to inspect SHA-256 hash</span>
                    <button
                      type="button"
                      onClick={() => inspectMetric('revenue', activePeriodRow?.period, 'Total Revenue')}
                      className="inline-flex items-center gap-gutter-xs font-label text-label-lg text-accent hover:text-on-accent-container cursor-pointer"
                    >
                      <span>Inspect</span>
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        arrow_forward
                      </span>
                    </button>
                  </footer>
                </article>
              </section>

              {/* Audited Statement Ledger Table */}
              <section aria-label="Audited financial statement periods">
                <div className="bg-surface-container-lowest rounded-md border border-outline-variant/40 shadow-[0_2px_10px_-2px_rgba(15,41,66,0.05)] overflow-x-auto">
                  <div className="px-gutter-lg py-gutter-md border-b border-outline-variant/40 flex items-center justify-between gap-gutter-md">
                    <div>
                      <h2 className="font-headline text-headline-md text-on-surface">Audited Statement Ledger</h2>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        Select any figure or Source Provenance link to verify extracted passages and audit hashes.
                      </p>
                    </div>
                  </div>
                  <table className="w-full text-left border-collapse min-w-[680px]">
                    <thead className="bg-surface-container-low border-b border-outline-variant/50">
                      <tr>
                        <th scope="col" className="px-gutter-lg py-gutter-md font-label text-label-sm text-on-surface-variant uppercase tracking-wider">
                          Period
                        </th>
                        <th scope="col" className="px-gutter-lg py-gutter-md font-label text-label-sm text-on-surface-variant uppercase tracking-wider text-right">
                          Revenue
                        </th>
                        <th scope="col" className="px-gutter-lg py-gutter-md font-label text-label-sm text-on-surface-variant uppercase tracking-wider text-right">
                          Operating Profit
                        </th>
                        <th scope="col" className="px-gutter-lg py-gutter-md font-label text-label-sm text-on-surface-variant uppercase tracking-wider text-right">
                          Net Income
                        </th>
                        <th scope="col" className="px-gutter-lg py-gutter-md font-label text-label-sm text-on-surface-variant uppercase tracking-wider text-right">
                          Profit Margin
                        </th>
                        <th scope="col" className="px-gutter-lg py-gutter-md font-label text-label-sm text-on-surface-variant uppercase tracking-wider">
                          Source Provenance
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant/30">
                      {filteredPeriods.map((row) => (
                        <tr key={row.period} className="hover:bg-surface-container-low/60 transition-colors duration-state-change">
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-md text-on-surface font-medium">
                            {row.period}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-md text-on-surface text-right tabular-nums">
                            {formatCurrencyCompact(row.revenue)}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-md text-on-surface-variant text-right tabular-nums">
                            {formatCurrencyCompact(row.operating_profit)}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-md text-on-surface text-right tabular-nums">
                            {formatCurrencyCompact(row.profit)}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-md text-success text-right tabular-nums">
                            {row.profit_margin !== null && row.profit_margin !== undefined ? `${row.profit_margin}%` : '—'}
                          </td>
                          <td className="px-gutter-lg py-gutter-md">
                            <button
                              type="button"
                              onClick={() => inspectMetric('revenue', row.period, `Revenue · ${row.period}`)}
                              className="font-mono text-mono-sm text-accent hover:underline cursor-pointer"
                            >
                              Verify Evidence →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      </main>

      <AuditEvidenceModal
        open={provOpen}
        loading={provLoading}
        error={provError}
        evidence={provData}
        metricTitle={provTitle}
        onClose={() => setProvOpen(false)}
      />
    </div>
  )
}
