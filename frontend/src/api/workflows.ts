import apiClient, { DIRECT_RENDER_URL, IS_VERCEL_HOST } from './client'
import type {
  WorkflowStartRequest,
  WorkflowResponse,
  WorkflowListItem,
  WorkflowPreviewResponse,
  PendingFindingApproval,
} from '@/types/api'

export async function listWorkflows(): Promise<WorkflowListItem[]> {
  const res = await apiClient.get<WorkflowListItem[]>('/api/workflows/')
  return res.data
}

export async function previewWorkflowData(
  documentIds: string[],
  periodLabels?: string[]
): Promise<WorkflowPreviewResponse> {
  const params = new URLSearchParams()
  documentIds.forEach((id) => params.append('document_ids', id))
  if (periodLabels && periodLabels.length > 0) {
    periodLabels.forEach((p) => params.append('period_labels', p))
  }
  const res = await apiClient.get<WorkflowPreviewResponse>(
    `/api/workflows/preview?${params.toString()}`
  )
  return res.data
}

export async function startWorkflow(data: WorkflowStartRequest): Promise<WorkflowResponse> {
  const res = await apiClient.post<WorkflowResponse>('/api/workflows/start', data, {
    ...(IS_VERCEL_HOST ? { baseURL: DIRECT_RENDER_URL } : {}),
  })
  return res.data
}

export async function getWorkflow(id: string): Promise<WorkflowResponse> {
  const res = await apiClient.get<WorkflowResponse>(`/api/workflows/${id}`)
  return res.data
}

export async function resumeWorkflow(id: string): Promise<WorkflowResponse> {
  const res = await apiClient.post<WorkflowResponse>(`/api/workflows/${id}/resume`)
  return res.data
}

export async function getPendingApprovals(): Promise<PendingFindingApproval[]> {
  const res = await apiClient.get<PendingFindingApproval[]>('/api/workflows/approvals')
  return res.data
}

export async function approveFinding(
  findingId: string,
  approved: boolean,
  feedback?: string,
  action?: 'APPROVED' | 'REJECTED' | 'NEEDS_REVISION'
): Promise<{ status: string; action: string }> {
  const res = await apiClient.post<{ status: string; action: string }>(
    `/api/workflows/approvals/${findingId}`,
    { approved, feedback, action }
  )
  return res.data
}
