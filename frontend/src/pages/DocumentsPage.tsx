import { useCallback, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Upload, FileText, Trash2, AlertCircle, CheckCircle2, Loader2, X, Database } from 'lucide-react'
import { listDocuments, uploadDocument, deleteDocument } from '@/api/documents'
import { formatFileSize, formatDate, extractApiError } from '@/utils/format'
import { statusClass, statusLabel } from '@/utils/severity'
import { cn } from '@/utils/cn'
import type { DocumentResponse } from '@/types/api'

const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.csv', '.txt']

function UploadZone({
  onUpload,
  disabled,
}: {
  onUpload: (files: File[]) => void
  disabled?: boolean
}) {
  const [dragging, setDragging] = useState(false)

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragging(false)
      if (disabled) return
      const droppedFiles = Array.from(e.dataTransfer.files)
      if (droppedFiles.length > 0) onUpload(droppedFiles)
    },
    [onUpload, disabled]
  )

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={cn(
        'flex flex-col items-center justify-center w-full h-48 rounded-xl border-2 border-dashed cursor-pointer transition-all duration-300 relative overflow-hidden group',
        dragging
          ? 'border-accent-emerald bg-accent-emerald/5'
          : 'border-white/[0.1] bg-surface/50 hover:border-accent-cyan/40 hover:bg-surface',
        disabled && 'opacity-50 pointer-events-none'
      )}
    >
      <div className={cn(
        "absolute inset-0 bg-gradient-to-b from-transparent to-accent-emerald/5 translate-y-full transition-transform duration-500",
        dragging && "translate-y-0"
      )} />
      
      <input
        type="file"
        multiple
        className="hidden"
        accept={ALLOWED_EXTENSIONS.join(',')}
        disabled={disabled}
        onChange={(e) => {
          const selectedFiles = Array.from(e.target.files ?? [])
          if (selectedFiles.length > 0) onUpload(selectedFiles)
          e.target.value = ''
        }}
      />
      
      <div className="w-14 h-14 rounded-2xl bg-surface border border-white/5 flex items-center justify-center mb-4 shadow-sm group-hover:-translate-y-1 transition-transform duration-300 relative z-10">
        <Upload className={cn("w-6 h-6 transition-colors duration-300", dragging ? "text-accent-emerald" : "text-fv-secondary group-hover:text-accent-cyan")} />
      </div>
      
      <p className="text-sm font-semibold text-fv-primary relative z-10">
        Drag & drop financial data or <span className="text-accent-cyan hover:underline">browse files</span>
      </p>
      <p className="text-xs text-fv-muted mt-2 max-w-sm text-center relative z-10">
        Supports PDF annual reports, Excel financial models, DOCX filings, and CSV raw data exports (Max 30MB)
      </p>
    </label>
  )
}

function DocumentRow({
  doc,
  onDelete,
}: {
  doc: DocumentResponse
  onDelete: (id: string) => void
}) {
  const ext = doc.document_type.toUpperCase()
  return (
    <div className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors border-b border-white/[0.04] last:border-0 group">
      <div className="w-10 h-10 rounded-lg bg-surface border border-white/[0.05] flex items-center justify-center shrink-0 shadow-sm group-hover:border-accent-cyan/30 transition-colors">
        <FileText className="w-[18px] h-[18px] text-accent-cyan" />
      </div>
      
      <div className="flex-1 min-w-0">
        <p className="text-[14px] font-medium text-fv-primary truncate mb-1">{doc.original_filename}</p>
        <div className="flex items-center gap-2 text-[11px] text-fv-muted font-mono">
          <span className="px-1.5 py-0.5 rounded bg-white/5 text-fv-secondary font-sans font-medium uppercase tracking-wider">{ext}</span>
          <span className="w-1 h-1 rounded-full bg-white/10" />
          <span>{formatFileSize(doc.file_size)}</span>
          <span className="w-1 h-1 rounded-full bg-white/10" />
          <span className="flex items-center gap-1"><Database className="w-3 h-3" /> {doc.total_chunks} blocks</span>
        </div>
      </div>
      
      <span className={cn('shrink-0 w-28 text-center', statusClass[doc.status])}>
        {doc.status === 'processing' && <Loader2 className="w-3 h-3 animate-spin inline mr-1" />}
        {statusLabel[doc.status]}
      </span>
      
      <p className="text-[12px] text-fv-muted shrink-0 hidden md:block w-32 text-right tabular-nums">
        {formatDate(doc.created_at)}
      </p>
      
      <button
        onClick={() => onDelete(doc.id)}
        className="p-2 rounded-md text-fv-muted opacity-0 group-hover:opacity-100 hover:text-negative hover:bg-negative/10 transition-all shrink-0 ml-2"
        aria-label={`Delete ${doc.original_filename}`}
      >
        <Trash2 className="w-[18px] h-[18px]" />
      </button>
    </div>
  )
}

export function DocumentsPage() {
  const queryClient = useQueryClient()
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null)
  const [uploadProgress, setUploadProgress] = useState<{
    total: number
    current: number
    currentFileName: string
  } | null>(null)

  const showToast = (type: 'success' | 'error', msg: string) => {
    setToast({ type, msg })
    setTimeout(() => setToast(null), 4000)
  }

  const { data, isLoading, error } = useQuery({
    queryKey: ['documents'],
    queryFn: listDocuments,
    refetchInterval: (query) => {
      const docs = query.state.data?.documents
      if (docs?.some((d) => d.status === 'processing' || d.status === 'pending')) return 3000
      return false
    },
  })

  const handleUploadMultiple = async (files: File[]) => {
    if (files.length === 0) return

    setUploadProgress({
      total: files.length,
      current: 1,
      currentFileName: files[0].name,
    })

    let successfulCount = 0
    const errors: string[] = []

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      setUploadProgress({
        total: files.length,
        current: i + 1,
        currentFileName: file.name,
      })

      try {
        await uploadDocument(file)
        successfulCount++
        queryClient.invalidateQueries({ queryKey: ['documents'] })
      } catch (err) {
        errors.push(`${file.name}: ${extractApiError(err)}`)
      }
    }

    setUploadProgress(null)
    queryClient.invalidateQueries({ queryKey: ['documents'] })
    queryClient.invalidateQueries({ queryKey: ['analytics'] })

    if (errors.length === 0) {
      showToast(
        'success',
        files.length === 1
          ? `"${files[0].name}" ingested to intelligence core.`
          : `${successfulCount} documents ingested securely.`
      )
    } else if (successfulCount > 0) {
      showToast(
        'error',
        `${successfulCount} of ${files.length} uploaded. Errors: ${errors[0]}`
      )
    } else {
      showToast('error', `Ingestion failed: ${errors[0]}`)
    }
  }

  const deleteMutation = useMutation({
    mutationFn: deleteDocument,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      showToast('success', 'Document securely erased.')
    },
    onError: (err) => showToast('error', extractApiError(err)),
  })

  const documents = data?.documents ?? []

  return (
    <div className="p-6 lg:p-8 space-y-8 max-w-5xl mx-auto">
      {/* Toast */}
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
          <button onClick={() => setToast(null)} className="ml-2 hover:opacity-70"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Header */}
      <div className="page-header animate-fade-in">
        <div>
          <h2 className="page-title">Document Intelligence</h2>
          <p className="page-subtitle">Ingest, process, and manage financial documents in the secure vault.</p>
        </div>
      </div>

      {/* Upload Section */}
      <div className="card p-1 animate-fade-up delay-100">
        <div className="p-6 bg-surface/50 rounded-[9px]">
          {uploadProgress ? (
            <div className="flex flex-col items-center justify-center py-10 space-y-6">
              <div className="flex items-center gap-3 text-fv-primary font-medium text-[15px]">
                <div className="relative">
                  <div className="w-8 h-8 rounded-full border-2 border-accent-emerald/20 border-t-accent-emerald animate-spin" />
                  <div className="absolute inset-0 w-8 h-8 rounded-full border-2 border-transparent border-b-accent-cyan animate-[spin_1.5s_linear_infinite]" />
                </div>
                <span>
                  Ingesting {uploadProgress.current} of {uploadProgress.total}:{' '}
                  <span className="text-accent-cyan font-semibold">{uploadProgress.currentFileName}</span>
                </span>
              </div>
              
              <div className="w-full max-w-md bg-surface border border-white/10 rounded-full h-2 overflow-hidden shadow-inner">
                <div
                  className="h-full bg-gradient-to-r from-accent-emerald to-accent-cyan transition-all duration-300 rounded-full shadow-[0_0_10px_rgba(25,211,162,0.5)]"
                  style={{ width: `${Math.round((uploadProgress.current / uploadProgress.total) * 100)}%` }}
                />
              </div>
              <p className="text-[11px] text-fv-muted uppercase tracking-widest font-semibold">
                Parsing · Extracting · Embedding Data Blocks
              </p>
            </div>
          ) : (
            <UploadZone onUpload={handleUploadMultiple} />
          )}
        </div>
      </div>

      {/* Documents Table */}
      <div className="card overflow-hidden animate-fade-up delay-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.05] bg-surface/80">
          <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider">
            Secure Vault{' '}
            {data && <span className="text-fv-muted font-normal normal-case ml-2">({data.total} items)</span>}
          </h3>
        </div>

        {isLoading ? (
          <div className="p-5 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-16 w-full" />)}
          </div>
        ) : error ? (
          <div className="flex items-center gap-2 m-5 p-4 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm">
            <AlertCircle className="w-4 h-4" />
            System error: Unable to retrieve vault index.
          </div>
        ) : documents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 rounded-2xl bg-surface border border-white/5 flex items-center justify-center mb-5 shadow-sm">
              <Database className="w-8 h-8 text-fv-faint" />
            </div>
            <p className="text-[15px] font-medium text-fv-secondary">Vault is empty</p>
            <p className="text-[13px] text-fv-muted mt-1 max-w-xs leading-relaxed">Securely ingest financial reports above to begin intelligence extraction.</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.02]">
            {documents.map((doc) => (
              <DocumentRow key={doc.id} doc={doc} onDelete={(id) => deleteMutation.mutate(id)} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
