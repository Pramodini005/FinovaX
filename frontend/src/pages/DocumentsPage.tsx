import { DragEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteDocument, listDocuments, uploadDocument } from '@/api/documents'
import type { DocumentResponse } from '@/types/api'
import { FinovaXAudio } from '@/utils/audio'
import { extractApiError, formatDate, formatFileSize } from '@/utils/format'

type StatusFilter = 'all' | 'completed' | 'processing' | 'failed'

export function DocumentsPage() {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [entityFilter, setEntityFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [dragging, setDragging] = useState(false)
  const [uploadingCount, setUploadingCount] = useState(0)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [inspectedDoc, setInspectedDoc] = useState<DocumentResponse | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['documents'],
    queryFn: listDocuments,
    refetchInterval: (query) => {
      const docs = query.state.data?.documents ?? []
      return docs.some((d) => d.status === 'pending' || d.status === 'processing') ? 3000 : false
    },
  })

  const documents = data?.documents ?? []

  useEffect(() => {
    if (!inspectedDoc) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectedDoc(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inspectedDoc])

  const uploadMutation = useMutation({
    mutationFn: uploadDocument,
    onSuccess: (doc) => {
      if (doc.status === 'failed') {
        FinovaXAudio.playError()
        setErrorMsg(
          `Upload saved "${doc.original_filename}", but processing failed: ${doc.error_message || 'Unreadable or empty file content.'}`
        )
      } else {
        FinovaXAudio.playSuccess()
        setToastMsg(
          `Processed "${doc.original_filename}" (${doc.total_chunks} chunks${doc.entity_name ? ` · ${doc.entity_name}` : ''}).`
        )
      }
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-summary'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-entities'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-historical'] })
    },
    onError: (err) => {
      FinovaXAudio.playError()
      setErrorMsg(extractApiError(err))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deleteDocument,
    onSuccess: () => {
      FinovaXAudio.playSuccess()
      setConfirmDeleteId(null)
      setToastMsg('Document and associated vector chunks permanently deleted.')
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-summary'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-entities'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-historical'] })
    },
    onError: (err) => {
      FinovaXAudio.playError()
      setErrorMsg(extractApiError(err))
    },
  })

  async function processFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    setErrorMsg(null)
    const list = Array.from(files)
    setUploadingCount(list.length)
    for (const file of list) {
      try {
        await uploadMutation.mutateAsync(file)
      } catch {
        // handled in onError
      }
      setUploadingCount((c) => Math.max(0, c - 1))
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function handleDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault()
    setDragging(false)
    processFiles(e.dataTransfer.files)
  }

  const entityOptions = useMemo(() => {
    const set = new Set<string>()
    documents.forEach((d) => {
      if (d.entity_name && d.entity_name.trim()) set.add(d.entity_name.trim())
    })
    return Array.from(set).sort()
  }, [documents])

  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return documents.filter((d) => {
      if (entityFilter !== 'all' && d.entity_name !== entityFilter) return false
      if (statusFilter === 'completed' && d.status !== 'completed') return false
      if (statusFilter === 'processing' && d.status !== 'pending' && d.status !== 'processing') return false
      if (statusFilter === 'failed' && d.status !== 'failed') return false
      if (q) {
        const hay = `${d.original_filename} ${d.document_type} ${d.entity_name ?? ''} ${d.reporting_period ?? ''} ${d.id}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [documents, entityFilter, statusFilter, searchTerm])

  const indexedCount = documents.filter((d) => d.status === 'completed').length
  const queuedCount = documents.filter((d) => d.status === 'pending' || d.status === 'processing').length + uploadingCount
  const totalBytes = documents.reduce((acc, d) => acc + (d.file_size || 0), 0)
  const totalChunks = documents.reduce((acc, d) => acc + (d.total_chunks || 0), 0)

  return (
    <div className="flex flex-col min-h-screen">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 bg-surface-container-lowest/95 backdrop-blur-sm border-b border-outline-variant/50 px-gutter-lg py-gutter-md">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg text-on-surface">Document Vault</h1>
            <p className="font-body text-body-sm text-on-surface-variant">
              Secure institutional ingestion, table parsing, and tenant-isolated vector indexing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <div>
              <label htmlFor="vault-entity-filter" className="sr-only">
                Filter by legal entity
              </label>
              <select
                id="vault-entity-filter"
                value={entityFilter}
                onChange={(e) => {
                  FinovaXAudio.playClick()
                  setEntityFilter(e.target.value)
                }}
                className="rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-lg py-gutter-sm pl-gutter-md pr-8 focus:border-primary focus:ring-1 focus:ring-primary"
              >
                <option value="all">All Entities ({entityOptions.length})</option>
                {entityOptions.map((ent) => (
                  <option key={ent} value={ent}>
                    {ent}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                FinovaXAudio.playClick()
                fileInputRef.current?.click()
              }}
              disabled={uploadingCount > 0}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm bg-primary text-on-primary rounded font-label text-label-lg shadow-sm hover:bg-secondary disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-colors duration-state-change cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {uploadingCount > 0 ? 'progress_activity' : 'upload_file'}
              </span>
              <span>{uploadingCount > 0 ? `Uploading (${uploadingCount})…` : 'Upload Documents'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 px-gutter-lg py-gutter-lg">
        <div className="max-w-7xl mx-auto flex flex-col gap-gutter-lg">
          {toastMsg && (
            <div
              role="status"
              className="rounded-md bg-success-container text-on-success-container border border-success/30 px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md"
            >
              <div className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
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
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
          )}

          {(errorMsg || error) && (
            <div role="alert" className="rounded-md bg-error-container text-on-error-container border border-error/30 px-gutter-md py-gutter-sm font-body text-body-sm">
              {errorMsg || extractApiError(error)}
            </div>
          )}

          {/* Drag-and-Drop Ingestion Zone */}
          <section
            aria-label="Document ingestion dropzone"
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`relative overflow-hidden rounded-md bg-surface-container-lowest border-2 border-dashed p-gutter-lg shadow-sm transition-colors duration-state-change ${
              dragging ? 'border-secondary bg-surface-container-low' : 'border-primary/40'
            }`}
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-lg">
              <div className="max-w-xl flex flex-col gap-gutter-sm">
                <div className="flex items-center gap-gutter-sm">
                  <span className="w-10 h-10 rounded-md bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-headline-md" aria-hidden="true">
                      cloud_upload
                    </span>
                  </span>
                  <div>
                    <h2 className="font-headline text-headline-md text-on-surface">
                      Drag &amp; Drop Financial Filings
                    </h2>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Supports PDF, DOCX, XLSX, CSV, and TXT workpapers up to 50 MB per document.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
                  <label
                    htmlFor="vault-file-input"
                    className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-surface-container-low border border-outline-variant text-on-surface font-label text-label-lg hover:bg-surface-container cursor-pointer transition-colors duration-state-change"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      attach_file
                    </span>
                    <span>Browse Local Files</span>
                  </label>
                  <input
                    ref={fileInputRef}
                    id="vault-file-input"
                    type="file"
                    multiple
                    accept=".pdf,.docx,.xlsx,.csv,.txt"
                    onChange={(e) => processFiles(e.target.files)}
                    className="sr-only"
                  />
                  <span className="font-mono text-mono-sm text-on-surface-variant">
                    Owner-scoped ChromaDB &amp; PostgreSQL storage
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 3-Column Vault Summary Cards */}
          <section aria-label="Vault storage and indexing summary" className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
            <article className="bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <h3 className="font-label text-label-lg text-on-surface-variant truncate">Indexed Documents</h3>
                <span className="w-8 h-8 rounded bg-secondary-container text-on-secondary-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    task_alt
                  </span>
                </span>
              </div>
              <div>
                <p className="font-mono text-mono-lg text-on-surface tabular-nums">
                  {isLoading ? '…' : indexedCount}
                </p>
                <p className="font-mono text-mono-sm text-success tabular-nums mt-1">
                  {totalChunks.toLocaleString()} vector chunks indexed
                </p>
              </div>
            </article>

            <article className="bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <h3 className="font-label text-label-lg text-on-surface-variant truncate">Processing Queue</h3>
                <span className="w-8 h-8 rounded bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    hourglass_top
                  </span>
                </span>
              </div>
              <div>
                <p className="font-mono text-mono-lg text-primary tabular-nums">{queuedCount}</p>
                <p className="font-mono text-mono-sm text-on-surface-variant tabular-nums mt-1">
                  {queuedCount > 0 ? 'Extraction pipeline active' : 'Idle — ready for upload'}
                </p>
              </div>
            </article>

            <article className="bg-surface-container-lowest rounded-md border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <h3 className="font-label text-label-lg text-on-surface-variant truncate">Vault Storage</h3>
                <span className="w-8 h-8 rounded bg-accent-container text-on-accent-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    shield
                  </span>
                </span>
              </div>
              <div>
                <p className="font-mono text-mono-lg text-on-surface tabular-nums">
                  {isLoading ? '…' : formatFileSize(totalBytes)}
                </p>
                <p className="font-mono text-mono-sm text-on-surface-variant tabular-nums mt-1">
                  {documents.length} total filings stored
                </p>
              </div>
            </article>
          </section>

          {/* Document Vault Table */}
          <section aria-label="Ingested documents directory" className="bg-surface-container-lowest rounded-md border border-outline-variant/40 shadow-sm overflow-hidden">
            <div className="p-gutter-lg border-b border-outline-variant/30 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-gutter-md">
              <div className="flex flex-col sm:flex-row sm:items-center gap-gutter-md flex-1">
                <div className="relative flex-1 max-w-sm">
                  <label htmlFor="vault-search" className="sr-only">
                    Search documents
                  </label>
                  <span
                    className="material-symbols-outlined text-title-md text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  >
                    search
                  </span>
                  <input
                    id="vault-search"
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search filename, entity, or type..."
                    className="w-full rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-body text-body-md pl-10 pr-gutter-md py-gutter-xs focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-gutter-xs" role="group" aria-label="Filter by status">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'completed', label: 'Indexed' },
                      { id: 'processing', label: 'Processing' },
                      { id: 'failed', label: 'Failed' },
                    ] as Array<{ id: StatusFilter; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        FinovaXAudio.playClick()
                        setStatusFilter(f.id)
                      }}
                      className={`px-gutter-md py-gutter-xs rounded font-label text-label-sm cursor-pointer transition-colors duration-state-change ${
                        statusFilter === f.id
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredDocs.length === 0 ? (
              <div className="p-section text-center text-on-surface-variant font-body text-body-md">
                {documents.length === 0
                  ? 'Your Document Vault is empty. Drag and drop a financial document above to get started.'
                  : 'No documents match your active filter criteria.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[740px]">
                  <thead>
                    <tr className="bg-surface-container-low border-b border-outline-variant/40">
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant">
                        Document Name
                      </th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant">
                        Entity / Period
                      </th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant">
                        Type
                      </th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant text-right">
                        Chunks / Pages
                      </th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant text-right">
                        Size
                      </th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant">
                        Status
                      </th>
                      <th scope="col" className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/30">
                    {filteredDocs.map((doc) => {
                      const badgeCls =
                        doc.status === 'completed'
                          ? 'bg-success-container text-on-success-container'
                          : doc.status === 'failed'
                            ? 'bg-error-container text-on-error-container'
                            : 'bg-primary-container text-on-primary-container'
                      const badgeText =
                        doc.status === 'completed'
                          ? 'Indexed'
                          : doc.status === 'failed'
                            ? 'Failed'
                            : doc.status === 'processing'
                              ? 'Processing'
                              : 'Pending'
                      return (
                        <tr key={doc.id} className="hover:bg-surface-container-low/50 transition-colors duration-state-change">
                          <td className="px-gutter-lg py-gutter-md font-label text-label-lg text-on-surface max-w-[260px] truncate" title={doc.original_filename}>
                            {doc.original_filename}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-body text-body-sm text-on-surface-variant">
                            {doc.entity_name || '—'}
                            {doc.reporting_period ? ` · ${doc.reporting_period}` : ''}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm text-primary uppercase">
                            {doc.document_type}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm text-on-surface text-right tabular-nums">
                            {doc.total_chunks}
                            {doc.total_pages ? ` / ${doc.total_pages}p` : ''}
                          </td>
                          <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm text-on-surface-variant text-right tabular-nums">
                            {formatFileSize(doc.file_size)}
                          </td>
                          <td className="px-gutter-lg py-gutter-md">
                            <span className={`px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${badgeCls}`}>
                              {badgeText}
                            </span>
                          </td>
                          <td className="px-gutter-lg py-gutter-md text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-gutter-sm">
                              <button
                                type="button"
                                onClick={() => {
                                  FinovaXAudio.playClick()
                                  setInspectedDoc(doc)
                                }}
                                className="font-label text-label-sm text-primary hover:text-secondary underline cursor-pointer"
                              >
                                Inspect
                              </button>
                              {confirmDeleteId === doc.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={deleteMutation.isPending}
                                    onClick={() => deleteMutation.mutate(doc.id)}
                                    className="px-2 py-0.5 rounded bg-error text-on-error font-label text-[11px] cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-label text-[11px] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    FinovaXAudio.playClick()
                                    setConfirmDeleteId(doc.id)
                                  }}
                                  className="font-label text-label-sm text-error hover:underline cursor-pointer"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Document Provenance Inspector Modal */}
      {inspectedDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-gutter-md bg-primary/40 backdrop-blur-[1px]"
          onClick={() => setInspectedDoc(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-doc-title"
        >
          <div
            className="fx-modal-in rounded-lg bg-surface-container-lowest text-on-surface border border-outline-variant/60 shadow-xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-gutter-lg py-gutter-md bg-primary text-on-primary flex items-center justify-between gap-2">
              <h2 id="modal-doc-title" className="font-headline text-headline-md truncate">
                {inspectedDoc.original_filename}
              </h2>
              <button
                type="button"
                onClick={() => setInspectedDoc(null)}
                aria-label="Close modal"
                className="text-on-primary/80 hover:text-on-primary cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
            <div className="p-gutter-lg flex flex-col gap-gutter-md">
              <div className="grid grid-cols-2 gap-gutter-md">
                <div className="p-gutter-md rounded bg-surface-container-low border border-outline-variant/40">
                  <span className="font-label text-label-sm text-on-surface-variant block">Vector Chunks</span>
                  <span className="font-mono text-mono-lg text-on-surface tabular-nums mt-0.5 block">
                    {inspectedDoc.total_chunks}
                  </span>
                </div>
                <div className="p-gutter-md rounded bg-surface-container-low border border-outline-variant/40">
                  <span className="font-label text-label-sm text-on-surface-variant block">Status &amp; Size</span>
                  <span className="font-mono text-mono-md text-secondary mt-0.5 block">
                    {inspectedDoc.status.toUpperCase()} · {formatFileSize(inspectedDoc.file_size)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-gutter-sm text-body-sm">
                <div>
                  <span className="font-label text-label-sm text-on-surface-variant block">Entity</span>
                  <span className="font-body text-on-surface">{inspectedDoc.entity_name || '—'}</span>
                </div>
                <div>
                  <span className="font-label text-label-sm text-on-surface-variant block">Reporting Period</span>
                  <span className="font-mono text-on-surface">{inspectedDoc.reporting_period || '—'}</span>
                </div>
                <div>
                  <span className="font-label text-label-sm text-on-surface-variant block">Pages</span>
                  <span className="font-mono text-on-surface">{inspectedDoc.total_pages ?? '—'}</span>
                </div>
                <div>
                  <span className="font-label text-label-sm text-on-surface-variant block">Uploaded At</span>
                  <span className="font-body text-on-surface">{formatDate(inspectedDoc.created_at)}</span>
                </div>
              </div>

              <div>
                <span className="font-label text-label-sm text-on-surface-variant block mb-1">Document UUID</span>
                <code className="block p-gutter-sm rounded bg-surface-container-low font-mono text-mono-sm text-on-surface break-all">
                  {inspectedDoc.id}
                </code>
              </div>

              {inspectedDoc.error_message && (
                <div className="p-gutter-sm rounded bg-error-container text-on-error-container font-body text-body-sm">
                  {inspectedDoc.error_message}
                </div>
              )}

              <div className="flex justify-end pt-gutter-xs">
                <button
                  type="button"
                  onClick={() => setInspectedDoc(null)}
                  className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-lg hover:bg-secondary cursor-pointer"
                >
                  Close Inspector
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
