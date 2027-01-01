import apiClient, { DIRECT_RENDER_URL, IS_VERCEL_HOST } from './client'
import type { DocumentListResponse, DocumentResponse } from '@/types/api'

export async function listDocuments(): Promise<DocumentListResponse> {
  const res = await apiClient.get<DocumentListResponse>('/api/documents/')
  return res.data
}

export async function getDocument(id: string): Promise<DocumentResponse> {
  const res = await apiClient.get<DocumentResponse>(`/api/documents/${id}`)
  return res.data
}

export async function uploadDocument(file: File): Promise<DocumentResponse> {
  const formData = new FormData()
  formData.append('file', file)
  // Bypass Vercel's 4.5MB serverless/rewrite body limit for larger files directly to Render
  const useDirectUpload = IS_VERCEL_HOST && file.size > 3_500_000
  const res = await apiClient.post<DocumentResponse>('/api/documents/upload', formData, {
    ...(useDirectUpload ? { baseURL: DIRECT_RENDER_URL } : {}),
    headers: { 'Content-Type': undefined },
  })
  return res.data
}

export async function deleteDocument(id: string): Promise<void> {
  await apiClient.delete(`/api/documents/${id}`)
}
