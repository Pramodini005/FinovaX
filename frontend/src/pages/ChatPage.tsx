import { useState, useRef, useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Send, Loader2, BookOpen, ChevronDown, ChevronUp, Shield, Cpu, User } from 'lucide-react'
import { sendChatQuery } from '@/api/chat'
import type { Citation } from '@/types/api'
import { cn } from '@/utils/cn'
import { extractApiError } from '@/utils/format'

function CitationBadge({ citation }: { citation: Citation }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2">
      <button
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-md bg-surface border border-white/[0.05] hover:border-accent-cyan/30 text-fv-secondary hover:text-fv-primary transition-colors"
      >
        <BookOpen className="w-3 h-3 text-accent-cyan" />
        <span className="truncate max-w-[200px] sm:max-w-[300px]">[{citation.citation_id}] {citation.document_name}</span>
        {open ? <ChevronUp className="w-3 h-3 ml-1" /> : <ChevronDown className="w-3 h-3 ml-1" />}
      </button>
      {open && (
        <div className="mt-2 p-3 rounded-lg bg-base border border-white/[0.04] text-xs text-fv-muted space-y-1.5 relative overflow-hidden">
          <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-accent-cyan/30" />
          <div className="flex flex-wrap gap-x-4 gap-y-1 mb-2 text-[10px] uppercase tracking-wider font-semibold text-fv-faint">
            {citation.page_number != null && <span>Page {citation.page_number}</span>}
            {citation.sheet_name && <span>Sheet: {citation.sheet_name}</span>}
            <span>Relevance: {((1 - citation.retrieval_score) * 100).toFixed(1)}%</span>
          </div>
          <p className="text-fv-secondary italic leading-relaxed text-[13px] border-l border-white/[0.05] pl-3 py-1">
            "{citation.passage_text}"
          </p>
        </div>
      )}
    </div>
  )
}

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  citations?: Citation[]
  agents?: string[]
}

export function ChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [conversationId, setConversationId] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const mutation = useMutation({
    mutationFn: sendChatQuery,
    onSuccess: (res) => {
      setConversationId(res.conversation_id)
      setMessages((prev) => [
        ...prev,
        {
          id: res.message_id,
          role: 'assistant',
          content: res.answer,
          citations: res.citations,
          agents: res.agents_involved,
        },
      ])
    },
    onError: (err) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: `System Error: ${extractApiError(err)}`,
        },
      ])
    },
  })

  const handleSend = () => {
    const q = input.trim()
    if (!q || mutation.isPending) return
    setInput('')
    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, role: 'user', content: q },
    ])
    mutation.mutate({ query: q, conversation_id: conversationId })
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] max-w-5xl mx-auto">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 lg:px-8 py-8 space-y-8 relative">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center animate-fade-in">
            <div className="w-16 h-16 rounded-2xl bg-surface border border-white/[0.05] flex items-center justify-center mb-6 shadow-[0_0_30px_rgba(76,201,240,0.1)]">
              <Cpu className="w-8 h-8 text-accent-cyan" />
            </div>
            <h3 className="text-xl font-bold text-fv-primary tracking-tight">Intelligence Terminal</h3>
            <p className="text-[13px] text-fv-muted mt-2 max-w-md leading-relaxed">
              Query the secure knowledge base. The AI engine cross-references all ingested documents and provides strictly cited, evidence-grounded answers.
            </p>
            <div className="flex items-center justify-center gap-6 mt-8 p-4 rounded-xl bg-surface/50 border border-white/[0.03]">
              <div className="flex flex-col items-center gap-1.5">
                <Shield className="w-4 h-4 text-emerald-400" />
                <span className="text-[10px] uppercase font-semibold tracking-wider text-fv-faint">Secure Enclave</span>
              </div>
              <div className="w-px h-8 bg-white/[0.05]" />
              <div className="flex flex-col items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-accent-cyan" />
                <span className="text-[10px] uppercase font-semibold tracking-wider text-fv-faint">Source Cited</span>
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => (
            <div
              key={msg.id}
              className={cn('flex w-full', msg.role === 'user' ? 'justify-end' : 'justify-start', 'animate-fade-up')}
              style={{ animationDelay: `${Math.min(idx * 50, 300)}ms` }}
            >
              <div className={cn(
                'flex gap-4 max-w-[85%]',
                msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'
              )}>
                {/* Avatar */}
                <div className="shrink-0 mt-1">
                  {msg.role === 'user' ? (
                    <div className="w-8 h-8 rounded-full bg-surface border border-white/10 flex items-center justify-center">
                      <User className="w-4 h-4 text-fv-secondary" />
                    </div>
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-400 to-cyan-500 shadow-emerald flex items-center justify-center">
                      <Cpu className="w-4 h-4 text-[#04110D]" />
                    </div>
                  )}
                </div>
                
                {/* Message Bubble */}
                <div
                  className={cn(
                    'rounded-2xl px-5 py-4 text-[14px] leading-relaxed shadow-sm',
                    msg.role === 'user'
                      ? 'bg-surface border border-white/[0.05] text-fv-primary rounded-tr-sm'
                      : 'bg-elevated border border-white/[0.08] text-fv-primary rounded-tl-sm'
                  )}
                >
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                  
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-white/[0.05]">
                      <p className="text-[10px] font-semibold uppercase tracking-widest text-fv-faint mb-2">Verified Sources</p>
                      <div className="flex flex-col gap-1">
                        {msg.citations.map((c) => (
                          <CitationBadge key={c.citation_id} citation={c} />
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {msg.agents && msg.agents.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {msg.agents.map(a => (
                        <span key={a} className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-white/[0.03] text-fv-faint border border-white/[0.05]">
                          Agent: {a}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))
        )}

        {mutation.isPending && (
          <div className="flex justify-start animate-fade-in">
             <div className="flex gap-4 max-w-[85%]">
                <div className="shrink-0 mt-1">
                  <div className="w-8 h-8 rounded-full bg-surface border border-white/10 flex items-center justify-center">
                    <div className="w-4 h-4 rounded-full border-2 border-accent-emerald/30 border-t-accent-emerald animate-spin" />
                  </div>
                </div>
                <div className="rounded-2xl rounded-tl-sm px-5 py-4 bg-elevated border border-white/[0.05] flex items-center gap-3 shadow-sm">
                  <Loader2 className="w-4 h-4 animate-spin text-accent-cyan" />
                  <span className="text-[13px] font-medium text-fv-muted">Synthesizing intelligence…</span>
                </div>
             </div>
          </div>
        )}

        <div ref={bottomRef} className="h-4" />
      </div>

      {/* Input Area */}
      <div className="shrink-0 px-4 lg:px-8 pb-6 pt-2 bg-base z-10">
        <div className="relative max-w-4xl mx-auto flex items-end gap-3 p-1.5 rounded-2xl bg-surface border border-white/[0.08] focus-within:border-accent-cyan/50 focus-within:shadow-[0_0_20px_rgba(76,201,240,0.1)] transition-all">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={mutation.isPending}
            placeholder="Query financial statements, analyze risk exposure, verify compliance…"
            rows={1}
            className="flex-1 resize-none px-4 py-3 bg-transparent text-fv-primary placeholder:text-fv-faint text-[14px] focus:outline-none disabled:opacity-50 min-h-[44px]"
            style={{ maxHeight: '160px', overflowY: 'auto' }}
          />
          <button
            onClick={handleSend}
            disabled={mutation.isPending || !input.trim()}
            className="flex items-center justify-center w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 hover:opacity-90 disabled:opacity-30 disabled:grayscale transition-all shrink-0 mb-0.5 mr-0.5 shadow-md"
            aria-label="Send query"
          >
            {mutation.isPending ? (
              <Loader2 className="w-5 h-5 text-[#04110D] animate-spin" />
            ) : (
              <Send className="w-4 h-4 text-[#04110D] ml-1" />
            )}
          </button>
        </div>
        <p className="text-[11px] text-fv-faint mt-3 text-center uppercase tracking-widest font-semibold">
          FINOVAX AI can make mistakes. Verify critical financial data.
        </p>
      </div>
    </div>
  )
}
