import apiClient from './client'
import type { AnalyticsResponse } from '@/types/api'

export interface HistoricalPeriodData {
  period: string
  revenue: number | null
  expenses: number | null
  profit: number | null
  gross_profit: number | null
  operating_profit: number | null
  total_assets: number | null
  total_liabilities: number | null
  total_equity: number | null
  total_debt: number | null
  cash: number | null
  profit_margin: number | null
  debt_to_equity: number | null
  entity_name: string
}

export interface AuditEvidenceResponse {
  entity_name: string
  period: string
  metric_name: string
  metric_label: string
  value: number
  formatted_value: string
  unit: string
  confidence: number
  confidence_percent: string
  document_name: string
  location: string
  source_page?: number | null
  highlight_text: string
  raw_snippet: string
  extraction_method: string
  audit_hash: string
  calculation_formula?: string
  components?: AuditEvidenceResponse[]
}

export async function getAnalytics(): Promise<AnalyticsResponse> {
  const res = await apiClient.get<AnalyticsResponse>('/api/analytics/')
  return res.data
}

export async function getEntities(): Promise<string[]> {
  const { data } = await apiClient.get<string[]>('/api/analytics/entities')
  return data
}

export async function getHistoricalAnalytics(entityName?: string): Promise<HistoricalPeriodData[]> {
  const params = entityName ? { entity_name: entityName } : {}
  const { data } = await apiClient.get<HistoricalPeriodData[]>('/api/analytics/historical', {
    params,
  })
  return data
}

export async function downloadExecutivePdf(entityName?: string): Promise<void> {
  const params = entityName ? { entity_name: entityName } : {}
  const res = await apiClient.get('/api/analytics/export-pdf', {
    params,
    responseType: 'blob',
  })
  const blob = new Blob([res.data], { type: 'application/pdf' })
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const cleanName = (entityName || 'Entity').replace(/[^a-zA-Z0-9_-]/g, '_')
  a.download = `FinovaX_Executive_Dossier_${cleanName}.pdf`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
}

export async function getAuditEvidence(
  entityName: string,
  period: string,
  metric: string
): Promise<AuditEvidenceResponse> {
  const { data } = await apiClient.get<AuditEvidenceResponse>('/api/analytics/evidence', {
    params: {
      entity_name: entityName,
      period,
      metric,
    },
  })
  return data
}
