import apiClient from './client'
import type {
  TokenResponse,
  UserRegister,
  UserLogin,
  UserResponse,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  VerifyResetTokenResponse,
  MessageResponse,
} from '@/types/api'

export async function register(data: UserRegister): Promise<TokenResponse> {
  const res = await apiClient.post<TokenResponse>('/api/auth/register', data)
  return res.data
}

export async function login(data: UserLogin): Promise<TokenResponse> {
  const res = await apiClient.post<TokenResponse>('/api/auth/login', data)
  return res.data
}

export async function getMe(): Promise<UserResponse> {
  const res = await apiClient.get<UserResponse>('/api/auth/me')
  return res.data
}

export async function forgotPassword(data: ForgotPasswordRequest): Promise<MessageResponse> {
  const res = await apiClient.post<MessageResponse>('/api/auth/forgot-password', data)
  return res.data
}

export async function verifyResetToken(token: string): Promise<VerifyResetTokenResponse> {
  const res = await apiClient.get<VerifyResetTokenResponse>(
    `/api/auth/verify-reset-token?token=${encodeURIComponent(token)}`
  )
  return res.data
}

export async function resetPassword(data: ResetPasswordRequest): Promise<MessageResponse> {
  const res = await apiClient.post<MessageResponse>('/api/auth/reset-password', data)
  return res.data
}

export async function logoutApi(): Promise<MessageResponse> {
  const res = await apiClient.post<MessageResponse>('/api/auth/logout')
  return res.data
}
