import { NavLink } from 'react-router-dom'
import {
  Activity,
  LayoutDashboard,
  FileText,
  MessageSquare,
  GitBranch,
  CheckSquare,
  FileBarChart2,
  Settings,
  ChevronRight,
  Fingerprint
} from 'lucide-react'
import { cn } from '@/utils/cn'

const NAV_ITEMS = [
  { to: '/overview', icon: Activity, label: 'Overview' },
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/documents', icon: FileText, label: 'Documents' },
  { to: '/chat', icon: MessageSquare, label: 'Financial Chat' },
  { to: '/workflows/new', icon: GitBranch, label: 'Workflows' },
  { to: '/approvals', icon: CheckSquare, label: 'Approvals' },
  { to: '/reports', icon: FileBarChart2, label: 'Reports' },
]

interface SidebarProps {
  onClose?: () => void
}

export function Sidebar({ onClose }: SidebarProps) {
  return (
    <aside className="flex flex-col w-[260px] h-full bg-base border-r border-white/[0.05] shrink-0 z-20">
      {/* Logo */}
      <div className="flex items-center gap-3 px-6 py-6 border-b border-white/[0.04]">
        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-400 to-cyan-500 shadow-emerald">
          <Fingerprint className="w-4 h-4 text-[#04110D]" />
        </div>
        <div>
          <span className="text-[15px] font-bold text-fv-primary tracking-wide leading-none block">FINOVAX</span>
          <p className="text-[10px] text-fv-muted font-medium uppercase tracking-[0.1em] mt-1">Intelligence</p>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        <p className="section-label px-3 mb-3">Platform</p>
        {NAV_ITEMS.map(({ to, icon: Icon, label }, index) => (
          <NavLink
            key={to}
            to={to}
            onClick={onClose}
            className={({ isActive }) =>
              cn(
                'nav-item group',
                isActive && 'nav-item-active',
                `animate-fade-in delay-${(index + 1) * 50}`
              )
            }
          >
            <Icon className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" />
            <span className="flex-1">{label}</span>
            <ChevronRight className="w-3.5 h-3.5 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-300" />
          </NavLink>
        ))}

        <div className="pt-6 animate-fade-in delay-500">
          <p className="section-label px-3 mb-3">Config</p>
          <NavLink
            to="/settings"
            onClick={onClose}
            className={({ isActive }) => cn('nav-item group', isActive && 'nav-item-active')}
          >
            <Settings className="w-4 h-4 shrink-0 transition-transform group-hover:rotate-90" />
            <span className="flex-1">Settings</span>
          </NavLink>
        </div>
      </nav>

      {/* Footer */}
      <div className="px-5 py-4 border-t border-white/[0.04] bg-surface/30">
        <div className="flex items-center gap-2 mb-1">
          <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)] animate-pulse" />
          <span className="text-[10px] font-medium text-emerald-400 uppercase tracking-wider">System Operational</span>
        </div>
        <p className="text-[10px] text-fv-faint">
          Protected by Enterprise Grade Encryption
        </p>
      </div>
    </aside>
  )
}
