import { useState, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Fingerprint, Loader2, AlertCircle, CheckCircle, ArrowLeft, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { verifyResetToken, resetPassword } from '@/api/auth'
import { extractApiError } from '@/utils/format'

const schema = z
  .object({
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

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') ?? ''

  const [checkingToken, setCheckingToken] = useState(true)
  const [tokenValid, setTokenValid] = useState(false)
  const [accountEmail, setAccountEmail] = useState<string | null>(null)
  const [tokenError, setTokenError] = useState<string | null>(null)

  const [apiError, setApiError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
  })

  useEffect(() => {
    if (!token) {
      setCheckingToken(false)
      setTokenValid(false)
      setTokenError('No password recovery token was detected in the URL. Please verify your link.')
      return
    }

    setCheckingToken(true)
    verifyResetToken(token)
      .then((res) => {
        if (res.valid) {
          setTokenValid(true)
          setAccountEmail(res.email ?? null)
        } else {
          setTokenValid(false)
          setTokenError(res.detail || 'This password reset link is invalid, expired, or has already been used.')
        }
      })
      .catch((err) => {
        setTokenValid(false)
        setTokenError(extractApiError(err) || 'Unable to verify recovery link. Please request a new one.')
      })
      .finally(() => {
        setCheckingToken(false)
      })
  }, [token])

  const onSubmit = async (data: FormData) => {
    setApiError(null)
    try {
      const res = await resetPassword({
        token,
        new_password: data.password,
      })
      setSuccessMessage(res.message || 'Passphrase updated successfully. You may now log in.')
    } catch (err) {
      setApiError(extractApiError(err) || 'Failed to update passphrase. Please try again.')
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center relative overflow-hidden bg-base">
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-emerald-500/10 rounded-full blur-[120px] animate-pulse-glow" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[600px] h-[600px] bg-cyan-500/10 rounded-full blur-[150px] animate-pulse-glow" style={{ animationDelay: '2s' }} />
        <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGcgc3Ryb2tlPSJyZ2JhKDI1NSwyNTUsMjU1LDAuMDIpIiBmaWxsPSJub25lIj48cGF0aCBkPSJNMCAwdjYwaDYwViB6Ii8+PC9nPjwvc3ZnPg==')] [mask-image:linear-gradient(to_bottom,white,transparent)]" />
      </div>

      <div className="relative z-10 w-full max-w-[440px] mx-auto px-6 py-12">
        <div className="flex flex-col items-center text-center mb-10 animate-fade-up">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 shadow-emerald mb-5">
            <Fingerprint className="w-7 h-7 text-[#04110D]" />
          </div>
          <h1 className="text-3xl font-bold text-fv-primary tracking-tight">FINOVAX</h1>
          <p className="text-fv-secondary text-sm font-medium uppercase tracking-[0.15em] mt-2">Institutional Intelligence</p>
        </div>

        <div className="card-elevated p-8 animate-fade-up delay-100">
          <div className="mb-8">
            <h2 className="text-xl font-semibold text-fv-primary tracking-tight">Set New Passphrase</h2>
            {accountEmail ? (
              <p className="text-xs text-accent-cyan mt-1 font-mono">
                Updating credentials for: <span className="font-semibold text-white">{accountEmail}</span>
              </p>
            ) : (
              <p className="text-sm text-fv-muted mt-1">Configure your replacement authentication passphrase</p>
            )}
          </div>

          {checkingToken ? (
            <div className="py-12 flex flex-col items-center justify-center text-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-accent-cyan" />
              <p className="text-sm text-fv-secondary font-medium">Validating security token…</p>
            </div>
          ) : !tokenValid ? (
            <div className="space-y-6 animate-fade-in">
              <div className="p-4 rounded-xl bg-negative/10 border border-negative/20 text-negative text-sm flex items-start gap-3">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-white">Invalid or Expired Link</p>
                  <p className="text-xs text-fv-muted mt-1">{tokenError}</p>
                </div>
              </div>

              <Link
                to="/forgot-password"
                className="btn-primary w-full flex items-center justify-center gap-2 py-2.5"
              >
                Request a New Recovery Link
              </Link>

              <div className="text-center pt-2">
                <Link
                  to="/login"
                  className="text-xs text-fv-muted hover:text-fv-primary transition-colors inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Return to Login
                </Link>
              </div>
            </div>
          ) : successMessage ? (
            <div className="space-y-6 animate-fade-in">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-start gap-3">
                <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-white">Passphrase Updated</p>
                  <p className="text-xs text-fv-muted mt-1">{successMessage}</p>
                </div>
              </div>

              <Link
                to="/login"
                className="btn-primary w-full flex items-center justify-center gap-2 py-2.5"
              >
                <ShieldCheck className="w-4 h-4" /> Proceed to Secure Login
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {apiError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm animate-fade-in">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {apiError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-1.5">New Passphrase</label>
                <div className="relative">
                  <input
                    {...register('password')}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Min 8 characters (letters & numbers)"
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
                <label className="block text-xs font-semibold uppercase tracking-wider text-fv-muted mb-1.5">Confirm New Passphrase</label>
                <div className="relative">
                  <input
                    {...register('confirm_password')}
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter new passphrase"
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
                  <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Committing Credentials…</>
                ) : (
                  'Update Passphrase'
                )}
              </button>
            </form>
          )}
        </div>

        <div className="mt-8 text-center animate-fade-up delay-200">
          <Link
            to="/login"
            className="inline-flex items-center gap-2 text-sm text-fv-muted hover:text-fv-primary transition-colors font-medium"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Terminal Login
          </Link>
        </div>
      </div>
    </div>
  )
}
