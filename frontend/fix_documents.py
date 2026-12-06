with open('src/api/documents.ts', 'r', encoding='utf-8') as f:
    content = f.read()

target = '''  const res = await apiClient.post<DocumentResponse>('/api/documents/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })'''

replacement = '''  const res = await apiClient.post<DocumentResponse>('/api/documents/upload', formData)'''

new_content = content.replace(target, replacement)

with open('src/api/documents.ts', 'w', encoding='utf-8') as f:
    f.write(new_content)
