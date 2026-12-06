import { useState, useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { X } from 'lucide-react'

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  return (
    <div className="flex h-screen w-full overflow-hidden bg-base text-fv-primary selection:bg-accent-emerald/20 selection:text-white">
      {/* Desktop sidebar */}
      <div className="hidden lg:flex shadow-[4px_0_24px_rgba(0,0,0,0.2)] z-20">
        <Sidebar />
      </div>

      {/* Mobile sidebar overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-[#080D18]/80 backdrop-blur-sm transition-opacity animate-in fade-in duration-200"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative flex h-full animate-in slide-in-from-left duration-300 shadow-2xl">
            <Sidebar onClose={() => setMobileOpen(false)} />
            <button
              className="absolute top-4 -right-12 p-2 bg-surface rounded-full border border-white/10 text-fv-secondary hover:text-white shadow-xl"
              onClick={() => setMobileOpen(false)}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Main content */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden relative">
        {/* Subtle background ambient glow */}
        <div className="absolute top-[-20%] right-[-10%] w-[600px] h-[600px] bg-accent-emerald/5 blur-[120px] rounded-full pointer-events-none" />
        
        <Topbar onMenuClick={() => setMobileOpen(true)} />
        <main className="flex-1 overflow-y-auto overflow-x-hidden relative z-0 scroll-smooth">
          <div className="min-h-full">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
