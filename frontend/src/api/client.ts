import axios, { type InternalAxiosRequestConfig } from 'axios'
import { useAuthStore } from '@/store/authStore'

const CONFIGURED_API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')
export const IS_VERCEL_HOST =
  typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app')
export const DIRECT_RENDER_URL = CONFIGURED_API_URL || 'https://finovax-tn4h.onrender.com'

// On Vercel, prefer same-origin `/api/*` rewrite (configured in vercel.json) so
// friend/campus networks or ad-blockers that block `*.onrender.com` never trigger
// cross-origin "Network Error", while still allowing direct fallback if needed.
const API_BASE = IS_VERCEL_HOST ? '' : CONFIGURED_API_URL

let lastWarmPingAt = 0

export function warmBackend(force = false): Promise<void> {
  const now = Date.now()
  if (!force && now - lastWarmPingAt < 90_000) {
    return Promise.resolve()
  }
  lastWarmPingAt = now
  const target = IS_VERCEL_HOST
    ? `${DIRECT_RENDER_URL}/api/health`
    : `${API_BASE}/api/health`
  return axios
    .get(target, { timeout: 65_000 })
    .then(() => undefined)
    .catch(() => undefined)
}

type RetryableConfig = InternalAxiosRequestConfig & {
  _retried?: boolean
  _retryCount?: number
}

export const apiClient = axios.create({
  baseURL: API_BASE,
  headers: { 'Content-Type': 'application/json' },
  timeout: 600_000,
})

apiClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config as RetryableConfig | undefined
    const status = error.response?.status

    // Retry up to 2 times on Render cold-start / proxy timeout / transient network glitch
    const retryCount = config?._retryCount ?? (config?._retried ? 1 : 0)
    if (config && retryCount < 2) {
      const isNetworkOrGatewayError =
        !error.response || status === 502 || status === 503 || status === 504 || status === 413
      const isHealthPing = config.url?.includes('/api/health')

      if (isNetworkOrGatewayError && !isHealthPing) {
        config._retryCount = retryCount + 1
        config._retried = true

        // First retry on Vercel: switch to direct Render backend to bypass Vercel proxy size/timeout limits.
        if (IS_VERCEL_HOST && (config.baseURL ?? '') === '') {
          config.baseURL = DIRECT_RENDER_URL
          return apiClient.request(config)
        }

        // Wait briefly for Render wake-up/deploy transition, then retry cleanly.
        await new Promise((resolve) => setTimeout(resolve, 2500))
        return apiClient.request(config)
      }
    }

    if (status === 401) {
      useAuthStore.getState().logout()
      const authPages = ['/login', '/register', '/forgot-password', '/reset-password']
      const path = window.location.pathname
      if (path !== '/' && path !== '/home' && !authPages.some((p) => path.startsWith(p))) {
        window.location.href = '/login'
      }
    }
    return Promise.reject(error)
  }
)

export default apiClient
