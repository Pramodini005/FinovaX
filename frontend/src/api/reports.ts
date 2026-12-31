import apiClient from './client'
import type { ReportResponse } from '@/types/api'

export async function listReports(): Promise<ReportResponse[]> {
  const res = await apiClient.get<ReportResponse[]>('/api/reports/')
  return res.data
}

export async function getReportHtml(workflowId: string): Promise<string> {
  const res = await apiClient.get<string>(`/api/reports/${workflowId}/html`, {
    responseType: 'text',
  })
  return res.data
}

export async function downloadReportHtmlBlob(
  workflowId: string,
  entityName?: string | null
): Promise<void> {
  const res = await apiClient.get(`/api/reports/${workflowId}/download`, {
    responseType: 'blob',
  })
  const blob = new Blob([res.data], { type: 'text/html;charset=utf-8' })
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const cleanName = (entityName || 'Report').replace(/[^a-zA-Z0-9_-]/g, '_')
  a.download = `FinovaX_Report_${cleanName}_${workflowId.slice(0, 8)}.html`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
}

export async function downloadWorkflowPdf(
  workflowId: string,
  entityName?: string | null
): Promise<void> {
  const res = await apiClient.get(`/api/reports/${workflowId}/pdf`, {
    responseType: 'blob',
  })
  const blob = new Blob([res.data], { type: 'application/pdf' })
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const cleanName = (entityName || 'Report').replace(/[^a-zA-Z0-9_-]/g, '_')
  a.download = `FinovaX_Executive_Report_${cleanName}_${workflowId.slice(0, 8)}.pdf`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
}
