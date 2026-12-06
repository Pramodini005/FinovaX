import os

path = 'frontend/src/api/documents.ts'
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

old = '''export async function uploadDocument(file: File): Promise<DocumentResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const res = await apiClient.post<DocumentResponse>('/api/documents/upload', formData)
  return res.data
}'''

new = '''export async function uploadDocument(file: File): Promise<DocumentResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const res = await apiClient.post<DocumentResponse>('/api/documents/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
  return res.data
}'''

if old in content:
    content = content.replace(old, new)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(content)
    print("Replaced successfully")
else:
    print("Could not find the target string")
