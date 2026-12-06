// API TypeScript types matching backend Pydantic schemas exactly

// ─── Auth ───────────────────────────────────────────────────────────────────

export interface UserResponse {
  id: string
  email: string
  username: string
  full_name: string | null
  is_active: boolean
  created_at: string
}

export interface TokenResponse {
  access_token: string
  token_type?: string
  user: UserResponse
}

export interface UserRegister {
  email: string
  username: string
  password: string
  full_name?: string
}

export interface UserLogin {
  email: string
  password: string
}

export interface ForgotPasswordRequest {
  email: string
}

export interface ResetPasswordRequest {
  token: string
  new_password: string
}

export interface VerifyResetTokenResponse {
  valid: boolean
  email?: string | null
  detail?: string | null
}

export interface MessageResponse {
  message: string
  detail?: string | null
  reset_url?: string | null
}


// ─── Documents ──────────────────────────────────────────────────────────────

export type DocumentStatus = 'pending' | 'processing' | 'completed' | 'failed'

export interface DocumentResponse {
  id: string
  filename: string
  original_filename: string
  document_type: string
  file_size: number
  status: DocumentStatus
  total_chunks: number
  total_pages: number | null
  entity_name: string | null
  reporting_period: string | null
  error_message: string | null
  created_at: string
}

export interface DocumentListResponse {
  documents: DocumentResponse[]
  total: number
}

// ─── Citations ──────────────────────────────────────────────────────────────

export interface Citation {
  citation_id: string
  document_id: string
  document_name: string
  document_type: string
  page_number: number | null
  sheet_name: string | null
  row_range: string | null
  chunk_id: string
  passage_text: string
  retrieval_score: number
}

// ─── Chat ────────────────────────────────────────────────────────────────────

export interface ChatRequest {
  query: string
  conversation_id?: string | null
  document_ids?: string[] | null
}

export interface ChatResponse {
  answer: string
  citations: Citation[]
  conversation_id: string
  message_id: string
  agents_involved: string[]
  workflow_summary: string[]
}

export interface ConversationSummary {
  id: string
  title: string | null
  created_at: string | null
  updated_at: string | null
}

export interface MessageItem {
  id: string
  role: 'user' | 'assistant'
  content: string
  citations: Citation[] | null
  agents_involved: string[] | null
  confidence: Record<string, unknown> | null
  created_at: string | null
}

// ─── Workflows ───────────────────────────────────────────────────────────────

export type WorkflowStatus = 'running' | 'awaiting_approval' | 'completed' | 'failed'

export interface WorkflowStartRequest {
  query: string
  entity_name: string
  period_labels: string[]
  document_ids: string[]
}

export interface PeriodPreview {
  record_count: number
  fields: Record<string, number>
  hint_only?: boolean
}

export interface WorkflowPreviewResponse {
  entity_name: string
  periods: Record<string, PeriodPreview>
  ready: boolean
  hint_financial_docs?: string[] | null
}

export interface WorkflowFinding {
  id: string
  title: string
  description: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  citations: string[]
}

export interface WorkflowDocument {
  id: string
  original_filename: string
}

export interface WorkflowExecutionLogEntry {
  timestamp: string
  agent: string
  message: string
}

export interface WorkflowResponse {
  id: string
  status: WorkflowStatus
  query: string
  entity_name?: string | null
  steps_completed: string[]
  report_html: string | null
  state_data?: Record<string, any> | null
  created_at?: string | null
  findings: WorkflowFinding[]
  documents: WorkflowDocument[]
  execution_log: WorkflowExecutionLogEntry[]
}

// ─── Approvals ───────────────────────────────────────────────────────────────

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_REVISION'

export interface ApprovalResponse {
  id: string
  finding_id: string
  status: ApprovalStatus
  reviewer_notes: string | null
}

export interface ApprovalActionRequest {
  action: ApprovalStatus
  reviewer_notes?: string
}

// ─── Reports ─────────────────────────────────────────────────────────────────

export interface ReportResponse {
  id: string
  workflow_id: string
  status: string
  created_at?: string | null
  entity_name?: string | null
  period_label?: string | null
}

// ─── Analytics ───────────────────────────────────────────────────────────────

export interface AnalyticsResponse {
  total_workflows: number
  total_documents: number
  total_findings: number
  pending_approvals: number
  status: string
}

// ─── API Errors ──────────────────────────────────────────────────────────────

export interface ApiError {
  detail: string | { msg: string; type: string }[]
}
