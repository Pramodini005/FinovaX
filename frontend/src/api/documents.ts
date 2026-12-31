import apiClient from './client'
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
  const res = await apiClient.post<DocumentResponse>('/api/documents/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return res.data
}

export async function deleteDocument(id: string): Promise<void> {
  await apiClient.delete(`/api/documents/${id}`)
}
