import { useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Share2,
  Copy,
  Check,
  Mail,
  FileDown,
  Printer,
  FileText,
  X,
} from 'lucide-react'
import {
  copyToClipboard,
  getReportShareUrl,
  downloadReportHtml,
  printOrSavePdf,
  downloadReportMarkdown,
  extractReportMarkdown,
} from '@/utils/reportActions'

interface ShareModalProps {
  workflowId: string
  entityName?: string | null
  periodLabel?: string | null
  htmlContent?: string | null
  onClose: () => void
}

export function ShareModal({
  workflowId,
  entityName,
  periodLabel,
  htmlContent,
  onClose,
}: ShareModalProps) {
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedSummary, setCopiedSummary] = useState(false)

  const shareUrl = getReportShareUrl(workflowId)
  const title = entityName
    ? `FinovaX Report: ${entityName} (${periodLabel || 'Latest'})`
    : 'FinovaX Financial Intelligence Report'

  const handleCopyLink = async () => {
    const ok = await copyToClipboard(shareUrl)
    if (ok) {
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 2500)
    }
  }

  const handleCopySummary = async () => {
    if (!htmlContent) return
    const summary = extractReportMarkdown(htmlContent, entityName, periodLabel)
    const ok = await copyToClipboard(summary)
    if (ok) {
      setCopiedSummary(true)
      setTimeout(() => setCopiedSummary(false), 2500)
    }
  }

  const handleEmailShare = () => {
    const subject = encodeURIComponent(title)
    const body = encodeURIComponent(
      `Hello,\n\nPlease review the financial intelligence report for ${
        entityName || 'the target entity'
      }:\n\nAccess Report: ${shareUrl}\n\nGenerated with FinovaX Multi-Agent Financial Platform.`
    )
    window.location.href = `mailto:?subject=${subject}&body=${body}`
  }

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title,
          text: `Financial Intelligence Report for ${entityName || 'the entity'}`,
          url: shareUrl,
        })
      } catch {
        // User cancelled or unsupported
      }
    } else {
      handleCopyLink()
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <div className="relative glass-card border border-white/10 w-full max-w-lg p-6 space-y-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Share2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">Share Financial Report</h3>
              <p className="text-xs text-slate-400">
                {entityName ? `${entityName} • ${periodLabel || 'Latest'}` : 'Financial intelligence report'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-md transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Share Link Input */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-300">Direct Shareable Link</label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              className="flex-1 bg-white/[0.04] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500/50 select-all"
            />
            <button
              onClick={handleCopyLink}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors shrink-0 shadow-sm shadow-indigo-500/20"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Anyone with access to the platform can open this link to inspect the full report.
          </p>
        </div>

        {/* Quick Sharing Options */}
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-300">Sharing Channels</p>
          <div className="grid grid-cols-2 gap-2.5">
            {typeof navigator !== 'undefined' && 'share' in navigator && (
              <button
                onClick={handleNativeShare}
                className="flex items-center gap-2.5 p-3 rounded-lg border border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.06] text-left transition-all text-xs text-slate-300 hover:text-white"
              >
                <Share2 className="w-4 h-4 text-indigo-400 shrink-0" />
                <div>
                  <div className="font-medium text-white">Device Share</div>
                  <div className="text-[10px] text-slate-500">Use system share sheet</div>
                </div>
              </button>
            )}

            <button
              onClick={handleEmailShare}
              className="flex items-center gap-2.5 p-3 rounded-lg border border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.06] text-left transition-all text-xs text-slate-300 hover:text-white"
            >
              <Mail className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <div className="font-medium text-white">Send via Email</div>
                <div className="text-[10px] text-slate-500">Draft email with link</div>
              </div>
            </button>

            {htmlContent && (
              <button
                onClick={handleCopySummary}
                className="flex items-center gap-2.5 p-3 rounded-lg border border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.06] text-left transition-all text-xs text-slate-300 hover:text-white"
              >
                {copiedSummary ? (
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <FileText className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <div>
                  <div className="font-medium text-white">
                    {copiedSummary ? 'Summary Copied!' : 'Copy Summary'}
                  </div>
                  <div className="text-[10px] text-slate-500">For Slack / Teams / Notes</div>
                </div>
              </button>
            )}
          </div>
        </div>

        {/* Offline & Export Options */}
        {htmlContent && (
          <div className="space-y-2 pt-2 border-t border-white/[0.07]">
            <p className="text-xs font-medium text-slate-300">Offline & Export Attachments</p>
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => downloadReportHtml(htmlContent, entityName, periodLabel)}
                className="flex flex-col items-center justify-center p-3 rounded-lg border border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.06] text-center transition-all group"
              >
                <FileDown className="w-4 h-4 text-indigo-400 group-hover:scale-110 transition-transform mb-1.5" />
                <span className="text-xs font-medium text-white">HTML File</span>
                <span className="text-[10px] text-slate-500">Interactive standalone</span>
              </button>

              <button
                onClick={() => printOrSavePdf(htmlContent)}
                className="flex flex-col items-center justify-center p-3 rounded-lg border border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.06] text-center transition-all group"
              >
                <Printer className="w-4 h-4 text-rose-400 group-hover:scale-110 transition-transform mb-1.5" />
                <span className="text-xs font-medium text-white">Save PDF</span>
                <span className="text-[10px] text-slate-500">Print to PDF</span>
              </button>

              <button
                onClick={() => downloadReportMarkdown(htmlContent, entityName, periodLabel)}
                className="flex flex-col items-center justify-center p-3 rounded-lg border border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.06] text-center transition-all group"
              >
                <FileText className="w-4 h-4 text-cyan-400 group-hover:scale-110 transition-transform mb-1.5" />
                <span className="text-xs font-medium text-white">Markdown</span>
                <span className="text-[10px] text-slate-500">Plain text / MD</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
