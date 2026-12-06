import { useState, useEffect } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Loader2, AlertCircle, CheckCircle2,
  Building2, Calendar, Database, Play
} from 'lucide-react'
import { listDocuments } from '@/api/documents'
import { startWorkflow, previewWorkflowData } from '@/api/workflows'
import { extractApiError } from '@/utils/format'
import { cn } from '@/utils/cn'

const schema = z.object({
  query: z.string().min(10, 'Query must be at least 10 characters'),
  entity_name: z.string().min(1, 'Entity name required'),
  period_labels: z.string().min(1, 'At least one period required (e.g. FY2024)'),
  document_ids: z.array(z.string()).min(1, 'Select at least one document'),
})
type FormData = z.infer<typeof schema>

export function WorkflowPage() {
  const navigate = useNavigate()
  const [apiError, setApiError] = useState<string | null>(null)

  const { data: docsData, isLoading: docsLoading } = useQuery({
    queryKey: ['documents'],
    queryFn: listDocuments,
  })

  const completedDocs = docsData?.documents.filter((d) => d.status === 'completed') ?? []

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      query: 'Perform a comprehensive financial health and risk analysis for the selected entity.',
      entity_name: '',
      period_labels: '',
      document_ids: [],
    },
  })

  const selectedDocIds = watch('document_ids')

  const {
    data: previewData,
    isLoading: previewLoading,
  } = useQuery({
    queryKey: ['workflow-preview', selectedDocIds],
    queryFn: () => previewWorkflowData(selectedDocIds),
    enabled: selectedDocIds.length > 0,
    staleTime: 5000,
  })

  useEffect(() => {
    if (previewData) {
      const detectedEntity = previewData.entity_name
      if (detectedEntity && detectedEntity !== 'Unknown Entity') {
        setValue('entity_name', detectedEntity, { shouldValidate: true })
      } else {
        setValue('entity_name', '', { shouldValidate: false })
      }
      const periods = Object.keys(previewData.periods)
      if (periods.length > 0) {
        setValue('period_labels', periods.join(', '), { shouldValidate: true })
      }
    }
  }, [previewData, setValue])

  const mutation = useMutation({
    mutationFn: startWorkflow,
    onSuccess: (workflow) => {
      navigate(`/workflows/${workflow.id}`)
    },
    onError: (err) => setApiError(extractApiError(err)),
  })

  const onSubmit = async (data: FormData) => {
    setApiError(null)
    mutation.mutate({
      query: data.query,
      entity_name: data.entity_name,
      period_labels: data.period_labels.split(',').map((p) => p.trim()).filter(Boolean),
      document_ids: data.document_ids,
    })
  }

  const totalPreviewRecords = previewData
    ? Object.values(previewData.periods).reduce((acc, p) => acc + p.record_count, 0)
    : 0

  const combinedFields: Record<string, number> = {}
  if (previewData) {
    Object.values(previewData.periods).forEach((p) => {
      Object.entries(p.fields).forEach(([k, v]) => {
        if (combinedFields[k] === undefined) {
          combinedFields[k] = v
        }
      })
    })
  }

  const formatFieldValue = (val: number) => {
    if (Math.abs(val) >= 1_000_000) {
      return `$${(val / 1_000_000).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}M`
    }
    return `$${val.toLocaleString()}`
  }

  const isReady = Boolean(previewData?.ready && totalPreviewRecords > 0)

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto space-y-6">
      <div className="page-header animate-fade-in mb-8">
        <div>
          <h2 className="page-title">Analysis Workflows</h2>
          <p className="page-subtitle">Configure and launch multi-agent financial intelligence pipelines.</p>
        </div>
      </div>

      <div className="card-elevated p-1 animate-fade-up delay-100">
        <div className="p-6 lg:p-8 bg-surface rounded-[9px]">
          {apiError && (
            <div className="flex items-center gap-2 mb-6 p-4 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm">
              <AlertCircle className="w-[18px] h-[18px] shrink-0" />
              <span>{apiError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
            {/* Step 1: Query */}
            <div className="space-y-3">
              <div className="flex items-center gap-3 border-b border-white/[0.05] pb-3 mb-4">
                <div className="w-6 h-6 rounded bg-white/5 flex items-center justify-center text-[11px] font-bold text-fv-muted border border-white/10">1</div>
                <h3 className="text-sm font-semibold text-fv-primary uppercase tracking-wider">Analysis Directive</h3>
              </div>
              <textarea
                {...register('query')}
                rows={2}
                placeholder="e.g. Perform a comprehensive financial health and risk analysis for Meridian Technologies FY2024"
                className="fv-input resize-none min-h-[80px]"
              />
              {errors.query && <p className="text-negative text-xs font-medium">{errors.query.message}</p>}
            </div>

            {/* Step 2: Documents */}
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-white/[0.05] pb-3 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded bg-white/5 flex items-center justify-center text-[11px] font-bold text-fv-muted border border-white/10">2</div>
                  <h3 className="text-sm font-semibold text-fv-primary uppercase tracking-wider">Source Material</h3>
                </div>
                {completedDocs.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setValue('document_ids', completedDocs.map((d) => d.id), { shouldValidate: true })}
                      className="text-xs text-accent-cyan hover:underline font-medium"
                    >
                      Select All
                    </button>
                    <span className="text-fv-muted text-xs">•</span>
                    <button
                      type="button"
                      onClick={() => setValue('document_ids', [], { shouldValidate: true })}
                      className="text-xs text-fv-muted hover:text-fv-primary transition-colors font-medium"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
              
              {docsLoading ? (
                <div className="skeleton h-32 w-full" />
              ) : completedDocs.length === 0 ? (
                <div className="p-5 rounded-xl bg-surface border border-dashed border-white/10 flex flex-col items-center justify-center text-center">
                  <Database className="w-8 h-8 text-fv-faint mb-3" />
                  <p className="text-sm font-medium text-fv-secondary">No indexed documents available</p>
                  <p className="text-xs text-fv-muted mt-1">Ingest financial data in the Documents vault first.</p>
                </div>
              ) : (
                <Controller
                  control={control}
                  name="document_ids"
                  render={({ field }) => (
                    <div className="grid sm:grid-cols-2 gap-3 max-h-[280px] overflow-y-auto pr-2">
                      {completedDocs.map((doc) => {
                        const selected = field.value.includes(doc.id)
                        const handleToggle = () => {
                          const next = selected
                            ? field.value.filter((id) => id !== doc.id)
                            : [...field.value, doc.id]
                          field.onChange(next)
                        }
                        return (
                          <div
                            key={doc.id}
                            role="button"
                            tabIndex={0}
                            onClick={handleToggle}
                            onKeyDown={(e) => {
                              if (e.key === ' ' || e.key === 'Enter') {
                                e.preventDefault()
                                handleToggle()
                              }
                            }}
                            className={cn(
                              'flex flex-col gap-2 p-3.5 rounded-xl border cursor-pointer transition-all duration-200 relative overflow-hidden group select-none',
                              selected
                                ? 'border-accent-emerald/50 bg-accent-emerald/5 shadow-[0_0_15px_rgba(25,211,162,0.05)]'
                                : 'border-white/[0.05] bg-surface hover:border-accent-cyan/30'
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={handleToggle}
                              className="sr-only"
                              aria-label={`Select ${doc.original_filename}`}
                            />
                            <div className="flex items-start gap-3">
                              <div className={cn(
                                "mt-0.5 w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0",
                                selected ? "bg-accent-emerald border-accent-emerald" : "border-fv-muted group-hover:border-accent-cyan"
                              )}>
                                {selected && <CheckCircle2 className="w-3 h-3 text-[#04110D]" />}
                              </div>
                              <div className="flex-1 min-w-0">
                                <span className={cn("text-[13px] font-medium truncate block mb-1", selected ? "text-accent-emerald" : "text-fv-primary")}>
                                  {doc.original_filename}
                                </span>
                                <div className="flex items-center gap-2 text-[10px] text-fv-muted uppercase tracking-wider font-semibold">
                                  <span>{doc.document_type}</span>
                                  <span className="w-1 h-1 rounded-full bg-white/10" />
                                  <span>{doc.entity_name || 'Unknown Entity'}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                />
              )}
              {errors.document_ids && (
                <p className="text-negative text-xs font-medium">{errors.document_ids.message}</p>
              )}
            </div>

            {/* Step 3: Parameters */}
            <div className="space-y-3">
              <div className="flex items-center gap-3 border-b border-white/[0.05] pb-3 mb-4">
                <div className="w-6 h-6 rounded bg-white/5 flex items-center justify-center text-[11px] font-bold text-fv-muted border border-white/10">3</div>
                <h3 className="text-sm font-semibold text-fv-primary uppercase tracking-wider">Target Scope</h3>
              </div>
              
              <div className="grid sm:grid-cols-2 gap-5">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-2 flex items-center gap-1.5">
                    <Building2 className="w-[14px] h-[14px] text-fv-secondary" />
                    Entity Profile
                  </label>
                  <input
                    {...register('entity_name')}
                    type="text"
                    placeholder={selectedDocIds.length > 0 ? 'e.g. Meridian Corp' : 'Pending document selection'}
                    className="fv-input font-medium"
                    disabled={selectedDocIds.length === 0}
                  />
                  {selectedDocIds.length > 0 && (!watch('entity_name') || watch('entity_name') === 'Unknown Entity') && (
                    <p className="text-warning text-[11px] mt-1.5 font-medium flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> Entity unresolved. Manual entry required.
                    </p>
                  )}
                  {errors.entity_name && (
                    <p className="text-negative text-xs font-medium mt-1.5">{errors.entity_name.message}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-2 flex items-center gap-1.5">
                    <Calendar className="w-[14px] h-[14px] text-fv-secondary" />
                    Fiscal Periods
                  </label>
                  <input
                    {...register('period_labels')}
                    type="text"
                    placeholder={selectedDocIds.length > 0 ? 'e.g. FY2023, FY2024' : 'Pending document selection'}
                    className="fv-input"
                    disabled={selectedDocIds.length === 0}
                  />
                  {errors.period_labels && (
                    <p className="text-negative text-xs font-medium mt-1.5">{errors.period_labels.message}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Financial Data Preview & Readiness */}
            <div className={cn(
              "rounded-xl border transition-all duration-300 overflow-hidden",
              selectedDocIds.length > 0 ? "border-white/10 bg-elevated opacity-100 h-auto" : "border-transparent h-0 opacity-0"
            )}>
              {selectedDocIds.length > 0 && (
                <div className="p-5">
                  <div className="flex items-center justify-between gap-4 mb-4">
                    <div className="flex items-center gap-2">
                      <Database className="w-4 h-4 text-accent-cyan" />
                      <span className="text-[11px] font-bold uppercase tracking-widest text-fv-primary">
                        Data Integrity Check
                      </span>
                    </div>

                    {previewLoading ? (
                      <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-fv-secondary">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Verifying
                      </span>
                    ) : isReady ? (
                      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-positive bg-positive/10 border border-positive/20 px-2.5 py-1 rounded">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-warning bg-warning/10 border border-warning/20 px-2.5 py-1 rounded">
                        <AlertCircle className="w-3.5 h-3.5" /> Insufficient Data
                      </span>
                    )}
                  </div>

                  {previewData && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-3 gap-3">
                        <div className="p-3 rounded-lg bg-surface border border-white/[0.04]">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-faint block mb-1">Detected Entity</span>
                          <span className="text-[13px] font-medium text-fv-primary truncate block">{previewData.entity_name}</span>
                        </div>
                        <div className="p-3 rounded-lg bg-surface border border-white/[0.04]">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-faint block mb-1">Time Horizon</span>
                          <span className="text-[13px] font-medium text-fv-primary truncate block">
                            {Object.keys(previewData.periods).join(', ') || 'N/A'}
                          </span>
                        </div>
                        <div className="p-3 rounded-lg bg-surface border border-white/[0.04]">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-faint block mb-1">Data Points</span>
                          <span className={cn("text-[13px] font-bold font-mono", totalPreviewRecords > 0 ? "text-accent-emerald" : "text-negative")}>
                            {totalPreviewRecords}
                          </span>
                        </div>
                      </div>

                      {Object.keys(combinedFields).length > 0 ? (
                        <div className="pt-3 border-t border-white/[0.04]">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-fv-faint block mb-3">
                            Canonical Fields Identified
                          </span>
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-32 overflow-y-auto pr-2">
                            {Object.entries(combinedFields).map(([field, val]) => (
                              <div key={field} className="flex flex-col p-2 rounded bg-surface border border-white/[0.02]">
                                <span className="text-[10px] text-fv-muted truncate capitalize mb-0.5" title={field.replace(/_/g, ' ')}>
                                  {field.replace(/_/g, ' ')}
                                </span>
                                <span className="text-[11px] font-mono font-medium text-accent-cyan">
                                  {formatFieldValue(val)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        !previewLoading && (
                          <div className="p-3 rounded-lg bg-warning/10 border border-warning/20 text-warning text-xs font-medium">
                            Cannot isolate core financial structures from selected documents. Ensure at least one comprehensive statement (XLSX, CSV) is included.
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Launch Action */}
            <div className="pt-4 border-t border-white/[0.05]">
              <button
                type="submit"
                disabled={!isReady || isSubmitting || mutation.isPending}
                className="btn-primary w-full py-3.5 text-[15px]"
              >
                {(isSubmitting || mutation.isPending) ? (
                  <><Loader2 className="w-5 h-5 animate-spin" /> Initializing Agents…</>
                ) : (
                  <><Play className="w-5 h-5 fill-current" /> Execute Pipeline</>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
