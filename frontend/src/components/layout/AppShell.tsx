import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@/store/authStore'
import { getMe, logoutApi } from '@/api/auth'
import { getAnalytics } from '@/api/analytics'
import { FinovaXAudio, isSoundEnabled, toggleSoundEnabled } from '@/utils/audio'

interface NavItem {
  to: string
  label: string
  icon: string
  badge?: number
}

export function AppShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, token, setUser, logout } = useAuthStore()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled())

  useEffect(() => {
    const onSoundChange = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled: boolean }>).detail
      if (detail && typeof detail.enabled === 'boolean') {
        setSoundOn(detail.enabled)
      }
    }
    window.addEventListener('finovax:sound-changed', onSoundChange)
    return () => window.removeEventListener('finovax:sound-changed', onSoundChange)
  }, [])

  useEffect(() => {
    if (token && !user) {
      getMe()
        .then((u) => setUser(u))
        .catch(() => {})
    }
  }, [token, user, setUser])

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  const { data: analytics } = useQuery({
    queryKey: ['analytics-summary'],
    queryFn: getAnalytics,
    enabled: Boolean(token),
    staleTime: 15_000,
    refetchInterval: 30_000,
  })

  const pendingApprovals = analytics?.pending_approvals ?? 0

  const navItems: NavItem[] = [
    { to: '/overview', label: 'Financial Overview', icon: 'analytics' },
    { to: '/dashboard', label: 'Operations Dashboard', icon: 'dashboard' },
    { to: '/documents', label: 'Document Vault', icon: 'folder_managed' },
    { to: '/chat', label: 'Grounded RAG Chat', icon: 'forum' },
    { to: '/workflows', label: 'Agent Workflows', icon: 'account_tree' },
    {
      to: '/approvals',
      label: 'HITL Approvals',
      icon: 'verified_user',
      badge: pendingApprovals > 0 ? pendingApprovals : undefined,
    },
    { to: '/reports', label: 'Reports Archive', icon: 'description' },
    { to: '/settings', label: 'Settings', icon: 'settings' },
  ]

  const displayName = user?.full_name || user?.username || 'Authorized Auditor'
  const displayRole = user?.email || 'Institutional Session'
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'FX'

  async function handleLogout() {
    FinovaXAudio.playClick()
    try {
      await logoutApi()
    } catch {
      // clear client session even if token already expired
    }
    logout()
    navigate('/login')
  }

  function handleSoundToggle() {
    const next = toggleSoundEnabled()
    setSoundOn(next)
  }

  const sidebarContent = (
    <>
      <div>
        <div className="px-gutter-lg py-gutter-lg flex items-center justify-between border-b border-on-primary/10">
          <Link
            to="/home"
            className="flex items-center gap-gutter-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-on-primary rounded"
          >
            <div className="w-8 h-8 rounded bg-accent flex items-center justify-center text-on-accent font-headline font-bold text-title-md">
              FX
            </div>
            <div>
              <span className="font-headline text-headline-md text-on-primary tracking-tight block leading-none">
                FinovaX
              </span>
              <span className="font-label text-label-sm text-primary-container/80 block mt-0.5">
                Audit Intelligence
              </span>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded text-on-primary/80 hover:bg-on-primary/10"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <nav aria-label="Primary navigation" className="p-gutter-md flex flex-col gap-gutter-xs">
          {navItems.map((item) => {
            const active =
              location.pathname === item.to ||
              (item.to === '/workflows' && location.pathname.startsWith('/workflows/'))
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => FinovaXAudio.playClick()}
                aria-current={active ? 'page' : undefined}
                className={
                  active
                    ? 'flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-on-primary/15 text-on-primary font-label text-label-lg transition-colors duration-state-change'
                    : 'flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm rounded text-primary-container/85 hover:bg-on-primary/10 hover:text-on-primary font-label text-label-lg transition-colors duration-state-change'
                }
              >
                <span className="flex items-center gap-gutter-sm min-w-0">
                  <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    role="status"
                    className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full bg-accent text-on-accent shrink-0"
                  >
                    <span className="font-mono text-mono-sm tabular-nums">{item.badge}</span>
                  </span>
                )}
              </Link>
            )
          })}
        </nav>
      </div>

      <div className="p-gutter-md border-t border-on-primary/10 flex items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <div className="w-9 h-9 rounded-full bg-secondary flex items-center justify-center text-on-secondary font-label text-label-lg shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="font-label text-label-lg text-on-primary truncate">{displayName}</p>
            <p className="font-body text-body-sm text-primary-container/80 truncate">{displayRole}</p>
          </div>
        </div>
        <div className="flex items-center gap-gutter-xs shrink-0">
          <button
            type="button"
            onClick={handleSoundToggle}
            aria-pressed={soundOn}
            aria-label="Toggle sound effects"
            title={soundOn ? 'Sound enabled' : 'Sound muted'}
            className="inline-flex items-center justify-center w-8 h-8 rounded text-primary-container/80 hover:bg-on-primary/10 hover:text-on-primary transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {soundOn ? 'volume_up' : 'volume_off'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex items-center justify-center w-8 h-8 rounded text-primary-container/80 hover:bg-on-primary/10 hover:text-on-primary transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              logout
            </span>
          </button>
        </div>
      </div>
    </>
  )

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface text-on-surface">
      {/* Mobile / Tablet Compact Top Bar */}
      <div className="lg:hidden sticky top-0 z-30 bg-primary text-on-primary px-gutter-md py-gutter-sm flex items-center justify-between border-b border-on-primary/15">
        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => {
              FinovaXAudio.playClick()
              setMobileOpen(true)
            }}
            aria-label="Open navigation menu"
            className="inline-flex items-center justify-center w-9 h-9 rounded bg-on-primary/10 text-on-primary hover:bg-on-primary/20"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              menu
            </span>
          </button>
          <Link to="/home" className="flex items-center gap-gutter-xs">
            <span className="w-7 h-7 rounded bg-accent flex items-center justify-center text-on-accent font-headline font-bold text-body-sm">
              FX
            </span>
            <span className="font-headline text-title-md text-on-primary">FinovaX</span>
          </Link>
        </div>
        <div className="flex items-center gap-gutter-xs">
          {pendingApprovals > 0 && (
            <Link
              to="/approvals"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-accent text-on-accent font-mono text-mono-sm"
            >
              <span>{pendingApprovals}</span>
              <span className="text-[11px]">HITL</span>
            </Link>
          )}
          <button
            type="button"
            onClick={handleSoundToggle}
            aria-label="Toggle sound effects"
            className="inline-flex items-center justify-center w-8 h-8 rounded text-on-primary/85 hover:bg-on-primary/10"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {soundOn ? 'volume_up' : 'volume_off'}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Drawer Backdrop & Panel */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-primary/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full bg-primary text-on-primary flex flex-col justify-between overflow-y-auto shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Persistent Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:min-h-screen lg:sticky lg:top-0 lg:h-screen bg-primary text-on-primary flex-col justify-between shrink-0 border-r border-secondary/30 overflow-y-auto">
        {sidebarContent}
      </aside>

      {/* Main Content Container */}
      <div className="flex-1 min-w-0 min-h-screen flex flex-col">
        <Outlet />
      </div>
    </div>
  )
}
