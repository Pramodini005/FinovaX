import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BarChart2, FileText, GitBranch, CheckSquare, ArrowRight, Shield, Activity, Fingerprint } from 'lucide-react'
import { getAnalytics } from '@/api/analytics'
import { listDocuments } from '@/api/documents'
import { useAuthStore } from '@/store/authStore'
import { formatShortDate } from '@/utils/format'
import { statusClass, statusLabel } from '@/utils/severity'
import { cn } from '@/utils/cn'

function MetricCard({
  label,
  value,
  icon: Icon,
  trend,
  delay
}: {
  label: string
  value: number | undefined
  icon: React.ElementType
  trend?: { value: string, positive: boolean }
  delay: string
}) {
  return (
    <div className={cn('card p-5 group hover:border-white/10 transition-colors animate-fade-up', delay)}>
      <div className="flex items-start justify-between">
        <div>
          <p className="metric-label mb-2">{label}</p>
          {value === undefined ? (
            <div className="skeleton h-8 w-16" />
          ) : (
            <p className="metric-value">{value}</p>
          )}
          {trend && (
            <div className="flex items-center gap-1.5 mt-2">
              <span className={trend.positive ? 'metric-delta-pos' : 'metric-delta-neg'}>
                {trend.positive ? '↑' : '↓'} {trend.value}
              </span>
              <span className="text-[10px] text-fv-faint uppercase">vs last month</span>
            </div>
          )}
        </div>
        <div className="p-2.5 rounded-lg bg-surface border border-white/[0.04] group-hover:border-white/[0.08] transition-colors">
          <Icon className="w-5 h-5 text-accent-cyan" />
        </div>
      </div>
    </div>
  )
}

export function DashboardPage() {
  const user = useAuthStore((s) => s.user)

  const { data: analytics, error: analyticsError } = useQuery({
    queryKey: ['analytics'],
    queryFn: getAnalytics,
    refetchInterval: 30_000,
  })

  const { data: docsData, isLoading: docsLoading } = useQuery({
    queryKey: ['documents'],
    queryFn: listDocuments,
  })

  const recentDocs = docsData?.documents.slice(0, 5) ?? []

  return (
    <div className="p-6 lg:p-8 space-y-8 max-w-7xl mx-auto">
      {/* Editorial Header */}
      <div className="page-header animate-fade-in">
        <div>
          <h2 className="page-title">
            Financial Intelligence Dashboard
          </h2>
          <p className="page-subtitle">
            Welcome back, {user?.full_name ? user.full_name.split(' ')[0] : user?.username || 'Analyst'}. Here is your enterprise overview.
          </p>
        </div>
        <div className="flex items-center gap-3 px-4 py-2 bg-surface border border-white/[0.05] rounded-lg">
          <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
          <span className="text-xs font-semibold uppercase tracking-wider text-fv-primary">Live Connection</span>
        </div>
      </div>

      {analyticsError && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm animate-fade-in">
          <Shield className="w-4 h-4 shrink-0" />
          System error: Failed to retrieve intelligence metrics. Please verify backend connection.
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6">
        <MetricCard
          label="Total Workflows"
          value={analytics?.total_workflows}
          icon={GitBranch}
          trend={{ value: '12%', positive: true }}
          delay="delay-100"
        />
        <MetricCard
          label="Indexed Documents"
          value={analytics?.total_documents}
          icon={FileText}
          trend={{ value: '8%', positive: true }}
          delay="delay-150"
        />
        <MetricCard
          label="Extracted Findings"
          value={analytics?.total_findings}
          icon={BarChart2}
          delay="delay-200"
        />
        <MetricCard
          label="Pending Approvals"
          value={analytics?.pending_approvals}
          icon={CheckSquare}
          trend={analytics?.pending_approvals ? { value: 'Action needed', positive: false } : undefined}
          delay="delay-300"
        />
      </div>

      <div className="grid lg:grid-cols-3 gap-6 lg:gap-8">
        {/* Document Ingestion Stream */}
        <div className="card p-6 lg:col-span-2 animate-fade-up delay-400">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-sm font-semibold text-fv-primary uppercase tracking-wider">Ingestion Stream</h3>
              <p className="text-xs text-fv-muted mt-1">Recently processed financial documents</p>
            </div>
            <Link to="/documents" className="btn-ghost text-xs">
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          {docsLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="skeleton h-14 w-full" />
              ))}
            </div>
          ) : recentDocs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center bg-surface/50 rounded-xl border border-dashed border-white/10">
              <div className="w-12 h-12 rounded-xl bg-surface border border-white/5 flex items-center justify-center mb-4">
                <FileText className="w-5 h-5 text-fv-faint" />
              </div>
              <p className="text-sm font-medium text-fv-secondary">No documents ingested</p>
              <Link to="/documents" className="mt-4 btn-primary text-xs">
                Upload Data
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              {recentDocs.map((doc) => (
                <div key={doc.id} className="flex items-center justify-between p-3 rounded-lg hover:bg-white/[0.03] border border-transparent hover:border-white/[0.04] transition-colors group cursor-default">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-surface border border-white/[0.05] flex items-center justify-center shrink-0 shadow-sm group-hover:border-white/10 transition-colors">
                      <FileText className="w-4 h-4 text-accent-cyan" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-fv-primary truncate leading-tight mb-1">{doc.original_filename}</p>
                      <div className="flex items-center gap-2 text-[11px] text-fv-muted font-mono">
                        <span>{formatShortDate(doc.created_at)}</span>
                        <span className="w-1 h-1 rounded-full bg-white/10" />
                        <span>{(doc.file_size / 1024 / 1024).toFixed(2)} MB</span>
                      </div>
                    </div>
                  </div>
                  <span className={cn('ml-4', statusClass[doc.status])}>
                    {statusLabel[doc.status]}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Action Center */}
        <div className="flex flex-col gap-6 animate-fade-up delay-500">
          <div className="card p-6 flex-1 bg-[linear-gradient(145deg,rgba(16,24,39,1)_0%,rgba(8,13,24,1)_100%)]">
            <h3 className="text-sm font-semibold text-fv-primary uppercase tracking-wider mb-5">Command Center</h3>
            <div className="space-y-3">
              {[
                { to: '/documents', icon: FileText, label: 'Ingest Documents', desc: 'Process PDFs & Excel data' },
                { to: '/workflows/new', icon: GitBranch, label: 'Run Analysis', desc: 'Launch multi-agent pipeline' },
                { to: '/chat', icon: Fingerprint, label: 'Ask Intelligence', desc: 'RAG-powered chat' },
                { to: '/approvals', icon: Shield, label: 'Review Queue', desc: 'Approve pending findings' },
              ].map(({ to, icon: Icon, label, desc }) => (
                <Link key={to} to={to} className="flex items-start gap-4 p-3 rounded-xl hover:bg-white/[0.04] border border-transparent hover:border-white/[0.06] transition-all group">
                  <div className="w-9 h-9 rounded-lg bg-surface border border-white/[0.05] flex items-center justify-center shrink-0 group-hover:border-accent-emerald/30 group-hover:bg-accent-emerald/10 transition-colors">
                    <Icon className="w-[18px] h-[18px] text-fv-secondary group-hover:text-accent-emerald transition-colors" />
                  </div>
                  <div>
                    <p className="text-[13px] font-semibold text-fv-primary mb-0.5">{label}</p>
                    <p className="text-[11px] text-fv-muted">{desc}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
          
          {/* System Status Mini-panel */}
          <div className="card p-5 border-l-2 border-l-accent-cyan">
            <div className="flex items-center gap-3 mb-2">
              <Activity className="w-4 h-4 text-accent-cyan" />
              <h4 className="text-xs font-semibold text-fv-primary uppercase">Engine Status</h4>
            </div>
            <p className="text-[11px] text-fv-muted leading-relaxed">
              Extraction engine operational. RAG pipeline active. All backend agents are currently standing by.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
