import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  X,
  ShieldCheck,
  FileText,
  FileSpreadsheet,
  CheckCircle2,
  Copy,
  Check,
  Cpu,
  Hash,
  Calculator,
  Loader2,
  AlertCircle
} from 'lucide-react'
import { cn } from '@/utils/cn'
import { getAuditEvidence, type AuditEvidenceResponse } from '@/api/analytics'

export interface AuditTarget {
  entityName: string
  period: string
  metric: string
  metricLabel: string
  formattedValue: string
}

interface AuditEvidenceModalProps {
  target: AuditTarget | null
  onClose: () => void
}

export const AuditEvidenceModal: React.FC<AuditEvidenceModalProps> = ({ target, onClose }) => {
  const [evidence, setEvidence] = useState<AuditEvidenceResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  // Fetch audit evidence whenever target changes
  useEffect(() => {
    if (!target) {
      setEvidence(null)
      setError(null)
      return
    }

    let isMounted = true
    setLoading(true)
    setError(null)

    getAuditEvidence(target.entityName, target.period, target.metric)
      .then((data) => {
        if (isMounted) setEvidence(data)
      })
      .catch((err) => {
        if (isMounted) setError(err?.response?.data?.detail || err?.message || 'Failed to load audit evidence')
      })
      .finally(() => {
        if (isMounted) setLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [target])

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  // Prevent background scrolling while inspector is open
  useEffect(() => {
    if (target) {
      const originalOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = originalOverflow
      }
    }
  }, [target])

  if (!target) return null

  const handleCopy = () => {
    if (!evidence?.raw_snippet) return
    navigator.clipboard.writeText(evidence.raw_snippet)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const isSpreadsheet = evidence?.document_name?.endsWith('.csv') || evidence?.document_name?.endsWith('.xlsx')

  return createPortal(
    <div className="fixed inset-0 z-50 overflow-hidden flex justify-end animate-in fade-in duration-200">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Drawer */}
      <div className="relative w-full max-w-xl bg-[#090D18] border-l border-white/[0.1] shadow-2xl flex flex-col h-full z-10 animate-in slide-in-from-right duration-300 text-fv-primary">
        {/* Header */}
        <div className="p-5 border-b border-white/[0.08] bg-surface/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white tracking-wide uppercase">
                  Audit Evidence Inspector
                </h3>
                <span className="badge-positive text-[10px] px-2 py-0.5 rounded font-mono font-semibold">
                  100% Grounded
                </span>
              </div>
              <p className="text-[11px] text-fv-muted mt-0.5">
                Exact source verification & document lineage for institutional audits
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-fv-muted hover:text-white hover:bg-white/[0.06] transition-colors"
            title="Close Inspector (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Target Metric Banner */}
          <div className="card p-4 bg-gradient-to-br from-white/[0.04] to-transparent border border-white/[0.08] relative overflow-hidden">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-accent-cyan font-semibold">
                  {target.entityName} • {target.period}
                </span>
                <h2 className="text-xl font-bold text-white mt-0.5">
                  {target.metricLabel}
                </h2>
              </div>
              <div className="text-right">
                <div className="text-2xl font-mono font-extrabold text-accent-emerald tracking-tight">
                  {target.formattedValue}
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400/90 font-medium mt-1">
                  <CheckCircle2 className="w-3 h-3" /> Grounded in Source
                </span>
              </div>
            </div>
          </div>

          {loading && (
            <div className="py-16 flex flex-col items-center justify-center space-y-3">
              <Loader2 className="w-7 h-7 text-accent-cyan animate-spin" />
              <p className="text-xs text-fv-muted font-mono animate-pulse">
                Locating document snippet & verifying cryptographic lineage...
              </p>
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Unable to load audit snippet</p>
                <p className="text-red-400/80 mt-0.5">{error}</p>
              </div>
            </div>
          )}

          {!loading && evidence && (
            <div className="space-y-4 animate-fade-in">
              {/* Evidence Inspector Grid: 2 Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* 1. Exact Source Document Name */}
                <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06] space-y-2">
                  <div className="flex items-center justify-between text-xs text-fv-muted">
                    <span className="flex items-center gap-1.5 font-semibold text-fv-secondary">
                      {isSpreadsheet ? (
                        <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <FileText className="w-4 h-4 text-cyan-400" />
                      )}
                      Source Document
                    </span>
                    <span className="text-[10px] font-mono text-fv-muted">
                      {evidence.location}
                    </span>
                  </div>
                  <p className="text-xs font-mono font-bold text-white break-all bg-black/40 p-2 rounded border border-white/[0.04]">
                    {evidence.document_name}
                  </p>
                  <p className="text-[10px] text-fv-muted flex items-center justify-between">
                    <span>Type: {isSpreadsheet ? 'Financial Sheet / CSV' : 'Annual Report / 10-K'}</span>
                    <span className="text-accent-cyan">{evidence.location}</span>
                  </p>
                </div>

                {/* 2. Extraction Confidence Score */}
                <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06] space-y-2">
                  <div className="flex items-center justify-between text-xs text-fv-muted">
                    <span className="flex items-center gap-1.5 font-semibold text-fv-secondary">
                      <Cpu className="w-4 h-4 text-accent-emerald" />
                      Confidence Score
                    </span>
                    <span className="badge-positive font-mono text-[10px] px-1.5 py-0.2 rounded font-bold">
                      {evidence.confidence_percent}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2 bg-black/40 p-2 rounded border border-white/[0.04]">
                    <span className="text-lg font-mono font-extrabold text-emerald-400">
                      {evidence.confidence.toFixed(2)}
                    </span>
                    <span className="text-xs font-mono text-fv-muted">
                      / 1.00 ({evidence.confidence_percent})
                    </span>
                  </div>
                  <div className="w-full bg-white/[0.06] h-1.5 rounded-full overflow-hidden">
                    <div
                      className="bg-emerald-400 h-full rounded-full transition-all duration-500 shadow-[0_0_8px_rgba(52,211,153,0.5)]"
                      style={{ width: `${Math.min(100, Math.round(evidence.confidence * 100))}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* 3. Raw Extracted Source Snippet / Paragraph Highlighted */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-fv-secondary flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-accent-cyan" />
                    Raw Extracted Source Excerpt (Grounded Verification)
                  </span>
                  <button
                    onClick={handleCopy}
                    className="flex items-center gap-1 text-[11px] text-fv-muted hover:text-white px-2 py-1 rounded bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.05] transition-colors"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" /> Copy Excerpt
                      </>
                    )}
                  </button>
                </div>

                {/* Raw Snippet Terminal Box */}
                <div className="rounded-xl border border-white/[0.08] bg-[#060913] p-3 font-mono text-xs overflow-x-auto shadow-inner">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/[0.06] text-[10px] text-fv-muted">
                    <span>FILE: {evidence.document_name}</span>
                    <span className="text-accent-cyan font-bold">STATUS: VERIFIED GROUND TRUTH</span>
                  </div>

                  <div className="space-y-1 leading-relaxed text-[11px]">
                    {evidence.raw_snippet.split('\n').map((line, idx) => {
                      const isHighlighted = line.startsWith('>> ') || (
                        evidence.highlight_text &&
                        line.trim().length > 0 &&
                        (line.includes(evidence.highlight_text) || evidence.highlight_text.includes(line.trim()))
                      )

                      const displayLine = line.startsWith('>> ') ? line.substring(3) : line

                      return (
                        <div
                          key={idx}
                          className={cn(
                            'py-0.5 px-2 rounded transition-colors flex items-start gap-2',
                            isHighlighted
                              ? 'bg-amber-400/20 text-amber-200 border-l-4 border-amber-400 font-bold shadow-[0_0_12px_rgba(251,191,36,0.15)]'
                              : 'text-fv-secondary hover:bg-white/[0.02]'
                          )}
                        >
                          <span className="text-fv-faint select-none text-[10px] w-6 shrink-0 text-right">
                            {idx + 1}
                          </span>
                          <span className="flex-1 break-words whitespace-pre-wrap">
                            {displayLine}
                          </span>
                          {isHighlighted && (
                            <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-amber-400/30 text-amber-300 font-sans font-bold shrink-0">
                              Target Metric
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* 4. Highlighted Sentence Focus */}
              <div className="p-3.5 rounded-xl bg-accent-cyan/5 border border-accent-cyan/20 space-y-1">
                <span className="text-[10px] uppercase font-mono font-bold tracking-wider text-accent-cyan flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-accent-cyan" />
                  Isolated Extraction Sentence
                </span>
                <p className="text-xs text-white font-mono font-semibold pl-2 border-l-2 border-accent-cyan leading-relaxed">
                  "{evidence.highlight_text}"
                </p>
              </div>

              {/* 5. Calculation Formula (if derived ratio) */}
              {evidence.calculation_formula && (
                <div className="p-3.5 rounded-xl bg-purple-500/5 border border-purple-500/20 space-y-1.5">
                  <span className="text-[10px] uppercase font-mono font-bold tracking-wider text-purple-300 flex items-center gap-1.5">
                    <Calculator className="w-3.5 h-3.5 text-purple-400" />
                    Mathematical Grounding Formula
                  </span>
                  <p className="text-xs font-mono font-bold text-white">
                    {evidence.calculation_formula}
                  </p>
                  <p className="text-[11px] text-fv-muted">
                    This ratio is deterministically computed from verified source documents without hallucination or generative approximation.
                  </p>
                </div>
              )}

              {/* 6. Extraction Pipeline & Audit Lineage */}
              <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.05] space-y-2">
                <span className="text-[10px] uppercase font-mono font-bold tracking-wider text-fv-muted flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5" />
                  Institutional Cryptographic Provenance
                </span>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] text-fv-muted block">Extraction Engine</span>
                    <span className="font-semibold text-white">{evidence.extraction_method}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-fv-muted block">Integrity Fingerprint</span>
                    <span className="font-mono text-[11px] text-emerald-400 font-bold">
                      {evidence.audit_hash}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-white/[0.08] bg-surface/90 flex items-center justify-between shrink-0">
          <span className="text-[11px] text-fv-muted font-mono flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Grounded in SEC/Regulatory Filings
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold bg-white/10 hover:bg-white/15 text-white rounded-lg transition-colors"
          >
            Done Inspecting
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
