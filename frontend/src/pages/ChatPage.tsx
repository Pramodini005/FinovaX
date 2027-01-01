import { FormEvent, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getConversationMessages, listConversations, sendChatQuery } from '@/api/chat'
import { listDocuments } from '@/api/documents'
import type { Citation, MessageItem } from '@/types/api'
import { FinovaXAudio } from '@/utils/audio'
import { extractApiError, formatDate } from '@/utils/format'

const QUICK_PROMPTS = [
  'Summarize key revenue and profitability metrics across my uploaded documents.',
  'Identify liquidity, leverage ratios, or debt risks from the financial statements.',
  'What compliance or variance items require management attention?',
]

export function ChatPage() {
  const queryClient = useQueryClient()
  const [selectedDocId, setSelectedDocId] = useState<string>('all')
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<MessageItem[]>([])
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null)
  const [inputText, setInputText] = useState('')
  const [sending, setSending] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [showThreads, setShowThreads] = useState(false)

  const { data: docsData } = useQuery({
    queryKey: ['documents'],
    queryFn: listDocuments,
  })
  const completedDocs = (docsData?.documents ?? []).filter((d) => d.status === 'completed')

  const { data: convsData } = useQuery({
    queryKey: ['chat-conversations'],
    queryFn: listConversations,
  })
  const conversations = convsData?.conversations ?? []

  useEffect(() => {
    if (!conversationId && conversations.length > 0 && messages.length === 0) {
      loadConversation(conversations[0].id)
    }
  }, [conversations.length])

  async function loadConversation(id: string) {
    FinovaXAudio.playClick()
    setErrorMsg(null)
    try {
      const data = await getConversationMessages(id)
      setConversationId(id)
      setMessages(data.messages)
      const lastWithCits = [...data.messages].reverse().find((m) => m.citations && m.citations.length > 0)
      setActiveCitation(lastWithCits?.citations?.[0] ?? null)
      setShowThreads(false)
    } catch (err) {
      setErrorMsg(extractApiError(err))
    }
  }

  function handleNewThread() {
    FinovaXAudio.playClick()
    setConversationId(null)
    setMessages([])
    setActiveCitation(null)
    setErrorMsg(null)
  }

  async function submitQuestion(text: string) {
    const clean = text.trim()
    if (!clean || sending) return
    FinovaXAudio.playClick()
    setErrorMsg(null)
    setSending(true)

    const optimisticUser: MessageItem = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: clean,
      citations: null,
      agents_involved: null,
      confidence: null,
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optimisticUser])
    setInputText('')

    try {
      const res = await sendChatQuery({
        query: clean,
        conversation_id: conversationId,
        document_ids: selectedDocId === 'all' ? undefined : [selectedDocId],
      })
      FinovaXAudio.playAiDone()
      setConversationId(res.conversation_id)
      const assistantMsg: MessageItem = {
        id: res.message_id,
        role: 'assistant',
        content: res.answer,
        citations: res.citations,
        agents_involved: res.agents_involved,
        confidence: null,
        created_at: new Date().toISOString(),
      }
      setMessages((prev) => [...prev, assistantMsg])
      if (res.citations && res.citations.length > 0) {
        setActiveCitation(res.citations[0])
      }
      queryClient.invalidateQueries({ queryKey: ['chat-conversations'] })
    } catch (err) {
      FinovaXAudio.playError()
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id))
      setInputText(clean)
      setErrorMsg(extractApiError(err))
    } finally {
      setSending(false)
    }
  }

  function onSubmitForm(e: FormEvent) {
    e.preventDefault()
    submitQuestion(inputText)
  }

  return (
    <div className="flex flex-col min-h-screen">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-surface-container-lowest/95 backdrop-blur-sm border-b border-outline-variant/50 px-gutter-lg py-gutter-md">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg text-on-surface">Grounded RAG Chat</h1>
            <p className="font-body text-body-sm text-on-surface-variant">
              Multi-agent financial reasoning anchored directly to your tenant-isolated filings.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <button
              type="button"
              onClick={() => {
                FinovaXAudio.playClick()
                setShowThreads((v) => !v)
              }}
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-lg hover:bg-surface-container-low cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                history
              </span>
              <span>Threads ({conversations.length})</span>
            </button>

            <div>
              <label htmlFor="corpus-scope" className="sr-only">
                Select document corpus scope
              </label>
              <select
                id="corpus-scope"
                value={selectedDocId}
                onChange={(e) => {
                  FinovaXAudio.playClick()
                  setSelectedDocId(e.target.value)
                }}
                className="rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-lg py-gutter-sm pl-gutter-md pr-8 focus:border-primary focus:ring-1 focus:ring-primary max-w-[240px]"
              >
                <option value="all">All Indexed Filings ({completedDocs.length})</option>
                {completedDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.original_filename}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleNewThread}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm bg-primary text-on-primary rounded font-label text-label-lg shadow-sm hover:bg-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-colors duration-state-change cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                add_comment
              </span>
              <span>New Thread</span>
            </button>
          </div>
        </div>

        {/* Collapsible Thread History Strip */}
        {showThreads && (
          <div className="max-w-7xl mx-auto mt-gutter-md pt-gutter-sm border-t border-outline-variant/40 flex flex-wrap gap-gutter-xs">
            {conversations.length === 0 ? (
              <span className="font-body text-body-sm text-on-surface-variant">No prior conversation threads yet.</span>
            ) : (
              conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => loadConversation(c.id)}
                  className={`px-gutter-md py-1 rounded-full font-label text-label-sm border cursor-pointer transition-colors ${
                    conversationId === c.id
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-container-low text-on-surface border-outline-variant/50 hover:bg-surface-container'
                  }`}
                >
                  {c.title || `Thread ${c.id.slice(0, 6)}`}
                </button>
              ))
            )}
          </div>
        )}
      </header>

      {/* Main Split */}
      <main className="flex-1 px-gutter-lg py-gutter-lg">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
          {/* Left 8 Cols: Grounded Chat Stream */}
          <section aria-label="Audit intelligence conversation" className="lg:col-span-8 flex flex-col gap-gutter-md min-w-0">
            <div className="rounded-md bg-surface-container-lowest border border-outline-variant/40 p-gutter-md shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <div className="flex items-center gap-gutter-sm">
                  <span className="inline-flex items-center gap-1.5 px-gutter-sm py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label text-label-sm">
                    <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                      verified
                    </span>
                    <span>Zero-Hallucination Grounded RAG</span>
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface-variant">
                    {completedDocs.length} Docs Indexed
                  </span>
                </div>
                {completedDocs.length === 0 && (
                  <Link to="/documents" className="font-label text-label-sm text-accent hover:underline">
                    Upload documents first →
                  </Link>
                )}
              </div>
            </div>

            {errorMsg && (
              <div role="alert" className="rounded-md bg-error-container text-on-error-container border border-error/30 px-gutter-md py-gutter-sm font-body text-body-sm">
                {errorMsg}
              </div>
            )}

            {/* Messages Thread */}
            <div className="flex flex-col gap-gutter-md">
              {messages.length === 0 ? (
                <div className="rounded-md bg-surface-container-lowest border border-outline-variant/40 p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
                  <span className="material-symbols-outlined text-[32px] text-primary" aria-hidden="true">
                    forum
                  </span>
                  <h2 className="font-headline text-headline-md text-on-surface">Ask a Financial Question</h2>
                  <p className="font-body text-body-md text-on-surface-variant max-w-md">
                    Queries retrieve verified passages from your indexed filings and display source citations with retrieval confidence scores.
                  </p>
                </div>
              ) : (
                messages.map((msg) =>
                  msg.role === 'user' ? (
                    <article
                      key={msg.id}
                      className="self-end max-w-2xl rounded-md bg-primary text-on-primary p-gutter-md shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-4 mb-1">
                        <span className="font-label text-label-sm text-primary-container/85">Auditor Query</span>
                        {msg.created_at && (
                          <span className="font-mono text-[11px] text-primary-container/70">
                            {formatDate(msg.created_at)}
                          </span>
                        )}
                      </div>
                      <p className="font-body text-body-md whitespace-pre-wrap">{msg.content}</p>
                    </article>
                  ) : (
                    <article
                      key={msg.id}
                      className="rounded-md bg-surface-container-lowest border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                        <div className="flex items-center gap-gutter-sm">
                          <span className="w-7 h-7 rounded bg-primary text-on-primary flex items-center justify-center font-headline text-label-sm">
                            FX
                          </span>
                          <span className="font-label text-label-lg text-on-surface">FinovaX Audit Synthesizer</span>
                        </div>
                        <span className="px-gutter-sm py-0.5 rounded-full bg-success-container text-on-success-container font-mono text-mono-sm">
                          {msg.citations?.length ?? 0} Citation{msg.citations?.length === 1 ? '' : 's'}
                        </span>
                      </div>

                      <div className="font-body text-body-md text-on-surface whitespace-pre-wrap leading-relaxed">
                        {msg.content}
                      </div>

                      {msg.agents_involved && msg.agents_involved.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {msg.agents_involved.map((ag) => (
                            <span
                              key={ag}
                              className="px-2 py-0.5 rounded bg-surface-container-low font-mono text-[11px] text-on-surface-variant"
                            >
                              {ag}
                            </span>
                          ))}
                        </div>
                      )}

                      {msg.citations && msg.citations.length > 0 && (
                        <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs border-t border-outline-variant/30">
                          {msg.citations.map((c, idx) => {
                            const isSelected = activeCitation?.citation_id === c.citation_id && activeCitation?.chunk_id === c.chunk_id
                            const loc = c.page_number
                              ? `p.${c.page_number}`
                              : c.sheet_name
                                ? `${c.sheet_name}${c.row_range ? ` · ${c.row_range}` : ''}`
                                : 'Passage'
                            return (
                              <button
                                key={`${c.citation_id}-${idx}`}
                                type="button"
                                onClick={() => {
                                  FinovaXAudio.playClick()
                                  setActiveCitation(c)
                                }}
                                className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded-full font-mono text-mono-sm transition-colors duration-state-change cursor-pointer ${
                                  isSelected
                                    ? 'bg-primary-container text-on-primary-container ring-1 ring-primary'
                                    : 'bg-surface-container text-on-surface-variant hover:bg-primary hover:text-on-primary'
                                }`}
                              >
                                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                                  fact_check
                                </span>
                                <span>
                                  [{idx + 1}] {c.document_name} · {loc}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </article>
                  )
                )
              )}

              {sending && (
                <div className="rounded-md bg-surface-container-lowest border border-outline-variant/40 p-gutter-md flex items-center gap-gutter-sm text-on-surface-variant">
                  <span className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                  <span className="font-body text-body-sm">Retrieving evidence and verifying groundedness…</span>
                </div>
              )}
            </div>

            {/* Suggested Prompts & Composer */}
            <div className="rounded-md bg-surface-container-lowest border border-outline-variant/40 p-gutter-md shadow-sm flex flex-col gap-gutter-sm">
              <div className="flex flex-wrap items-center gap-gutter-xs">
                <span className="font-label text-label-sm text-on-surface-variant mr-1">Quick queries:</span>
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sending}
                    onClick={() => submitQuestion(q)}
                    className="px-gutter-sm py-0.5 rounded-full bg-surface-container-low border border-outline-variant/40 text-on-surface-variant hover:text-primary font-label text-label-sm cursor-pointer transition-colors duration-state-change"
                  >
                    {q.length > 42 ? `${q.slice(0, 42)}…` : q}
                  </button>
                ))}
              </div>

              <form onSubmit={onSubmitForm} className="flex items-end gap-gutter-sm">
                <div className="flex-1">
                  <label htmlFor="chat-input" className="sr-only">
                    Ask a grounded audit question
                  </label>
                  <input
                    id="chat-input"
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    disabled={sending}
                    placeholder="Ask about revenue, ratios, risks, or audit provenance..."
                    className="w-full rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-body text-body-md px-gutter-md py-gutter-sm focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sending || !inputText.trim()}
                  className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm bg-primary text-on-primary rounded font-label text-label-lg hover:bg-secondary disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary transition-colors duration-state-change cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    send
                  </span>
                  <span>{sending ? 'Sending…' : 'Ask'}</span>
                </button>
              </form>
            </div>
          </section>

          {/* Right 4 Cols: Citation Provenance Panel */}
          <aside
            aria-label="Citation provenance inspector"
            className="lg:col-span-4 rounded-md bg-surface-container-lowest border border-outline-variant/40 p-gutter-lg shadow-sm flex flex-col gap-gutter-md lg:sticky lg:top-24"
          >
            <div className="flex items-center justify-between gap-gutter-sm border-b border-outline-variant/30 pb-gutter-sm">
              <div className="min-w-0">
                <h2 className="font-headline text-headline-md text-on-surface truncate">Citation Provenance</h2>
                <p className="font-body text-body-sm text-on-surface-variant">Verified source excerpt</p>
              </div>
              {activeCitation && (
                <span className="px-gutter-sm py-0.5 rounded-full bg-success-container text-on-success-container font-mono text-mono-sm tabular-nums shrink-0">
                  {Math.round(activeCitation.retrieval_score * 100)}% match
                </span>
              )}
            </div>

            {activeCitation ? (
              <>
                <div className="flex flex-col gap-gutter-xs min-w-0">
                  <span className="font-label text-label-sm text-on-surface-variant">Source Document</span>
                  <p className="font-label text-label-lg text-primary truncate" title={activeCitation.document_name}>
                    {activeCitation.document_name}
                  </p>
                  <p className="font-mono text-mono-sm text-on-surface-variant">
                    {activeCitation.page_number ? `Page ${activeCitation.page_number}` : ''}
                    {activeCitation.sheet_name ? `${activeCitation.page_number ? ' · ' : ''}Sheet: ${activeCitation.sheet_name}` : ''}
                    {activeCitation.row_range
                      ? ` · ${/row/i.test(activeCitation.row_range) ? activeCitation.row_range : `Rows ${activeCitation.row_range}`}`
                      : ''}
                    {!activeCitation.page_number && !activeCitation.sheet_name && !activeCitation.row_range
                      ? activeCitation.document_type.toUpperCase()
                      : ''}
                  </p>
                </div>

                <div className="p-gutter-md rounded bg-surface-container-low border border-outline-variant/40 max-h-72 overflow-y-auto">
                  <span className="font-label text-label-sm text-on-surface-variant block mb-1">
                    Extracted Passage
                  </span>
                  <p className="font-body text-body-sm text-on-surface whitespace-pre-wrap leading-relaxed">
                    {activeCitation.passage_text}
                  </p>
                </div>

                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-sm text-on-surface-variant">Chunk ID</span>
                  <code className="font-mono text-mono-sm text-on-surface-variant break-all">
                    {activeCitation.chunk_id}
                  </code>
                </div>
              </>
            ) : (
              <p className="font-body text-body-sm text-on-surface-variant py-gutter-md">
                Click any citation chip inside an assistant response to inspect the exact retrieved passage, coordinates, and similarity score.
              </p>
            )}

            <Link
              to="/documents"
              onClick={() => FinovaXAudio.playClick()}
              className="inline-flex items-center justify-center gap-gutter-xs w-full px-gutter-md py-gutter-sm rounded bg-surface-container text-primary hover:bg-primary-container font-label text-label-lg transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                folder_open
              </span>
              <span>Open in Document Vault</span>
            </Link>
          </aside>
        </div>
      </main>
    </div>
  )
}
