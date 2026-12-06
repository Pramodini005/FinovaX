import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Fingerprint, Loader2, AlertCircle, Eye, EyeOff } from 'lucide-react'
import { register as registerUser } from '@/api/auth'
import { useAuthStore } from '@/store/authStore'
import { extractApiError } from '@/utils/format'

const schema = z
  .object({
    full_name: z.string().min(1, 'Full name is required'),
    email: z.string().trim().email('Valid corporate email required'),
    username: z
      .string()
      .trim()
      .min(3, 'Analyst ID must be at least 3 characters')
      .max(50, 'Analyst ID must not exceed 50 characters')
      .regex(/^[a-zA-Z0-9_-]+$/, 'Only letters, numbers, underscores, and hyphens permitted'),
    password: z
      .string()
      .min(8, 'Passphrase must be at least 8 characters')
      .regex(/[A-Za-z]/, 'Passphrase must contain at least one letter')
      .regex(/\d/, 'Passphrase must contain at least one number'),
    confirm_password: z.string().min(1, 'Please confirm your passphrase'),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passphrases do not match',
    path: ['confirm_password'],
  })

type FormData = z.infer<typeof schema>

export function RegisterPage() {
  const navigate = useNavigate()
  const setAuth = useAuthStore((s) => s.setAuth)
  const [apiError, setApiError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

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
      const res = await registerUser({
        full_name: data.full_name.trim(),
        email: data.email.trim().toLowerCase(),
        username: data.username.trim(),
        password: data.password,
      })
      setAuth(res.access_token, res.user)
      navigate('/dashboard')
    } catch (err) {
      setApiError(extractApiError(err) || 'Registration failed. Please check your details.')
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center relative overflow-hidden bg-base">
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-[-10%] right-[-10%] w-[500px] h-[500px] bg-cyan-500/10 rounded-full blur-[120px] animate-pulse-glow" />
        <div className="absolute bottom-[-10%] left-[-10%] w-[600px] h-[600px] bg-emerald-500/10 rounded-full blur-[150px] animate-pulse-glow" style={{ animationDelay: '2s' }} />
        <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGcgc3Ryb2tlPSJyZ2JhKDI1NSwyNTUsMjU1LDAuMDIpIiBmaWxsPSJub25lIj48cGF0aCBkPSJNMCAwdjYwaDYwViB6Ii8+PC9nPjwvc3ZnPg==')] [mask-image:linear-gradient(to_bottom,white,transparent)]" />
      </div>

      <div className="relative z-10 w-full max-w-[460px] mx-auto px-6 py-12">
        <div className="flex flex-col items-center text-center mb-8 animate-fade-up">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 shadow-emerald mb-5">
            <Fingerprint className="w-7 h-7 text-[#04110D]" />
          </div>
          <h1 className="text-3xl font-bold text-fv-primary tracking-tight">FINOVAX</h1>
          <p className="text-fv-secondary text-sm font-medium uppercase tracking-[0.15em] mt-2">Institutional Intelligence</p>
        </div>

        <div className="card-elevated p-8 animate-fade-up delay-100">
          <div className="mb-6">
            <h2 className="text-xl font-semibold text-fv-primary tracking-tight">Provision Analyst Account</h2>
            <p className="text-sm text-fv-muted mt-1">Create verified institutional credentials</p>
          </div>

          {apiError && (
            <div className="flex items-center gap-2 mb-6 p-3 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm animate-fade-in">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {apiError}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-1.5">Full Name</label>
              <input
                {...register('full_name')}
                type="text"
                autoComplete="name"
                placeholder="Eleanor Vance"
                className="fv-input"
              />
              {errors.full_name && <p className="text-negative text-xs mt-1 font-medium">{errors.full_name.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-1.5">Corporate Email</label>
              <input
                {...register('email')}
                type="email"
                autoComplete="email"
                placeholder="vance@institution.com"
                className="fv-input"
              />
              {errors.email && <p className="text-negative text-xs mt-1 font-medium">{errors.email.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-1.5">Analyst ID (Username)</label>
              <input
                {...register('username')}
                type="text"
                autoComplete="username"
                placeholder="evance"
                className="fv-input"
              />
              {errors.username && <p className="text-negative text-xs mt-1 font-medium">{errors.username.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-1.5">Passphrase</label>
              <div className="relative">
                <input
                  {...register('password')}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Min 8 chars with letters & numbers"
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
              {errors.password && <p className="text-negative text-xs mt-1 font-medium">{errors.password.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-1.5">Confirm Passphrase</label>
              <div className="relative">
                <input
                  {...register('confirm_password')}
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Re-enter passphrase"
                  className="fv-input pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-fv-muted hover:text-fv-primary transition-colors p-1"
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {errors.confirm_password && (
                <p className="text-negative text-xs mt-1 font-medium">{errors.confirm_password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary w-full mt-3 py-2.5"
            >
              {isSubmitting ? (
                <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Provisioning Credentials…</>
              ) : (
                'Create Institutional Account'
              )}
            </button>
          </form>
        </div>

        <div className="mt-8 text-center animate-fade-up delay-200">
          <p className="text-sm text-fv-muted">
            Already verified?{' '}
            <Link to="/login" className="text-accent-emerald hover:text-white font-medium transition-colors">
              Access Terminal
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
