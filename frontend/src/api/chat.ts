import apiClient from './client'
import type { ChatRequest, ChatResponse, ConversationSummary, MessageItem } from '@/types/api'

export async function sendChatQuery(data: ChatRequest): Promise<ChatResponse> {
  const res = await apiClient.post<ChatResponse>('/api/chat/query', data)
  return res.data
}

export async function listConversations(): Promise<{ conversations: ConversationSummary[] }> {
  const res = await apiClient.get<{ conversations: ConversationSummary[] }>('/api/chat/conversations')
  return res.data
}

export async function getConversationMessages(
  conversationId: string
): Promise<{ conversation_id: string; title: string | null; messages: MessageItem[] }> {
  const res = await apiClient.get<{
    conversation_id: string
    title: string | null
    messages: MessageItem[]
  }>(`/api/chat/conversations/${conversationId}/messages`)
  return res.data
}
