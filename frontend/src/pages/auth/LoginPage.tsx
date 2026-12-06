import { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Fingerprint, Loader2, AlertCircle, Eye, EyeOff } from 'lucide-react'
import { login } from '@/api/auth'
import { useAuthStore } from '@/store/authStore'
import { extractApiError } from '@/utils/format'

const schema = z.object({
  email: z.string().trim().email('Valid corporate email required'),
  password: z.string().min(1, 'Passphrase is required'),
})
type FormData = z.infer<typeof schema>

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: { pathname: string; search?: string } })?.from
  const targetDestination = from ? `${from.pathname}${from.search || ''}` : '/dashboard'

  const setAuth = useAuthStore((s) => s.setAuth)
  const [apiError, setApiError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
  })

  const onSubmit = async (data: FormData) => {
    setApiError(null)
    try {
      const res = await login({
        email: data.email.trim().toLowerCase(),
        password: data.password,
      })
      setAuth(res.access_token, res.user)
      navigate(targetDestination, { replace: true })
    } catch (err) {
      setApiError(extractApiError(err) || 'Invalid corporate email or passphrase')
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center relative overflow-hidden bg-base">
      {/* Dynamic background effects */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-emerald-500/10 rounded-full blur-[120px] animate-pulse-glow" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[600px] h-[600px] bg-cyan-500/10 rounded-full blur-[150px] animate-pulse-glow" style={{ animationDelay: '2s' }} />
        <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGcgc3Ryb2tlPSJyZ2JhKDI1NSwyNTUsMjU1LDAuMDIpIiBmaWxsPSJub25lIj48cGF0aCBkPSJNMCAwdjYwaDYwViB6Ii8+PC9nPjwvc3ZnPg==')] [mask-image:linear-gradient(to_bottom,white,transparent)]" />
      </div>

      <div className="relative z-10 w-full max-w-[420px] mx-auto px-6 py-12">
        {/* Branding */}
        <div className="flex flex-col items-center text-center mb-10 animate-fade-up">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 shadow-emerald mb-5">
            <Fingerprint className="w-7 h-7 text-[#04110D]" />
          </div>
          <h1 className="text-3xl font-bold text-fv-primary tracking-tight">FINOVAX</h1>
          <p className="text-fv-secondary text-sm font-medium uppercase tracking-[0.15em] mt-2">Institutional Intelligence</p>
        </div>

        {/* Auth Card */}
        <div className="card-elevated p-8 animate-fade-up delay-100">
          <div className="mb-8">
            <h2 className="text-xl font-semibold text-fv-primary tracking-tight">Access Terminal</h2>
            <p className="text-sm text-fv-muted mt-1">Enter your credentials to continue</p>
          </div>

          {apiError && (
            <div className="flex items-center gap-2 mb-6 p-3 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm animate-fade-in">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {apiError}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-2">Corporate Email</label>
              <input
                {...register('email')}
                type="email"
                autoComplete="email"
                placeholder="analyst@institution.com"
                className="fv-input"
              />
              {errors.email && <p className="text-negative text-xs mt-1.5 font-medium">{errors.email.message}</p>}
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted">Passphrase</label>
                <Link
                  to="/forgot-password"
                  className="text-xs text-accent-cyan hover:underline transition-colors"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  {...register('password')}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="fv-input pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-fv-muted hover:text-fv-primary transition-colors p-1"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {errors.password && <p className="text-negative text-xs mt-1.5 font-medium">{errors.password.message}</p>}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary w-full mt-2"
            >
              {isSubmitting ? (
                <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Authenticating…</>
              ) : (
                'Secure Login'
              )}
            </button>
          </form>
        </div>
        
        {/* Footer */}
        <div className="mt-8 text-center animate-fade-up delay-200">
          <p className="text-sm text-fv-muted">
            No institutional account?{' '}
            <Link to="/register" className="text-accent-emerald hover:text-white font-medium transition-colors">
              Request Access
            </Link>
          </p>
          <div className="flex justify-center items-center gap-4 mt-8 text-xs text-fv-faint uppercase tracking-widest font-semibold">
            <span>SOC2 Compliant</span>
            <span className="w-1 h-1 rounded-full bg-fv-faint" />
            <span>256-bit Encryption</span>
          </div>
        </div>
      </div>
    </div>
  )
}
