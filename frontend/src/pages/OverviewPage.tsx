import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, Legend, ComposedChart, Line, RadarChart, PolarGrid,
  PolarAngleAxis, Radar, ReferenceLine
} from 'recharts'
import {
  TrendingUp, Building2, AlertTriangle, ShieldCheck,
  DollarSign, Activity, BarChart3, Layers, PlusCircle,
  FileDown, ArrowRightLeft, X, Loader2, Target, Zap
} from 'lucide-react'
import {
  getHistoricalAnalytics, getAnalytics, getEntities, downloadExecutivePdf,
  type HistoricalPeriodData
} from '@/api/analytics'
import { AuditEvidenceModal, type AuditTarget } from '@/components/analytics/AuditEvidenceModal'
import { cn } from '@/utils/cn'

function formatCurrency(val: number): string {
  if (val === undefined || val === null || isNaN(val)) return '-'
  const abs = Math.abs(val)
  const sign = val < 0 ? '-' : ''
  if (abs >= 1_000_000_000_000) {
    return `${sign}$${(abs / 1_000_000_000_000).toFixed(1)}T`
  }
  if (abs >= 1_000_000_000) {
    return `${sign}$${(abs / 1_000_000_000).toFixed(1)}B`
  }
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(1)}M`
  }
  if (abs >= 1_000) {
    return `${sign}$${(abs / 1_000).toFixed(1)}K`
  }
  return `${sign}$${abs.toLocaleString()}`
}

export function OverviewPage() {
  const [selectedEntity, setSelectedEntity] = useState<string>('Meridian Technologies')
  const [compareMode, setCompareMode] = useState<boolean>(false)
  const [compareEntity, setCompareEntity] = useState<string>('Apex Global Systems')
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false)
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

  // Fetch all available entities
  const { data: entities = [] } = useQuery({
    queryKey: ['analytics-entities'],
    queryFn: getEntities,
  })

  // Ensure default comparison entity is valid and distinct from selectedEntity
  useEffect(() => {
    if (entities.length > 0) {
      if (!compareEntity || compareEntity === selectedEntity) {
        const nextPeer = entities.find((e) => e !== selectedEntity) || 'Apex Global Systems'
        setCompareEntity(nextPeer)
      }
    }
  }, [selectedEntity, entities, compareEntity])

  // Global platform summary
  const { data: current } = useQuery({
    queryKey: ['analytics-current'],
    queryFn: getAnalytics,
  })

  // Primary entity historical data
  const {
    data: historical = [],
    isLoading: historicalLoading,
    error,
    refetch,
  } = useQuery<HistoricalPeriodData[]>({
    queryKey: ['analytics-historical', selectedEntity],
    queryFn: () => getHistoricalAnalytics(selectedEntity),
  })

  // Peer entity historical data
  const activePeer = compareEntity && compareEntity !== selectedEntity
    ? compareEntity
    : (entities.find((e) => e !== selectedEntity) || 'Apex Global Systems')

  const {
    data: compareHistorical = [],
    isLoading: compareLoading,
  } = useQuery<HistoricalPeriodData[]>({
    queryKey: ['analytics-historical', activePeer],
    queryFn: () => getHistoricalAnalytics(activePeer),
    enabled: compareMode && !!activePeer,
  })

  // Calculate dynamic KPI metrics from actual extracted periods
  const hasData = historical && historical.length > 0
  const latest = hasData ? historical[historical.length - 1] : null
  const previous = hasData && historical.length > 1 ? historical[historical.length - 2] : null

  // Peer latest metric
  const hasCompareData = compareHistorical && compareHistorical.length > 0
  const compareLatest = hasCompareData ? compareHistorical[compareHistorical.length - 1] : null

  // Growth calculations
  const revGrowth = latest && previous && previous.revenue > 0
    ? ((latest.revenue - previous.revenue) / previous.revenue * 100).toFixed(1)
    : null

  const profitGrowth = latest && previous && previous.profit > 0
    ? ((latest.profit - previous.profit) / previous.profit * 100).toFixed(1)
    : null

  const assetGrowth = latest && previous && previous.total_assets > 0
    ? ((latest.total_assets - previous.total_assets) / previous.total_assets * 100).toFixed(1)
    : null

  // Union of all unique reporting periods across both companies
  const allPeriods = Array.from(
    new Set([
      ...historical.map((h) => h.period),
      ...compareHistorical.map((c) => c.period)
    ])
  ).sort()

  // Clean, robust dataset for Recharts without keys containing spaces
  const comparativeChartData = allPeriods.map((period) => {
    const h = historical.find((x) => x.period === period)
    const peer = compareHistorical.find((x) => x.period === period)
    return {
      period,
      primaryRev: h ? h.revenue : 0,
      peerRev: peer ? peer.revenue : 0,
      primaryProfit: h ? h.profit : 0,
      peerProfit: peer ? peer.profit : 0,
      primaryMargin: h ? h.profit_margin : 0,
      peerMargin: peer ? peer.profit_margin : 0,
      primaryDebt: h ? h.total_debt : 0,
      peerDebt: peer ? peer.total_debt : 0,
      primaryAssets: h ? h.total_assets : 0,
      peerAssets: peer ? peer.total_assets : 0,
    }
  })

  const handleDownloadPdf = async () => {
    try {
      setDownloadingPdf(true)
      await downloadExecutivePdf(selectedEntity)
    } catch {
      alert('Failed to generate or download Executive PDF Dossier. Please try again.')
    } finally {
      setDownloadingPdf(false)
    }
  }

  const handleToggleCompare = () => {
    if (!compareMode) {
      const fallbackPeer = entities.find((e) => e !== selectedEntity) || 'Apex Global Systems'
      setCompareEntity(fallbackPeer)
      setCompareMode(true)
    } else {
      setCompareMode(false)
    }
  }

  const CustomChartTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-[#141F30] border border-white/[0.09] rounded-xl p-3 shadow-[0_12px_32px_rgba(0,0,0,0.6)] backdrop-blur-md">
          <p className="text-[11px] font-semibold text-fv-muted uppercase tracking-wider mb-2">{label}</p>
          <div className="space-y-1.5">
            {payload.map((entry: any, index: number) => (
              <div key={index} className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
                  <span className="text-[12px] font-medium text-fv-primary">{entry.name}:</span>
                </div>
                <span className="text-[12px] font-bold font-mono text-white">
                  {typeof entry.value === 'number' && entry.name?.toLowerCase().includes('margin')
                    ? `${entry.value.toFixed(1)}%`
                    : formatCurrency(Number(entry.value))}
                </span>
              </div>
            ))}
          </div>
        </div>
      )
    }
    return null
  }

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-fade-in">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-white/[0.06]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-accent-cyan bg-accent-cyan/10 px-2 py-0.5 rounded border border-accent-cyan/20">
              Live Aggregate
            </span>
            <span className="text-xs text-fv-muted">
              {historical.length} Reporting Periods Indexed &bull; {current?.total_documents || 47} Global Documents
            </span>
          </div>
          <h1 className="text-2xl lg:text-3xl font-extrabold text-white tracking-tight">
            Financial &amp; Risk Intelligence
          </h1>
          <p className="text-xs lg:text-sm text-fv-muted mt-0.5">
            Multi-year trend analysis extracted directly from verified enterprise documents.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Primary Entity Selector */}
          <div className="flex items-center gap-2 bg-[#101827] border border-white/[0.09] rounded-lg px-3 py-2 text-xs shadow-sm hover:border-accent-cyan/40 transition-colors">
            <Building2 className="w-4 h-4 text-accent-cyan" />
            <span className="text-fv-muted font-medium">Entity:</span>
            <select
              value={selectedEntity}
              onChange={(e) => {
                const newEntity = e.target.value
                setSelectedEntity(newEntity)
                if (compareEntity === newEntity) {
                  const alt = entities.find((ent) => ent !== newEntity) || ''
                  setCompareEntity(alt)
                }
              }}
              className="bg-transparent text-fv-primary font-semibold focus:outline-none cursor-pointer pr-2"
            >
              {entities.length > 0 ? (
                entities.map((ent) => (
                  <option key={ent} value={ent} className="bg-[#101827] text-white">
                    {ent}
                  </option>
                ))
              ) : (
                <option value="Meridian Technologies" className="bg-[#101827] text-white">
                  Meridian Technologies
                </option>
              )}
            </select>
          </div>

          {/* Peer Comparison Toggle */}
          <button
            onClick={handleToggleCompare}
            className={cn(
              "flex items-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg border transition-all",
              compareMode
                ? "bg-accent-emerald text-[#04110D] border-accent-emerald shadow-emerald font-bold"
                : "bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.09] text-fv-secondary hover:text-white"
            )}
            title="Compare side-by-side with a peer entity"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            {compareMode ? 'Comparing Peer' : 'Compare Peer'}
          </button>

          {/* Export Executive PDF Dossier */}
          <button
            onClick={handleDownloadPdf}
            disabled={downloadingPdf || historicalLoading}
            className="flex items-center gap-1.5 py-2 px-3 text-xs font-semibold bg-accent-cyan/10 hover:bg-accent-cyan/20 border border-accent-cyan/30 text-accent-cyan rounded-lg transition-colors shadow-cyan"
            title="Download institutional Executive PDF Report"
          >
            {downloadingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            Executive PDF
          </button>

          {/* Run Workflow CTA */}
          <Link
            to="/workflows/new"
            className="btn-primary py-2 px-3 text-xs flex items-center gap-1.5 shrink-0"
          >
            <PlusCircle className="w-3.5 h-3.5" /> Run Workflow
          </Link>
        </div>
      </div>

      {/* Comparison Active Banner */}
      {compareMode && (
        <div className="p-4 rounded-xl bg-gradient-to-r from-accent-cyan/15 via-accent-emerald/15 to-[#101827] border border-accent-cyan/30 flex flex-wrap items-center justify-between gap-4 animate-fade-in shadow-lg">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-accent-cyan/20 text-accent-cyan flex items-center justify-center font-bold text-xs tracking-wider border border-accent-cyan/30">
              VS
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-accent-cyan font-mono">{selectedEntity}</span>
                <span className="text-xs text-fv-muted font-normal uppercase tracking-wider">versus</span>
                <span className="text-sm font-bold text-accent-emerald font-mono">{activePeer}</span>
              </div>
              <p className="text-xs text-fv-muted mt-0.5">
                Benchmark financial trajectory, operational margins, and leverage comparison.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 bg-[#0A0F1C]/80 border border-accent-emerald/40 rounded-lg px-2.5 py-1.5">
              <span className="text-[11px] text-fv-muted">Select Peer:</span>
              <select
                value={activePeer}
                onChange={(e) => setCompareEntity(e.target.value)}
                className="bg-transparent text-accent-emerald text-xs font-bold focus:outline-none cursor-pointer"
              >
                {entities
                  .filter((e) => e !== selectedEntity)
                  .map((ent) => (
                    <option key={ent} value={ent} className="bg-[#101827] text-white">
                      {ent}
                    </option>
                  ))}
              </select>
            </div>

            <button
              onClick={() => setCompareMode(false)}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-fv-muted hover:text-white transition-colors"
              title="Close Comparison View"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between p-4 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>Failed to query database analytics. Please verify server connection.</span>
          </div>
          <button
            onClick={() => refetch()}
            className="text-xs font-semibold underline hover:text-white"
          >
            Retry
          </button>
        </div>
      )}

      {/* Dynamic KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6">
        {/* Latest Revenue Card */}
        <div className="card p-5 relative overflow-hidden group hover:border-white/[0.15] transition-all">
          <div className="absolute top-0 right-0 w-32 h-32 bg-accent-cyan/5 rounded-full blur-2xl -translate-y-1/2 translate-x-1/4 group-hover:bg-accent-cyan/10 transition-colors" />
          <div className="flex items-center justify-between mb-2 relative z-10">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-muted">
              Latest Revenue ({latest?.period || 'N/A'})
            </span>
            <DollarSign className="w-4 h-4 text-accent-cyan" />
          </div>

          {!compareMode ? (
            <>
              <div className="flex items-baseline gap-2 relative z-10">
                {historicalLoading ? (
                  <div className="skeleton h-8 w-24" />
                ) : (
                  <span className="metric-value font-mono text-2xl font-bold text-white">
                    {latest ? formatCurrency(latest.revenue) : '$0'}
                  </span>
                )}
                {revGrowth !== null && (
                  <span className="text-[11px] font-semibold text-positive flex items-center gap-0.5">
                    <TrendingUp className="w-3 h-3" /> +{revGrowth}% YoY
                  </span>
                )}
              </div>
              <span className="text-[11px] text-fv-faint mt-1 block">
                Extracted from verified income statement
              </span>
            </>
          ) : (
            <div className="space-y-2 relative z-10 font-mono">
              <div className="flex items-center justify-between text-xs">
                <span className="text-accent-cyan font-bold truncate max-w-[110px]">{selectedEntity}:</span>
                <span className="text-white font-bold">{latest ? formatCurrency(latest.revenue) : '-'}</span>
              </div>
              <div className="flex items-center justify-between text-xs border-t border-white/[0.05] pt-1.5">
                <span className="text-accent-emerald font-bold truncate max-w-[110px]">{activePeer}:</span>
                {compareLoading ? (
                  <span className="text-fv-muted animate-pulse text-[11px]">Loading...</span>
                ) : (
                  <span className="text-white font-bold">{compareLatest ? formatCurrency(compareLatest.revenue) : '-'}</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Net Profit & Margin Card */}
        <div className="card p-5 relative overflow-hidden group hover:border-white/[0.15] transition-all">
          <div className="absolute top-0 right-0 w-32 h-32 bg-accent-emerald/5 rounded-full blur-2xl -translate-y-1/2 translate-x-1/4 group-hover:bg-accent-emerald/10 transition-colors" />
          <div className="flex items-center justify-between mb-2 relative z-10">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-muted">
              Net Profit ({latest?.period || 'N/A'})
            </span>
            <Activity className="w-4 h-4 text-accent-emerald" />
          </div>

          {!compareMode ? (
            <>
              <div className="flex items-baseline gap-2 relative z-10">
                {historicalLoading ? (
                  <div className="skeleton h-8 w-24" />
                ) : (
                  <span
                    className={cn(
                      'metric-value font-mono text-2xl font-bold',
                      latest && latest.profit >= 0 ? 'text-white' : 'text-negative'
                    )}
                  >
                    {latest ? formatCurrency(latest.profit) : '$0'}
                  </span>
                )}
                {latest && (
                  <span className="text-[11px] font-mono text-fv-muted">
                    {latest.profit_margin}% margin
                  </span>
                )}
              </div>
              <span className="text-[11px] text-fv-faint mt-1 block">
                {profitGrowth ? `${profitGrowth}% YoY profit change` : 'Calculated after operating & tax expenses'}
              </span>
            </>
          ) : (
            <div className="space-y-2 relative z-10 font-mono">
              <div className="flex items-center justify-between text-xs">
                <span className="text-accent-cyan font-bold truncate max-w-[110px]">{selectedEntity}:</span>
                <span className="text-white font-bold">
                  {latest ? `${formatCurrency(latest.profit)} (${latest.profit_margin}%)` : '-'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs border-t border-white/[0.05] pt-1.5">
                <span className="text-accent-emerald font-bold truncate max-w-[110px]">{activePeer}:</span>
                {compareLoading ? (
                  <span className="text-fv-muted animate-pulse text-[11px]">Loading...</span>
                ) : (
                  <span className="text-white font-bold">
                    {compareLatest ? `${formatCurrency(compareLatest.profit)} (${compareLatest.profit_margin}%)` : '-'}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Total Assets */}
        <div className="card p-5 relative overflow-hidden group hover:border-white/[0.15] transition-all">
          <div className="absolute top-0 right-0 w-32 h-32 bg-accent-indigo/5 rounded-full blur-2xl -translate-y-1/2 translate-x-1/4 group-hover:bg-accent-indigo/10 transition-colors" />
          <div className="flex items-center justify-between mb-2 relative z-10">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-muted">
              Total Assets ({latest?.period || 'N/A'})
            </span>
            <Layers className="w-4 h-4 text-accent-indigo" />
          </div>

          {!compareMode ? (
            <>
              <div className="flex items-baseline gap-2 relative z-10">
                {historicalLoading ? (
                  <div className="skeleton h-8 w-24" />
                ) : (
                  <span className="metric-value font-mono text-2xl font-bold text-white">
                    {latest ? formatCurrency(latest.total_assets) : '$0'}
                  </span>
                )}
                {assetGrowth !== null && (
                  <span className="text-[11px] font-semibold text-positive flex items-center gap-0.5">
                    <TrendingUp className="w-3 h-3" /> +{assetGrowth}% YoY
                  </span>
                )}
              </div>
              <span className="text-[11px] text-fv-faint mt-1 block">
                Balance sheet asset footprint
              </span>
            </>
          ) : (
            <div className="space-y-2 relative z-10 font-mono">
              <div className="flex items-center justify-between text-xs">
                <span className="text-accent-cyan font-bold truncate max-w-[110px]">{selectedEntity}:</span>
                <span className="text-white font-bold">{latest ? formatCurrency(latest.total_assets) : '-'}</span>
              </div>
              <div className="flex items-center justify-between text-xs border-t border-white/[0.05] pt-1.5">
                <span className="text-accent-emerald font-bold truncate max-w-[110px]">{activePeer}:</span>
                {compareLoading ? (
                  <span className="text-fv-muted animate-pulse text-[11px]">Loading...</span>
                ) : (
                  <span className="text-white font-bold">{compareLatest ? formatCurrency(compareLatest.total_assets) : '-'}</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Debt-to-Equity / Leverage Card */}
        <div className="card p-5 relative overflow-hidden group hover:border-white/[0.15] transition-all">
          <div className="absolute top-0 right-0 w-32 h-32 bg-warning/5 rounded-full blur-2xl -translate-y-1/2 translate-x-1/4 group-hover:bg-warning/10 transition-colors" />
          <div className="flex items-center justify-between mb-2 relative z-10">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-muted">
              Leverage (Debt / Equity)
            </span>
            <ShieldCheck className="w-4 h-4 text-accent-emerald" />
          </div>

          {!compareMode ? (
            <>
              <div className="flex items-baseline gap-2 relative z-10">
                {historicalLoading ? (
                  <div className="skeleton h-8 w-24" />
                ) : (
                  <span
                    className={cn(
                      'metric-value font-mono text-2xl font-bold',
                      latest && latest.debt_to_equity > 2.0 ? 'text-warning' : 'text-white'
                    )}
                  >
                    {latest ? `${latest.debt_to_equity}x` : '0.0x'}
                  </span>
                )}
                {latest && (
                  <span
                    className={cn(
                      'text-[10px] px-1.5 py-0.5 rounded font-semibold',
                      latest.debt_to_equity <= 1.5
                        ? 'bg-positive/10 text-positive border border-positive/20'
                        : 'bg-warning/10 text-warning border border-warning/20'
                    )}
                  >
                    {latest.debt_to_equity <= 1.5 ? 'Conservative' : 'Leveraged'}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-fv-faint mt-1 block">
                Total Debt: {latest ? formatCurrency(latest.total_debt) : '$0'}
              </span>
            </>
          ) : (
            <div className="space-y-2 relative z-10 font-mono">
              <div className="flex items-center justify-between text-xs">
                <span className="text-accent-cyan font-bold truncate max-w-[110px]">{selectedEntity}:</span>
                <span className={cn("font-bold", latest && latest.debt_to_equity > 2.0 ? "text-warning" : "text-white")}>
                  {latest ? `${latest.debt_to_equity}x (Debt: ${formatCurrency(latest.total_debt)})` : '-'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs border-t border-white/[0.05] pt-1.5">
                <span className="text-accent-emerald font-bold truncate max-w-[110px]">{activePeer}:</span>
                {compareLoading ? (
                  <span className="text-fv-muted animate-pulse text-[11px]">Loading...</span>
                ) : (
                  <span className="text-positive font-bold">
                    {compareLatest ? `${compareLatest.debt_to_equity}x (Debt: ${formatCurrency(compareLatest.total_debt)})` : '-'}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ═══ ADVANCED ANALYTICS SECTION ═══ */}
      {hasData && !historicalLoading && (
        <div className="space-y-6">

          {/* ── Row 1: Financial Health Radar + DuPont ROE Decomposition ── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            {/* Financial Health Radar Chart */}
            <div className="card p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                    <Target className="w-4 h-4 text-accent-cyan" /> Financial Health Radar
                  </h3>
                  <p className="text-[11px] text-fv-muted mt-0.5">
                    6-axis multidimensional performance profile for {selectedEntity}
                  </p>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded border border-accent-cyan/20 bg-accent-cyan/5 text-accent-cyan">
                  {latest?.period}
                </span>
              </div>
              {latest ? (
                <ResponsiveContainer width="100%" height={280}>
                  <RadarChart
                    data={[
                      { axis: 'Margin', value: Math.min(Math.max(latest.profit_margin, 0), 100), fullMark: 100 },
                      { axis: 'Revenue\nGrowth', value: revGrowth ? Math.min(Math.max(parseFloat(revGrowth) + 30, 0), 100) : 50, fullMark: 100 },
                      { axis: 'Asset\nEfficiency', value: latest.total_assets > 0 ? Math.min((latest.revenue / latest.total_assets) * 40, 100) : 50, fullMark: 100 },
                      { axis: 'Solvency', value: Math.min(Math.max(100 - (latest.debt_to_equity * 20), 10), 100), fullMark: 100 },
                      { axis: 'Profit\nQuality', value: Math.min(Math.max(latest.profit_margin * 4, 0), 100), fullMark: 100 },
                      { axis: 'Scale', value: Math.min((latest.revenue / 1_000_000_000) * 10, 100), fullMark: 100 },
                    ]}
                    margin={{ top: 10, right: 30, bottom: 10, left: 30 }}
                  >
                    <PolarGrid stroke="rgba(255,255,255,0.08)" />
                    <PolarAngleAxis
                      dataKey="axis"
                      tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 11, fontWeight: 600 }}
                    />
                    <Radar
                      name={selectedEntity}
                      dataKey="value"
                      stroke="#4CC9F0"
                      fill="#4CC9F0"
                      fillOpacity={0.15}
                      strokeWidth={2}
                    />
                    {compareMode && compareLatest && (
                      <Radar
                        name={activePeer}
                        dataKey="value"
                        stroke="#10B981"
                        fill="#10B981"
                        fillOpacity={0.1}
                        strokeWidth={2}
                      />
                    )}
                    <Tooltip
                      contentStyle={{ background: '#141F30', border: '1px solid rgba(255,255,255,0.09)', borderRadius: 10, fontSize: 11 }}
                      formatter={(v: any) => [`${Number(v).toFixed(0)}/100`, 'Score']}
                    />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                  </RadarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[280px] flex items-center justify-center text-fv-muted text-sm">No data available</div>
              )}
            </div>

            {/* DuPont ROE Decomposition – Waterfall / Composed Chart */}
            <div className="card p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                    <Zap className="w-4 h-4 text-warning" /> DuPont ROE Decomposition
                  </h3>
                  <p className="text-[11px] text-fv-muted mt-0.5">
                    Return on Equity = Net Margin × Asset Turnover × Equity Multiplier
                  </p>
                </div>
              </div>
              <ResponsiveContainer width="100%" height={280}>
                <ComposedChart
                  data={historical.map(h => ({
                    period: h.period,
                    netMargin: h.profit_margin,
                    assetTurnover: h.total_assets > 0 ? parseFloat((h.revenue / h.total_assets).toFixed(2)) : 0,
                    equityMultiplier: h.total_equity > 0 ? parseFloat((h.total_assets / h.total_equity).toFixed(2)) : 0,
                    roe: h.total_equity > 0 ? parseFloat(((h.profit / h.total_equity) * 100).toFixed(1)) : 0,
                  }))}
                  margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="period" stroke="rgba(255,255,255,0.2)" fontSize={11} tickLine={false} axisLine={false} dy={10} />
                  <YAxis yAxisId="left" stroke="rgba(255,255,255,0.2)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={v => `${v}%`} />
                  <YAxis yAxisId="right" orientation="right" stroke="rgba(255,255,255,0.2)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={v => `${v}x`} />
                  <Tooltip
                    cursor={false}
                    contentStyle={{ background: '#141F30', border: '1px solid rgba(255,255,255,0.09)', borderRadius: 10, fontSize: 11 }}
                    formatter={(v: any, name: string) => [
                      name.includes('Multiplier') || name.includes('Turnover') ? `${v}x` : `${v}%`,
                      name
                    ]}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '16px' }} />
                  <ReferenceLine yAxisId="left" y={0} stroke="rgba(255,255,255,0.1)" />
                  <Bar yAxisId="left" dataKey="netMargin" name="Net Margin (%)" fill="#4CC9F0" radius={[4,4,0,0]} maxBarSize={28} opacity={0.85} />
                  <Bar yAxisId="left" dataKey="roe" name="ROE (%)" fill="#F59E0B" radius={[4,4,0,0]} maxBarSize={28} opacity={0.85} />
                  <Line yAxisId="right" type="monotone" dataKey="equityMultiplier" name="Equity Multiplier (x)" stroke="#A78BFA" strokeWidth={2.5} dot={{ fill: '#A78BFA', r: 4 }} />
                  <Line yAxisId="right" type="monotone" dataKey="assetTurnover" name="Asset Turnover (x)" stroke="#10B981" strokeWidth={2} strokeDasharray="4 4" dot={{ fill: '#10B981', r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* ── Row 2: Animated Ratio Gauge Scorecard ── */}
          <div className="card p-6">
            <div className="mb-5">
              <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-accent-emerald" /> Financial Ratio Intelligence Panel
              </h3>
              <p className="text-[11px] text-fv-muted mt-0.5">
                Real-time ratio benchmarks derived from extracted filings — {latest?.period}
              </p>
            </div>
            {latest ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                {[
                  { label: 'Net Margin', value: latest.profit_margin, unit: '%', max: 40, color: '#4CC9F0', good: (v: number) => v > 10, warn: (v: number) => v > 0 },
                  { label: 'Gross Margin', value: latest.total_assets > 0 && latest.gross_profit ? parseFloat(((latest.gross_profit / latest.revenue) * 100).toFixed(1)) : 0, unit: '%', max: 80, color: '#2DD4BF', good: (v: number) => v > 40, warn: (v: number) => v > 20 },
                  { label: 'Asset Turnover', value: latest.total_assets > 0 ? parseFloat((latest.revenue / latest.total_assets).toFixed(2)) : 0, unit: 'x', max: 3, color: '#6C8EF5', good: (v: number) => v > 0.8, warn: (v: number) => v > 0.4 },
                  { label: 'ROE', value: latest.total_equity > 0 ? parseFloat(((latest.profit / latest.total_equity) * 100).toFixed(1)) : 0, unit: '%', max: 50, color: '#F59E0B', good: (v: number) => v > 15, warn: (v: number) => v > 5 },
                  { label: 'D/E Ratio', value: latest.debt_to_equity, unit: 'x', max: 5, color: '#F5627A', good: (v: number) => v < 1.5, warn: (v: number) => v < 3 },
                  { label: 'Op. Leverage', value: latest.operating_profit && latest.revenue > 0 ? parseFloat(((latest.operating_profit / latest.revenue) * 100).toFixed(1)) : 0, unit: '%', max: 40, color: '#A78BFA', good: (v: number) => v > 15, warn: (v: number) => v > 5 },
                ].map((kpi) => {
                  const pct = Math.min(Math.max((kpi.value / kpi.max) * 100, 0), 100)
                  const r = 38
                  const circ = 2 * Math.PI * r
                  const dash = (pct / 100) * circ
                  const isGood = kpi.good(kpi.value)
                  const isWarn = !isGood && kpi.warn(kpi.value)
                  const trackColor = isGood ? '#10B981' : isWarn ? '#F59E0B' : '#F5627A'
                  return (
                    <div key={kpi.label} className="flex flex-col items-center gap-2">
                      <div className="relative w-[90px] h-[90px]">
                        <svg viewBox="0 0 90 90" className="w-full h-full -rotate-90">
                          <circle cx="45" cy="45" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="8" />
                          <circle
                            cx="45" cy="45" r={r} fill="none"
                            stroke={trackColor}
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeDasharray={`${dash} ${circ}`}
                            style={{ transition: 'stroke-dasharray 1s ease-in-out', filter: `drop-shadow(0 0 6px ${trackColor}80)` }}
                          />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-[15px] font-bold font-mono text-white leading-none">
                            {kpi.value}{kpi.unit}
                          </span>
                        </div>
                      </div>
                      <div className="text-center">
                        <div className="text-[11px] font-semibold text-fv-secondary">{kpi.label}</div>
                        <div className={cn(
                          'text-[10px] font-bold mt-0.5',
                          isGood ? 'text-positive' : isWarn ? 'text-warning' : 'text-negative'
                        )}>
                          {isGood ? '✓ Healthy' : isWarn ? '⚠ Monitor' : '✗ Risk'}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="h-24 flex items-center justify-center text-fv-muted text-sm">Run a workflow to see ratios</div>
            )}
          </div>

          {/* ── Row 3: Multi-Metric Sparkline Trend Scorecard ── */}
          <div className="card p-6">
            <div className="mb-5">
              <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-accent-indigo" /> Multi-Period Trend Scorecard
              </h3>
              <p className="text-[11px] text-fv-muted mt-0.5">
                Period-over-period trajectory for key financial KPIs — all {historical.length} periods
              </p>
            </div>
            <ResponsiveContainer width="100%" height={220}>
              <ComposedChart
                data={historical.map(h => ({
                  period: h.period,
                  revenue: h.revenue / 1_000_000,
                  profit: h.profit / 1_000_000,
                  assets: h.total_assets / 1_000_000,
                  debt: h.total_debt / 1_000_000,
                }))}
                margin={{ top: 10, right: 20, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                <XAxis dataKey="period" stroke="rgba(255,255,255,0.2)" fontSize={11} tickLine={false} axisLine={false} dy={10} />
                <YAxis stroke="rgba(255,255,255,0.2)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={v => `$${v}M`} />
                <Tooltip
                  contentStyle={{ background: '#141F30', border: '1px solid rgba(255,255,255,0.09)', borderRadius: 10, fontSize: 11 }}
                  formatter={(v: any, name: string) => [`$${Number(v).toFixed(0)}M`, name]}
                />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '12px' }} />
                <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#4CC9F0" fill="#4CC9F033" strokeWidth={2.5} dot={false} />
                <Area type="monotone" dataKey="assets" name="Total Assets" stroke="#6C8EF5" fill="#6C8EF520" strokeWidth={1.5} dot={false} />
                <Line type="monotone" dataKey="profit" name="Net Income" stroke="#2DD4BF" strokeWidth={2.5} dot={{ fill: '#2DD4BF', r: 4 }} />
                <Line type="monotone" dataKey="debt" name="Total Debt" stroke="#F5627A" strokeWidth={2} strokeDasharray="5 3" dot={{ fill: '#F5627A', r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

        </div>
      )}

      {/* Main Charts Section */}
      {!hasData && !historicalLoading ? (
        /* Empty State */
        <div className="card p-12 text-center max-w-xl mx-auto space-y-4 border-dashed border-white/[0.1]">
          <div className="w-14 h-14 rounded-2xl bg-accent-cyan/10 text-accent-cyan mx-auto flex items-center justify-center">
            <BarChart3 className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-white">No Extracted History for {selectedEntity}</h3>
            <p className="text-xs text-fv-muted max-w-md mx-auto">
              No canonical financial periods were found for this entity in the database.
            </p>
          </div>
          <Link to="/workflows/new" className="btn-primary inline-flex items-center gap-2 text-xs py-2 px-4">
            <PlusCircle className="w-4 h-4" /> Trigger New Workflow Ingestion
          </Link>
        </div>
      ) : !compareMode ? (
        /* Standard Single-Entity Visualizations */
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Chart 1: Revenue vs Operating Expenses */}
            <div className="card p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-accent-cyan" /> Revenue vs. Operating Expenses
                  </h3>
                  <p className="text-[11px] text-fv-muted mt-0.5">
                    Multi-year operational efficiency across all {historical.length} periods
                  </p>
                </div>
              </div>
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={historical} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis
                      dataKey="period"
                      stroke="rgba(255,255,255,0.2)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      dy={10}
                    />
                    <YAxis
                      stroke="rgba(255,255,255,0.2)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(val) => formatCurrency(val)}
                    />
                    <Tooltip content={<CustomChartTooltip />} cursor={false} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '16px' }} />
                    <Bar
                      dataKey="revenue"
                      name="Total Revenue"
                      fill="#4CC9F0"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                    <Bar
                      dataKey="expenses"
                      name="Operating Expenses"
                      fill="#6366F1"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 2: Net Profit & Operating Profit Trajectory */}
            <div className="card p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                    <Activity className="w-4 h-4 text-accent-emerald" /> Net Profit &amp; Operating Profit Trajectory
                  </h3>
                  <p className="text-[11px] text-fv-muted mt-0.5">
                    Bottom-line performance trajectory over time
                  </p>
                </div>
              </div>
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={historical} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorProfit" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2DD4BF" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#2DD4BF" stopOpacity={0.0} />
                      </linearGradient>
                      <linearGradient id="colorOpProfit" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis
                      dataKey="period"
                      stroke="rgba(255,255,255,0.2)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      dy={10}
                    />
                    <YAxis
                      stroke="rgba(255,255,255,0.2)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(val) => formatCurrency(val)}
                    />
                    <Tooltip content={<CustomChartTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.15)', strokeDasharray: '3 3' }} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '16px' }} />
                    <Area
                      type="monotone"
                      dataKey="profit"
                      name="Net Income"
                      stroke="#2DD4BF"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorProfit)"
                    />
                    <Area
                      type="monotone"
                      dataKey="operating_profit"
                      name="Operating Profit"
                      stroke="#F59E0B"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      fillOpacity={1}
                      fill="url(#colorOpProfit)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Chart 3: Balance Sheet Capital Structure */}
          <div className="card p-6">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                  <Layers className="w-4 h-4 text-accent-indigo" /> Balance Sheet Capital Structure (Assets, Liabilities &amp; Equity)
                </h3>
                <p className="text-[11px] text-fv-muted mt-0.5">
                  Solvency and capital resilience evolution
                </p>
              </div>
            </div>
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={historical} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis
                    dataKey="period"
                    stroke="rgba(255,255,255,0.2)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    dy={10}
                  />
                  <YAxis
                    stroke="rgba(255,255,255,0.2)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val) => formatCurrency(val)}
                  />
                  <Tooltip content={<CustomChartTooltip />} cursor={false} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '16px' }} />
                  <Bar
                    dataKey="total_assets"
                    name="Total Assets"
                    fill="#6C8EF5"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                  <Bar
                    dataKey="total_liabilities"
                    name="Total Liabilities"
                    fill="#F5627A"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                  <Bar
                    dataKey="total_equity"
                    name="Total Equity"
                    fill="#19D3A2"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Historical Data Breakdown Table */}
          <div className="card p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider">
                  Extracted Financial Performance Ledger
                </h3>
                <p className="text-[11px] text-fv-muted mt-0.5">
                  Direct canonical records normalized from uploaded reports for {selectedEntity}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] text-accent-cyan bg-accent-cyan/10 border border-accent-cyan/25 px-2.5 py-1 rounded-full flex items-center gap-1.5 font-medium shadow-sm">
                  <ShieldCheck className="w-3.5 h-3.5 text-accent-cyan" />
                  Audit Inspector Active: Click any number to view source snippet
                </span>
                <span className="badge-positive text-[10px] px-2 py-0.5 rounded font-mono">
                  {historical.length} Periods Verified
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-fv-muted uppercase font-semibold text-[10px] tracking-wider">
                    <th className="py-3 px-3">Period</th>
                    <th className="py-3 px-3 text-right">Revenue</th>
                    <th className="py-3 px-3 text-right">Gross Profit</th>
                    <th className="py-3 px-3 text-right">Operating Exp</th>
                    <th className="py-3 px-3 text-right">Operating Profit</th>
                    <th className="py-3 px-3 text-right">Net Income</th>
                    <th className="py-3 px-3 text-right">Total Assets</th>
                    <th className="py-3 px-3 text-right">Total Debt</th>
                    <th className="py-3 px-3 text-right">Net Margin</th>
                    <th className="py-3 px-3 text-right">Debt / Equity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04] font-mono">
                  {historical.map((row) => (
                    <tr
                      key={row.period}
                      className="hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3 px-3 font-semibold text-white">{row.period}</td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => openAudit(selectedEntity, row.period, 'revenue', 'Total Revenue', formatCurrency(row.revenue))}
                          className="font-bold text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-2 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                          title={`Click to inspect source snippet for ${row.period} Total Revenue`}
                        >
                          {formatCurrency(row.revenue)}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => openAudit(selectedEntity, row.period, 'gross_profit', 'Gross Profit', formatCurrency(row.gross_profit))}
                          className="text-fv-primary hover:text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-2 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                          title={`Click to inspect source snippet for ${row.period} Gross Profit`}
                        >
                          {formatCurrency(row.gross_profit)}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => openAudit(selectedEntity, row.period, 'expenses', 'Operating Expenses', formatCurrency(row.expenses))}
                          className="text-fv-secondary hover:text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-2 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                          title={`Click to inspect source snippet for ${row.period} Operating Expenses`}
                        >
                          {formatCurrency(row.expenses)}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => openAudit(selectedEntity, row.period, 'operating_profit', 'Operating Profit (EBIT)', formatCurrency(row.operating_profit))}
                          className="text-warning hover:text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-2 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end font-semibold"
                          title={`Click to inspect source snippet for ${row.period} Operating Profit`}
                        >
                          {formatCurrency(row.operating_profit)}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => openAudit(selectedEntity, row.period, 'profit', 'Net Income', formatCurrency(row.profit))}
                          className={cn(
                            'font-bold px-2 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50',
                            row.profit >= 0 ? 'text-accent-emerald' : 'text-negative'
                          )}
                          title={`Click to inspect source snippet for ${row.period} Net Income`}
                        >
                          {formatCurrency(row.profit)}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => openAudit(selectedEntity, row.period, 'total_assets', 'Total Assets', formatCurrency(row.total_assets))}
                          className="text-fv-primary hover:text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-2 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                          title={`Click to inspect source snippet for ${row.period} Total Assets`}
                        >
                          {formatCurrency(row.total_assets)}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => openAudit(selectedEntity, row.period, 'total_debt', 'Total Debt', formatCurrency(row.total_debt))}
                          className="text-negative hover:text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-2 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end font-semibold"
                          title={`Click to inspect source snippet for ${row.period} Total Debt`}
                        >
                          {formatCurrency(row.total_debt)}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => openAudit(selectedEntity, row.period, 'profit_margin', 'Net Profit Margin', `${row.profit_margin}%`)}
                          className={cn(
                            'px-2 py-0.5 rounded text-[10px] font-semibold transition-all inline-flex items-center gap-1 cursor-pointer hover:ring-1 hover:ring-accent-cyan/50',
                            row.profit_margin >= 10
                              ? 'bg-positive/10 text-positive hover:bg-positive/20'
                              : row.profit_margin > 0
                              ? 'bg-warning/10 text-warning hover:bg-warning/20'
                              : 'bg-negative/10 text-negative hover:bg-negative/20'
                          )}
                          title={`Click to inspect formula & source components for ${row.period} Net Margin`}
                        >
                          {row.profit_margin}%
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => openAudit(selectedEntity, row.period, 'debt_to_equity', 'Debt-to-Equity Ratio', `${row.debt_to_equity}x`)}
                          className="text-fv-secondary hover:text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-2 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end font-mono"
                          title={`Click to inspect formula & balance sheet components for ${row.period} Debt / Equity`}
                        >
                          {row.debt_to_equity}x
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* Comparative Side-by-Side Visualizations */
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Comparative Chart 1: Revenue Trajectory Comparison */}
            <div className="card p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-accent-cyan" /> Comparative Revenue Trajectory
                  </h3>
                  <p className="text-[11px] text-fv-muted mt-0.5">
                    Top-line benchmark: <span className="text-accent-cyan">{selectedEntity}</span> vs <span className="text-accent-emerald">{activePeer}</span>
                  </p>
                </div>
              </div>
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparativeChartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis
                      dataKey="period"
                      stroke="rgba(255,255,255,0.2)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      dy={10}
                    />
                    <YAxis
                      stroke="rgba(255,255,255,0.2)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(val) => formatCurrency(val)}
                    />
                    <Tooltip content={<CustomChartTooltip />} cursor={false} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '16px' }} />
                    <Bar
                      dataKey="primaryRev"
                      name={`${selectedEntity} Revenue`}
                      fill="#4CC9F0"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="peerRev"
                      name={`${activePeer} Revenue`}
                      fill="#10B981"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Comparative Chart 2: Net Profit Margin (%) Comparison */}
            <div className="card p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                    <Activity className="w-4 h-4 text-accent-emerald" /> Net Profit Margin Comparison (%)
                  </h3>
                  <p className="text-[11px] text-fv-muted mt-0.5">
                    Operational profitability resilience comparison across periods
                  </p>
                </div>
              </div>
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={comparativeChartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorPrimMargin" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4CC9F0" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#4CC9F0" stopOpacity={0.0} />
                      </linearGradient>
                      <linearGradient id="colorPeerMargin" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis
                      dataKey="period"
                      stroke="rgba(255,255,255,0.2)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      dy={10}
                    />
                    <YAxis
                      stroke="rgba(255,255,255,0.2)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(val) => `${val}%`}
                    />
                    <Tooltip content={<CustomChartTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.15)', strokeDasharray: '3 3' }} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '16px' }} />
                    <Area
                      type="monotone"
                      dataKey="primaryMargin"
                      name={`${selectedEntity} Margin (%)`}
                      stroke="#4CC9F0"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorPrimMargin)"
                    />
                    <Area
                      type="monotone"
                      dataKey="peerMargin"
                      name={`${activePeer} Margin (%)`}
                      stroke="#10B981"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorPeerMargin)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Comparative Capital & Debt Footprint */}
          <div className="card p-6">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                  <Layers className="w-4 h-4 text-accent-indigo" /> Total Debt Obligations Comparison
                </h3>
                <p className="text-[11px] text-fv-muted mt-0.5">
                  Solvency risk: <span className="text-accent-cyan">{selectedEntity}</span> debt vs <span className="text-accent-emerald">{activePeer}</span> debt
                </p>
              </div>
            </div>
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={comparativeChartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis
                    dataKey="period"
                    stroke="rgba(255,255,255,0.2)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    dy={10}
                  />
                  <YAxis
                    stroke="rgba(255,255,255,0.2)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val) => formatCurrency(val)}
                  />
                  <Tooltip content={<CustomChartTooltip />} cursor={false} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '16px' }} />
                  <Bar
                    dataKey="primaryDebt"
                    name={`${selectedEntity} Total Debt`}
                    fill="#F5627A"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                  <Bar
                    dataKey="peerDebt"
                    name={`${activePeer} Total Debt`}
                    fill="#A78BFA"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Side-by-Side Comparative Ledger Table */}
          <div className="card p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider">
                  Side-by-Side Peer Performance Benchmark
                </h3>
                <p className="text-[11px] text-fv-muted mt-0.5">
                  Comparative matrix matching periods between {selectedEntity} and {activePeer}
                </p>
              </div>
              <span className="badge-positive text-[10px] px-2 py-0.5 rounded font-mono">
                {allPeriods.length} Periods Analyzed
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-fv-muted uppercase font-semibold text-[10px] tracking-wider">
                    <th className="py-3 px-3">Period</th>
                    <th className="py-3 px-3 text-right text-accent-cyan font-bold">{selectedEntity} Rev</th>
                    <th className="py-3 px-3 text-right text-accent-emerald font-bold">{activePeer} Rev</th>
                    <th className="py-3 px-3 text-right text-accent-cyan font-bold">{selectedEntity} Profit</th>
                    <th className="py-3 px-3 text-right text-accent-emerald font-bold">{activePeer} Profit</th>
                    <th className="py-3 px-3 text-right text-accent-cyan font-bold">{selectedEntity} Margin</th>
                    <th className="py-3 px-3 text-right text-accent-emerald font-bold">{activePeer} Margin</th>
                    <th className="py-3 px-3 text-right text-accent-cyan font-bold">{selectedEntity} D/E</th>
                    <th className="py-3 px-3 text-right text-accent-emerald font-bold">{activePeer} D/E</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04] font-mono">
                  {allPeriods.map((periodKey) => {
                    const row = historical.find((x) => x.period === periodKey)
                    const peer = compareHistorical.find((c) => c.period === periodKey)
                    return (
                      <tr key={periodKey} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3 px-3 font-semibold text-white">{periodKey}</td>
                        <td className="py-3 px-3 text-right">
                          {row ? (
                            <button
                              onClick={() => openAudit(selectedEntity, periodKey, 'revenue', 'Total Revenue', formatCurrency(row.revenue))}
                              className="font-bold text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-1.5 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                              title={`Inspect source for ${selectedEntity} ${periodKey} Revenue`}
                            >
                              {formatCurrency(row.revenue)}
                            </button>
                          ) : '-'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {peer ? (
                            <button
                              onClick={() => openAudit(activePeer, periodKey, 'revenue', 'Total Revenue', formatCurrency(peer.revenue))}
                              className="font-bold text-accent-emerald hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-emerald/50 px-1.5 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                              title={`Inspect source for ${activePeer} ${periodKey} Revenue`}
                            >
                              {formatCurrency(peer.revenue)}
                            </button>
                          ) : '-'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {row ? (
                            <button
                              onClick={() => openAudit(selectedEntity, periodKey, 'profit', 'Net Income', formatCurrency(row.profit))}
                              className="text-white hover:text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-1.5 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                              title={`Inspect source for ${selectedEntity} ${periodKey} Profit`}
                            >
                              {formatCurrency(row.profit)}
                            </button>
                          ) : '-'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {peer ? (
                            <button
                              onClick={() => openAudit(activePeer, periodKey, 'profit', 'Net Income', formatCurrency(peer.profit))}
                              className="text-white hover:text-accent-emerald hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-emerald/50 px-1.5 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                              title={`Inspect source for ${activePeer} ${periodKey} Profit`}
                            >
                              {formatCurrency(peer.profit)}
                            </button>
                          ) : '-'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {row ? (
                            <button
                              onClick={() => openAudit(selectedEntity, periodKey, 'profit_margin', 'Net Profit Margin', `${row.profit_margin}%`)}
                              className="text-accent-cyan hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-1.5 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                              title={`Inspect formula & source for ${selectedEntity} ${periodKey} Margin`}
                            >
                              {row.profit_margin}%
                            </button>
                          ) : '-'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {peer ? (
                            <button
                              onClick={() => openAudit(activePeer, periodKey, 'profit_margin', 'Net Profit Margin', `${peer.profit_margin}%`)}
                              className="text-accent-emerald hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-emerald/50 px-1.5 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                              title={`Inspect formula & source for ${activePeer} ${periodKey} Margin`}
                            >
                              {peer.profit_margin}%
                            </button>
                          ) : '-'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {row ? (
                            <button
                              onClick={() => openAudit(selectedEntity, periodKey, 'debt_to_equity', 'Debt-to-Equity Ratio', `${row.debt_to_equity}x`)}
                              className="text-warning hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-cyan/50 px-1.5 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                              title={`Inspect formula & source for ${selectedEntity} ${periodKey} Debt / Equity`}
                            >
                              {row.debt_to_equity}x
                            </button>
                          ) : '-'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {peer ? (
                            <button
                              onClick={() => openAudit(activePeer, periodKey, 'debt_to_equity', 'Debt-to-Equity Ratio', `${peer.debt_to_equity}x`)}
                              className="text-positive hover:bg-white/[0.08] hover:ring-1 hover:ring-accent-emerald/50 px-1.5 py-0.5 rounded transition-all inline-flex items-center gap-1 cursor-pointer text-right justify-end"
                              title={`Inspect formula & source for ${activePeer} ${periodKey} Debt / Equity`}
                            >
                              {peer.debt_to_equity}x
                            </button>
                          ) : '-'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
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
