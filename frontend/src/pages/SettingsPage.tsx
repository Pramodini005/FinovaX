import { User, Bell, Lock, Key, Server, Cpu } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'

export function SettingsPage() {
  const user = useAuthStore((s) => s.user)

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto space-y-8">
      <div className="page-header animate-fade-in mb-8">
        <div>
          <h2 className="page-title">Platform Configuration</h2>
          <p className="page-subtitle">Manage intelligence agent parameters and security profiles.</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        {/* Navigation Sidebar */}
        <div className="space-y-1 animate-fade-in">
          {[
            { id: 'profile', icon: User, label: 'Analyst Profile' },
            { id: 'security', icon: Lock, label: 'Access & Security' },
            { id: 'api', icon: Key, label: 'API Keys' },
            { id: 'agents', icon: Cpu, label: 'Agent Tuning' },
            { id: 'system', icon: Server, label: 'System Status' },
          ].map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg text-[13px] font-medium transition-all text-left ${
                id === 'profile'
                  ? 'bg-accent-emerald/10 text-accent-emerald border border-accent-emerald/20'
                  : 'text-fv-secondary hover:text-fv-primary hover:bg-white/[0.05]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>

        {/* Content Area */}
        <div className="lg:col-span-2 space-y-6 animate-fade-up delay-100">
          <div className="card">
            <div className="px-6 py-4 border-b border-white/[0.05] bg-surface/80">
              <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider">Analyst Profile</h3>
            </div>
            <div className="p-6 space-y-6">
              <div className="flex items-center gap-6">
                <div className="w-20 h-20 rounded-full bg-surface border border-white/10 flex items-center justify-center relative shadow-sm">
                  <User className="w-8 h-8 text-fv-secondary" />
                  <div className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-emerald-400 border-[3px] border-surface" />
                </div>
                <div>
                  <h4 className="text-lg font-bold text-fv-primary">{user?.full_name || user?.username || 'Analyst'}</h4>
                  <p className="text-[13px] text-fv-muted">{user?.email}</p>
                  <span className="inline-block mt-2 px-2.5 py-0.5 rounded bg-white/5 text-[10px] font-semibold uppercase tracking-wider text-fv-secondary border border-white/10">
                    Clearance: Level 4
                  </span>
                </div>
              </div>

              <hr className="divider" />

              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-2">Full Name</label>
                    <input type="text" className="fv-input" defaultValue={user?.full_name || ''} />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-2">Analyst ID</label>
                    <input type="text" className="fv-input" defaultValue={user?.username || ''} disabled />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-2">Corporate Email</label>
                  <input type="email" className="fv-input" defaultValue={user?.email || ''} />
                </div>
              </div>
              
              <div className="pt-4 flex justify-end">
                <button className="btn-primary">Save Configuration</button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="px-6 py-4 border-b border-white/[0.05] bg-surface/80">
              <h3 className="text-[13px] font-semibold text-fv-primary uppercase tracking-wider flex items-center gap-2">
                <Bell className="w-4 h-4 text-fv-muted" /> Notification Preferences
              </h3>
            </div>
            <div className="p-6 space-y-4">
              {[
                { title: 'Workflow Completion', desc: 'Alert when a multi-agent pipeline finishes execution.' },
                { title: 'Critical Risk Detected', desc: 'Immediate notification when severity is HIGH or CRITICAL.' },
                { title: 'Approval Queue Digest', desc: 'Daily summary of pending findings awaiting review.' },
              ].map((item, i) => (
                <div key={i} className="flex items-start justify-between py-3 border-b border-white/[0.05] last:border-0 last:pb-0">
                  <div>
                    <p className="text-[13px] font-medium text-fv-primary">{item.title}</p>
                    <p className="text-[11px] text-fv-muted mt-1">{item.desc}</p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input type="checkbox" className="sr-only peer" defaultChecked />
                    <div className="w-9 h-5 bg-white/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-accent-emerald shadow-inner"></div>
                  </label>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
