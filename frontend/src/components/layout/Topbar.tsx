import { useLocation, useNavigate } from 'react-router-dom'
import { LogOut, Menu, User, Bell } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import { logoutApi } from '@/api/auth'

const PAGE_TITLES: Record<string, string> = {
  '/overview': 'Overview',
  '/dashboard': 'Dashboard',
  '/documents': 'Document Library',
  '/chat': 'Financial Chat',
  '/workflows/new': 'New Workflow',
  '/approvals': 'Approval Center',
  '/reports': 'Reports',
  '/settings': 'Settings',
}

interface TopbarProps {
  onMenuClick?: () => void
}

export function Topbar({ onMenuClick }: TopbarProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuthStore()

  // Match workflow detail pages like /workflows/:id
  let title = PAGE_TITLES[location.pathname] ?? 'FINOVAX'
  if (location.pathname.startsWith('/workflows/') && location.pathname !== '/workflows/new') {
    title = 'Workflow Detail'
  }

  const handleLogout = async () => {
    try {
      await logoutApi()
    } catch {
      // Ignore network errors during session termination
    } finally {
      logout()
      navigate('/login')
    }
  }

  return (
    <header className="h-16 flex items-center justify-between px-6 border-b border-white/[0.04] bg-surface/60 backdrop-blur-md shrink-0 sticky top-0 z-10 transition-colors">
      <div className="flex items-center gap-4">
        {/* Mobile menu button */}
        <button
          className="lg:hidden p-2 -ml-2 rounded-lg text-fv-secondary hover:text-fv-primary hover:bg-white/[0.05] transition-colors"
          onClick={onMenuClick}
          aria-label="Open navigation"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="h-6 w-px bg-white/[0.08] hidden lg:block" />
        <h1 className="text-[15px] font-semibold text-fv-primary tracking-tight animate-fade-in">{title}</h1>
      </div>

      <div className="flex items-center gap-4">
        <button className="relative p-2 rounded-full text-fv-secondary hover:text-fv-primary hover:bg-white/[0.05] transition-colors">
          <Bell className="w-[18px] h-[18px]" />
          <span className="absolute top-2 right-2.5 w-1.5 h-1.5 rounded-full bg-emerald-400 ring-2 ring-surface" />
        </button>

        <div className="h-6 w-px bg-white/[0.08]" />

        {user && (
          <div className="flex items-center gap-3 text-sm text-fv-secondary">
            <div className="flex items-center justify-center w-8 h-8 rounded-full bg-emerald-500/10 border border-emerald-500/20 shadow-emerald transition-colors">
              <User className="w-4 h-4 text-emerald-400" />
            </div>
            <span className="hidden sm:inline font-medium text-[13px]">{user.username}</span>
          </div>
        )}
        <button
          onClick={handleLogout}
          className="flex items-center gap-2 px-3 py-1.5 ml-2 rounded-lg text-xs font-medium text-fv-muted hover:text-negative hover:bg-negative/10 transition-colors border border-transparent hover:border-negative/20"
          aria-label="Logout"
        >
          <LogOut className="w-[14px] h-[14px]" />
          <span className="hidden sm:inline">Logout</span>
        </button>
      </div>
    </header>
  )
}
