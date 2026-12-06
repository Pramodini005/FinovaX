import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, XCircle, AlertCircle, Shield, Calendar, ShieldCheck } from 'lucide-react'
import { getPendingApprovals, approveFinding } from '@/api/workflows'
import { formatDate, extractApiError } from '@/utils/format'
import { severityClass, severityLabel } from '@/utils/severity'
import { cn } from '@/utils/cn'

export function ApprovalsPage() {
  const queryClient = useQueryClient()
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null)
  
  const showToast = (type: 'success' | 'error', msg: string) => {
    setToast({ type, msg })
    setTimeout(() => setToast(null), 4000)
  }

  const { data: findings, isLoading, error } = useQuery({
    queryKey: ['approvals'],
    queryFn: getPendingApprovals,
  })

  const mutation = useMutation({
    mutationFn: ({ id, approved, feedback }: { id: string; approved: boolean; feedback?: string }) =>
      approveFinding(id, approved, feedback),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['approvals'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      showToast('success', variables.approved ? 'Finding approved and integrated.' : 'Finding rejected and discarded.')
    },
    onError: (err) => showToast('error', extractApiError(err)),
  })

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto space-y-6">
      {toast && (
        <div
          className={cn(
            'fixed top-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-lg shadow-elevated text-sm font-medium animate-slide-right',
            toast.type === 'success'
              ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
              : 'bg-negative/10 border border-negative/20 text-negative'
          )}
        >
          {toast.type === 'success' ? <CheckCircle2 className="w-[18px] h-[18px]" /> : <AlertCircle className="w-[18px] h-[18px]" />}
          {toast.msg}
        </div>
      )}

      <div className="page-header animate-fade-in mb-8">
        <div>
          <h2 className="page-title">Approval Center</h2>
          <p className="page-subtitle">Review AI-generated findings before integration into the master intelligence graph.</p>
        </div>
        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-white/[0.05]">
          <Shield className="w-4 h-4 text-accent-emerald" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-fv-primary">Human-in-the-Loop</span>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="skeleton h-48 w-full" />
          ))}
        </div>
      ) : error ? (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm">
          <AlertCircle className="w-5 h-5" />
          System error: Unable to retrieve approval queue.
        </div>
      ) : findings?.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-center rounded-xl border border-dashed border-white/10 bg-surface/30">
          <div className="w-16 h-16 rounded-2xl bg-surface border border-white/5 flex items-center justify-center mb-5 shadow-sm">
            <ShieldCheck className="w-8 h-8 text-emerald-400" />
          </div>
          <p className="text-[15px] font-medium text-fv-primary">Queue is Empty</p>
          <p className="text-[13px] text-fv-muted mt-1 max-w-sm leading-relaxed">
            All intelligence findings have been reviewed. Awaiting new pipeline executions.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 animate-fade-up delay-100">
          {findings?.map((finding) => (
            <div key={finding.id} className="card overflow-hidden">
              <div className="px-6 py-4 border-b border-white/[0.05] bg-surface/80 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3 mb-1">
                    <span className={cn('badge uppercase px-2 py-0.5 text-[10px]', severityClass[finding.severity])}>
                      {severityLabel[finding.severity]} Risk
                    </span>
                    <span className="text-[11px] font-mono text-fv-muted flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> {formatDate(finding.created_at)}
                    </span>
                  </div>
                  <h3 className="text-[15px] font-bold text-fv-primary tracking-tight mt-2">{finding.title}</h3>
                </div>
                {/* Simulated AI Confidence Score */}
                <div className="flex flex-col items-end shrink-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-faint mb-1">Confidence</span>
                  <div className="flex items-center gap-1.5">
                    <div className="w-16 h-1.5 bg-white/[0.05] rounded-full overflow-hidden">
                      <div className="h-full bg-accent-cyan w-[88%]" />
                    </div>
                    <span className="text-[11px] font-mono font-bold text-accent-cyan">88%</span>
                  </div>
                </div>
              </div>
              
              <div className="p-6">
                <p className="text-[13px] text-fv-secondary leading-relaxed whitespace-pre-wrap mb-6">
                  {finding.description}
                </p>
                
                {finding.citations && finding.citations.length > 0 && (
                  <div className="mb-6">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-faint block mb-2">Sourced From</span>
                    <div className="flex flex-wrap gap-2">
                      {finding.citations.map((cite: string) => (
                        <span key={cite} className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.03] text-fv-secondary border border-white/[0.05]">
                          {cite}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-5 border-t border-white/[0.05]">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-fv-muted uppercase tracking-wider font-semibold">Workflow ID:</span>
                    <span className="text-[11px] font-mono text-fv-faint">{finding.workflow_id.substring(0,8)}</span>
                  </div>
                  
                  <div className="flex gap-3">
                    <button
                      onClick={() => mutation.mutate({ id: finding.id, approved: false, feedback: 'Rejected during manual review.' })}
                      disabled={mutation.isPending}
                      className="btn-danger py-2"
                    >
                      <XCircle className="w-4 h-4" /> Reject
                    </button>
                    <button
                      onClick={() => mutation.mutate({ id: finding.id, approved: true })}
                      disabled={mutation.isPending}
                      className="btn-primary py-2"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Approve & Integrate
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
