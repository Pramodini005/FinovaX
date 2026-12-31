import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import type { AuditEvidenceResponse } from '@/api/analytics'
import { FinovaXAudio } from '@/utils/audio'

interface AuditEvidenceModalProps {
  open: boolean
  loading: boolean
  error: string | null
  evidence: AuditEvidenceResponse | null
  metricTitle?: string
  onClose: () => void
}

export function AuditEvidenceModal({
  open,
  loading,
  error,
  evidence,
  metricTitle,
  onClose,
}: AuditEvidenceModalProps) {
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-gutter-md bg-primary/40 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-prov-title"
    >
      <div
        className="fx-modal-in rounded-md bg-surface-container-lowest text-on-surface border border-outline-variant/50 shadow-[0_20px_40px_-12px_rgba(15,41,66,0.18)] max-w-xl w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-gutter-lg py-gutter-md border-b border-outline-variant/40 flex items-start justify-between gap-gutter-md">
          <div className="min-w-0">
            <h2 id="modal-prov-title" className="font-headline text-headline-md text-on-surface truncate">
              {evidence
                ? `${evidence.metric_label} — ${evidence.formatted_value}`
                : metricTitle || 'Metric Provenance'}
            </h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              {evidence
                ? `${evidence.entity_name} · ${evidence.period} · ${evidence.extraction_method}`
                : 'Source passage and retrieval confidence'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              FinovaXAudio.playClick()
              onClose()
            }}
            aria-label="Close dialog"
            className="inline-flex items-center justify-center w-8 h-8 rounded text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </header>

        <div className="p-gutter-lg flex flex-col gap-gutter-md max-h-[70vh] overflow-y-auto">
          {loading ? (
            <div className="py-8 flex flex-col items-center justify-center gap-3 text-on-surface-variant">
              <span className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              <span className="font-body text-body-sm">Retrieving cryptographic provenance trail…</span>
            </div>
          ) : error ? (
            <div className="p-gutter-md rounded bg-error-container text-on-error-container border border-error/30 font-body text-body-sm">
              {error}
            </div>
          ) : evidence ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm bg-surface-container-low p-gutter-md rounded border border-outline-variant/30">
                <div className="min-w-0">
                  <span className="font-label text-label-sm text-on-surface-variant block">Document</span>
                  <span className="font-mono text-mono-sm text-on-surface font-medium block mt-0.5 truncate" title={evidence.document_name}>
                    {evidence.document_name}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="font-label text-label-sm text-on-surface-variant block">Location</span>
                  <span className="font-mono text-mono-sm text-on-surface font-medium block mt-0.5 truncate">
                    {evidence.source_page ? `Page ${evidence.source_page} · ` : ''}
                    {evidence.location}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="font-label text-label-sm text-on-surface-variant block">Confidence</span>
                  <span className="font-mono text-mono-sm text-accent font-medium block mt-0.5">
                    {evidence.confidence_percent} ({evidence.confidence.toFixed(2)})
                  </span>
                </div>
              </div>

              {evidence.calculation_formula && (
                <div className="bg-surface-container-low/70 px-gutter-md py-gutter-sm rounded border border-outline-variant/40 flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm text-on-surface-variant">Formula</span>
                  <span className="font-mono text-mono-sm text-primary">{evidence.calculation_formula}</span>
                </div>
              )}

              <div className="bg-surface p-gutter-md rounded border border-outline-variant/40">
                <div className="flex items-center justify-between gap-2 mb-gutter-xs">
                  <span className="font-label text-label-sm text-on-surface-variant uppercase tracking-wider">
                    Extracted Source Passage
                  </span>
                  <span className="font-mono text-[11px] text-primary">{evidence.audit_hash}</span>
                </div>
                <pre className="font-mono text-[12px] text-on-surface whitespace-pre-wrap leading-relaxed overflow-x-auto">
                  {evidence.raw_snippet || evidence.highlight_text}
                </pre>
              </div>
            </>
          ) : (
            <p className="font-body text-body-md text-on-surface-variant">
              No extracted provenance record available for this cell.
            </p>
          )}
        </div>

        <footer className="px-gutter-lg py-gutter-md bg-surface-container-low border-t border-outline-variant/40 flex flex-wrap items-center justify-end gap-gutter-sm">
          <button
            type="button"
            onClick={() => {
              FinovaXAudio.playClick()
              onClose()
            }}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-lg hover:bg-surface-container cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              FinovaXAudio.playClick()
              onClose()
              navigate('/documents')
            }}
            className="px-gutter-md py-gutter-sm rounded bg-primary text-on-primary font-label text-label-lg hover:bg-secondary cursor-pointer"
          >
            Open in Document Vault
          </button>
        </footer>
      </div>
    </div>
  )
}
