import { useState, useRef, useEffect } from 'react'
import { Download, FileDown, Printer, FileText, ChevronDown, Check } from 'lucide-react'
import {
  downloadReportHtml,
  printOrSavePdf,
  downloadReportMarkdown,
} from '@/utils/reportActions'

interface DownloadDropdownProps {
  htmlContent: string
  entityName?: string | null
  periodLabel?: string | null
  size?: 'sm' | 'md'
  variant?: 'primary' | 'secondary'
}

export function DownloadDropdown({
  htmlContent,
  entityName,
  periodLabel,
  size = 'sm',
  variant = 'secondary',
}: DownloadDropdownProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [downloadedFormat, setDownloadedFormat] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleDownload = (format: 'html' | 'pdf' | 'md') => {
    if (format === 'html') {
      downloadReportHtml(htmlContent, entityName, periodLabel)
    } else if (format === 'pdf') {
      printOrSavePdf(htmlContent)
    } else if (format === 'md') {
      downloadReportMarkdown(htmlContent, entityName, periodLabel)
    }
    setDownloadedFormat(format)
    setTimeout(() => {
      setDownloadedFormat(null)
      setIsOpen(false)
    }, 1200)
  }

  const btnClasses =
    variant === 'primary'
      ? 'bg-indigo-600 hover:bg-indigo-500 text-white font-medium border border-indigo-400/30 shadow-sm shadow-indigo-600/25'
      : 'bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 border border-white/10 hover:border-white/20'

  const sizeClasses =
    size === 'sm'
      ? 'px-2.5 py-1.5 text-xs rounded-lg gap-1.5'
      : 'px-3.5 py-2 text-sm rounded-lg gap-2'

  return (
    <div className="relative inline-block" ref={menuRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={`flex items-center transition-all ${btnClasses} ${sizeClasses}`}
        aria-label="Download Report"
        title="Download Report (HTML, PDF, Markdown)"
      >
        <Download className="w-3.5 h-3.5 text-indigo-400" />
        <span>Download</span>
        <ChevronDown
          className={`w-3 h-3 text-slate-400 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-1.5 w-60 rounded-xl bg-slate-900/95 border border-white/10 backdrop-blur-md shadow-2xl p-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
          <div className="px-2.5 py-1.5 text-[10px] uppercase tracking-wider font-semibold text-slate-400 border-b border-white/[0.06]">
            Export Options
          </div>

          <div className="py-1 space-y-0.5">
            <button
              onClick={() => handleDownload('html')}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-slate-200 hover:text-white hover:bg-white/[0.06] transition-colors text-left"
            >
              <div className="flex items-center gap-2">
                <FileDown className="w-4 h-4 text-indigo-400 shrink-0" />
                <div>
                  <div className="font-medium">Download HTML (.html)</div>
                  <div className="text-[10px] text-slate-400">Standalone offline viewer</div>
                </div>
              </div>
              {downloadedFormat === 'html' && (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              )}
            </button>

            <button
              onClick={() => handleDownload('pdf')}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-slate-200 hover:text-white hover:bg-white/[0.06] transition-colors text-left"
            >
              <div className="flex items-center gap-2">
                <Printer className="w-4 h-4 text-rose-400 shrink-0" />
                <div>
                  <div className="font-medium">Print / Save PDF (.pdf)</div>
                  <div className="text-[10px] text-slate-400">Print-ready document layout</div>
                </div>
              </div>
              {downloadedFormat === 'pdf' && (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              )}
            </button>

            <button
              onClick={() => handleDownload('md')}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-slate-200 hover:text-white hover:bg-white/[0.06] transition-colors text-left"
            >
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
                <div>
                  <div className="font-medium">Download Markdown (.md)</div>
                  <div className="text-[10px] text-slate-400">Structured plain text summary</div>
                </div>
              </div>
              {downloadedFormat === 'md' && (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
