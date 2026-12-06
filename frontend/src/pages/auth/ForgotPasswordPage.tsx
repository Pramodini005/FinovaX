import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Fingerprint, Loader2, AlertCircle, CheckCircle, ArrowLeft, Mail } from 'lucide-react'
import { forgotPassword } from '@/api/auth'
import { extractApiError } from '@/utils/format'

const schema = z.object({
  email: z.string().trim().email('Valid corporate email required'),
})
type FormData = z.infer<typeof schema>

export function ForgotPasswordPage() {
  const [apiError, setApiError] = useState<string | null>(null)
  const [successInfo, setSuccessInfo] = useState<{ message: string; detail?: string | null; resetUrl?: string | null } | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
  })

  const onSubmit = async (data: FormData) => {
    setApiError(null)
    setSuccessInfo(null)
    try {
      const res = await forgotPassword({
        email: data.email.trim().toLowerCase(),
      })
      setSuccessInfo({
        message: res.message,
        detail: res.detail,
        resetUrl: res.reset_url,
      })
    } catch (err) {
      setApiError(extractApiError(err) || 'Unable to process recovery request. Please try again.')
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center relative overflow-hidden bg-base">
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-emerald-500/10 rounded-full blur-[120px] animate-pulse-glow" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[600px] h-[600px] bg-cyan-500/10 rounded-full blur-[150px] animate-pulse-glow" style={{ animationDelay: '2s' }} />
        <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGcgc3Ryb2tlPSJyZ2JhKDI1NSwyNTUsMjU1LDAuMDIpIiBmaWxsPSJub25lIj48cGF0aCBkPSJNMCAwdjYwaDYwViB6Ii8+PC9nPjwvc3ZnPg==')] [mask-image:linear-gradient(to_bottom,white,transparent)]" />
      </div>

      <div className="relative z-10 w-full max-w-[420px] mx-auto px-6 py-12">
        <div className="flex flex-col items-center text-center mb-10 animate-fade-up">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 shadow-emerald mb-5">
            <Fingerprint className="w-7 h-7 text-[#04110D]" />
          </div>
          <h1 className="text-3xl font-bold text-fv-primary tracking-tight">FINOVAX</h1>
          <p className="text-fv-secondary text-sm font-medium uppercase tracking-[0.15em] mt-2">Institutional Intelligence</p>
        </div>

        <div className="card-elevated p-8 animate-fade-up delay-100">
          <div className="mb-8">
            <h2 className="text-xl font-semibold text-fv-primary tracking-tight">Recover Access</h2>
            <p className="text-sm text-fv-muted mt-1">
              Enter your registered email to receive secure passphrase recovery instructions.
            </p>
          </div>

          {apiError && (
            <div className="flex items-center gap-2 mb-6 p-3 rounded-lg bg-negative/10 border border-negative/20 text-negative text-sm animate-fade-in">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {apiError}
            </div>
          )}

          {successInfo ? (
            <div className="space-y-6 animate-fade-in">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-start gap-3">
                <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="text-sm leading-relaxed">
                  <p className="font-semibold text-white">{successInfo.message}</p>
                  {successInfo.detail && <p className="text-fv-muted text-xs mt-1">{successInfo.detail}</p>}
                </div>
              </div>

              {successInfo.resetUrl && (
                <div className="p-3.5 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-xs text-fv-secondary">
                  <p className="font-semibold text-accent-cyan mb-1.5 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5" /> Development Reset Link:
                  </p>
                  <a
                    href={successInfo.resetUrl}
                    className="text-white underline break-all hover:text-accent-cyan transition-colors"
                  >
                    {successInfo.resetUrl}
                  </a>
                </div>
              )}

              <Link
                to="/login"
                className="btn-primary w-full flex items-center justify-center gap-2 py-2.5"
              >
                <ArrowLeft className="w-4 h-4" /> Return to Login
              </Link>
            </div>
          ) : (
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

              <button
                type="submit"
                disabled={isSubmitting}
                className="btn-primary w-full mt-2"
              >
                {isSubmitting ? (
                  <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Dispatching Instructions…</>
                ) : (
                  'Send Recovery Link'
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
