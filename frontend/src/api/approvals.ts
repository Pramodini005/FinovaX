import apiClient from './client'
import type { ApprovalResponse, ApprovalActionRequest } from '@/types/api'

export async function getRawPendingApprovals(): Promise<ApprovalResponse[]> {
  const res = await apiClient.get<ApprovalResponse[]>('/api/approvals/pending')
  return res.data
}

export async function actionApproval(
  id: string,
  data: ApprovalActionRequest
): Promise<ApprovalResponse> {
  const res = await apiClient.post<ApprovalResponse>(`/api/approvals/${id}/action`, data)
  return res.data
}
