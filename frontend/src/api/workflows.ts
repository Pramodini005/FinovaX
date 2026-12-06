import apiClient from './client'
import type { WorkflowStartRequest, WorkflowResponse, WorkflowPreviewResponse } from '@/types/api'

export async function previewWorkflowData(
  documentIds: string[],
  periodLabels?: string[]
): Promise<WorkflowPreviewResponse> {
  const params = new URLSearchParams()
  documentIds.forEach((id) => params.append('document_ids', id))
  if (periodLabels && periodLabels.length > 0) {
    periodLabels.forEach((p) => params.append('period_labels', p))
  }
  const res = await apiClient.get<WorkflowPreviewResponse>(`/api/workflows/preview?${params.toString()}`)
  return res.data
}

export async function startWorkflow(data: WorkflowStartRequest): Promise<WorkflowResponse> {
  const res = await apiClient.post<WorkflowResponse>('/api/workflows/start', data)
  return res.data
}

export async function getWorkflow(id: string): Promise<WorkflowResponse> {
  const res = await apiClient.get<WorkflowResponse>(`/api/workflows/${id}`)
  return res.data
}

export async function getPendingApprovals(): Promise<any[]> {
  const res = await apiClient.get<any[]>('/api/workflows/approvals')
  return res.data
}

export async function approveFinding(id: string, approved: boolean, feedback?: string): Promise<void> {
  await apiClient.post(`/api/workflows/approvals/${id}`, { approved, feedback })
}
