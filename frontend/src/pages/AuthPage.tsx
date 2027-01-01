import { FormEvent, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  forgotPassword,
  login,
  register,
  resetPassword,
  verifyResetToken,
} from '@/api/auth'
import { useAuthStore } from '@/store/authStore'
import { FinovaXAudio, isSoundEnabled, toggleSoundEnabled } from '@/utils/audio'
import { extractApiError } from '@/utils/format'

type AuthMode = 'login' | 'register' | 'forgot' | 'reset'

export function AuthPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const setAuth = useAuthStore((s) => s.setAuth)
  const tokenInStore = useAuthStore((s) => s.token)

  const initialMode: AuthMode =
    location.pathname === '/register'
      ? 'register'
      : location.pathname === '/forgot-password'
        ? 'forgot'
        : location.pathname === '/reset-password'
          ? 'reset'
          : 'login'

  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled())

  // Form states (remember last used email cleanly via localStorage)
  const [rememberedEmails, setRememberedEmails] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('finovax_remembered_emails')
      const parsed = raw ? (JSON.parse(raw) as unknown) : []
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === 'string' && v.includes('@'))
        : []
    } catch {
      return []
    }
  })
  const [loginEmail, setLoginEmail] = useState(() => {
    try {
      return localStorage.getItem('finovax_last_email') || ''
    } catch {
      return ''
    }
  })
  const [loginPassword, setLoginPassword] = useState('')
  const [showLoginPw, setShowLoginPw] = useState(false)

  const [regName, setRegName] = useState('')
  const [regUsername, setRegUsername] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [showRegPw, setShowRegPw] = useState(false)

  const [forgotEmail, setForgotEmail] = useState('')
  const [resetToken, setResetToken] = useState(() => searchParams.get('token') || '')
  const [resetNewPw, setResetNewPw] = useState('')
  const [resetTokenValid, setResetTokenValid] = useState<boolean | null>(null)
  const [resetTokenEmail, setResetTokenEmail] = useState<string | null>(null)

  const [loading, setLoading] = useState(false)
  const [slowWake, setSlowWake] = useState(false)
  const [shake, setShake] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successInfo, setSuccessInfo] = useState<{
    title: string
    message: string
    resetLink?: string | null
  } | null>(null)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const panelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    setMode(initialMode)
    setErrorMsg(null)
    setSuccessInfo(null)
  }, [initialMode])

  useEffect(() => {
    if (!loading) {
      setSlowWake(false)
      return
    }
    const timer = window.setTimeout(() => setSlowWake(true), 3500)
    return () => window.clearTimeout(timer)
  }, [loading])

  useEffect(() => {
    if (tokenInStore && (mode === 'login' || mode === 'register')) {
      navigate('/overview', { replace: true })
    }
  }, [tokenInStore, mode, navigate])

  useEffect(() => {
    if (mode === 'reset') {
      const t = searchParams.get('token') || resetToken
      setResetToken(t)
      if (!t) {
        setResetTokenValid(false)
        setErrorMsg('No reset token found in link.')
        return
      }
      verifyResetToken(t)
        .then((res) => {
          setResetTokenValid(res.valid)
          setResetTokenEmail(res.email ?? null)
          if (!res.valid) {
            setErrorMsg(res.detail || 'Reset link is invalid or expired.')
          }
        })
        .catch(() => {
          setResetTokenValid(false)
          setErrorMsg('Unable to verify reset token.')
        })
    }
  }, [mode, searchParams])

  // Particle mesh canvas
  useEffect(() => {
    const canvas = canvasRef.current
    const host = panelRef.current
    if (!canvas || !host) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let raf = 0
    const pointer = { x: -999, y: -999 }
    const particles: Array<{ x: number; y: number; vx: number; vy: number; r: number }> = []

    const resize = () => {
      canvas.width = canvas.offsetWidth
      canvas.height = canvas.offsetHeight
    }
    resize()
    window.addEventListener('resize', resize)

    for (let i = 0; i < 24; i++) {
      particles.push({
        x: Math.random() * (canvas.width || 700),
        y: Math.random() * (canvas.height || 800),
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        r: 1.5 + Math.random() * 1.5,
      })
    }

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      pointer.x = e.clientX - rect.left
      pointer.y = e.clientY - rect.top
    }
    const onLeave = () => {
      pointer.x = -999
      pointer.y = -999
    }
    host.addEventListener('mousemove', onMove)
    host.addEventListener('mouseleave', onLeave)

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]
        if (!prefersReduced) {
          p.x += p.vx
          p.y += p.vy
          if (p.x < 0 || p.x > canvas.width) p.vx *= -1
          if (p.y < 0 || p.y > canvas.height) p.vy *= -1
          const dx = pointer.x - p.x
          const dy = pointer.y - p.y
          const dist = Math.hypot(dx, dy)
          if (dist < 130 && dist > 1) {
            p.x -= (dx / dist) * 0.4
            p.y -= (dy / dist) * 0.4
          }
        }
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(196, 231, 255, 0.45)'
        ctx.fill()

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j]
          const d = Math.hypot(p.x - q.x, p.y - q.y)
          if (d < 120) {
            ctx.beginPath()
            ctx.moveTo(p.x, p.y)
            ctx.lineTo(q.x, q.y)
            ctx.strokeStyle = `rgba(196, 231, 255, ${(0.16 * (1 - d / 120)).toFixed(3)})`
            ctx.lineWidth = 1
            ctx.stroke()
          }
        }
      }
      if (!prefersReduced) {
        raf = requestAnimationFrame(draw)
      }
    }
    draw()

    return () => {
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      host.removeEventListener('mousemove', onMove)
      host.removeEventListener('mouseleave', onLeave)
    }
  }, [])

  function triggerShake(msg: string) {
    FinovaXAudio.playError()
    setErrorMsg(msg)
    setSuccessInfo(null)
    setShake(false)
    requestAnimationFrame(() => setShake(true))
  }

  function switchMode(next: AuthMode) {
    FinovaXAudio.playClick()
    setMode(next)
    setErrorMsg(null)
    setSuccessInfo(null)
    setShake(false)
    if (next === 'login') navigate('/login', { replace: true })
    else if (next === 'register') navigate('/register', { replace: true })
    else if (next === 'forgot') navigate('/forgot-password', { replace: true })
  }

  function rememberEmail(email: string) {
    const clean = email.trim().toLowerCase()
    if (!clean) return
    try {
      localStorage.setItem('finovax_last_email', clean)
      const next = [clean, ...rememberedEmails.filter((item) => item.toLowerCase() !== clean)].slice(0, 5)
      localStorage.setItem('finovax_remembered_emails', JSON.stringify(next))
      setRememberedEmails(next)
    } catch {
      // Ignore storage quota errors
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault()
    if (!loginEmail.trim() || !loginPassword) {
      triggerShake('Please enter both your email address and password.')
      return
    }
    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await login({ email: loginEmail.trim(), password: loginPassword })
      rememberEmail(loginEmail)
      FinovaXAudio.playSuccess()
      setAuth(res.access_token, res.user)
      const dest = (location.state as { from?: string } | null)?.from || '/overview'
      navigate(dest, { replace: true })
    } catch (err) {
      triggerShake(extractApiError(err))
    } finally {
      setLoading(false)
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault()
    const cleanEmail = regEmail.trim()
    const cleanUsername = (regUsername.trim() || cleanEmail.split('@')[0] || '').replace(/[^a-zA-Z0-9_.-]/g, '')
    if (!cleanEmail || !cleanUsername || regPassword.length < 8) {
      triggerShake('Provide a valid email, username (min 3 chars), and password (min 8 chars).')
      return
    }
    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await register({
        email: cleanEmail,
        username: cleanUsername,
        password: regPassword,
        full_name: regName.trim() || undefined,
      })
      rememberEmail(cleanEmail)
      FinovaXAudio.playSuccess()
      setAuth(res.access_token, res.user)
      navigate('/overview', { replace: true })
    } catch (err) {
      triggerShake(extractApiError(err))
    } finally {
      setLoading(false)
    }
  }

  async function handleForgot(e: FormEvent) {
    e.preventDefault()
    if (!forgotEmail.trim()) {
      triggerShake('Please enter your registered corporate email.')
      return
    }
    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await forgotPassword({ email: forgotEmail.trim() })
      FinovaXAudio.playSuccess()
      let relativeReset: string | null = null
      if (res.reset_url) {
        try {
          const parsed = new URL(res.reset_url)
          relativeReset = `${parsed.pathname}${parsed.search}`
        } catch {
          relativeReset = res.reset_url
        }
      }
      setSuccessInfo({
        title: res.message || 'Recovery Request Processed',
        message: res.detail || 'If the email is registered, a recovery link has been prepared.',
        resetLink: relativeReset,
      })
    } catch (err) {
      triggerShake(extractApiError(err))
    } finally {
      setLoading(false)
    }
  }

  async function handleReset(e: FormEvent) {
    e.preventDefault()
    if (!resetToken || resetNewPw.length < 8) {
      triggerShake('Password must be at least 8 characters long.')
      return
    }
    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await resetPassword({ token: resetToken, new_password: resetNewPw })
      FinovaXAudio.playSuccess()
      setSuccessInfo({
        title: 'Password Updated',
        message: res.detail || 'Your password has been reset. You can now sign in.',
      })
      setResetNewPw('')
    } catch (err) {
      triggerShake(extractApiError(err))
    } finally {
      setLoading(false)
    }
  }

  const cardTitle =
    mode === 'login'
      ? 'Welcome back'
      : mode === 'register'
        ? 'Create your audit account'
        : mode === 'forgot'
          ? 'Reset your password'
          : 'Set new password'

  const cardSubtitle =
    mode === 'login'
      ? 'Enter your institutional credentials to access your audit workspace.'
      : mode === 'register'
        ? 'Provision a tenant-isolated workspace for your financial filings.'
        : mode === 'forgot'
          ? 'Enter your registered email to receive a password recovery token.'
          : resetTokenEmail
            ? `Resetting credentials for ${resetTokenEmail}`
            : 'Choose a strong password for your FinovaX workspace.'

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface">
      {/* Left 55%: Institutional Branding, Particle Canvas & AI Telemetry */}
      <section
        ref={panelRef}
        aria-label="FinovaX Branding"
        className="relative w-full lg:w-[55%] min-h-[300px] lg:min-h-screen overflow-hidden bg-primary flex flex-col justify-between p-gutter-lg lg:p-section"
      >
        <div
          className="absolute inset-0 pointer-events-none z-0"
          style={{
            background:
              'radial-gradient(circle at 20% 20%, rgba(196, 231, 255, 0.16) 0%, transparent 45%), linear-gradient(155deg, #00354A 0%, #005372 60%, #0C1E26 100%)',
          }}
          aria-hidden="true"
        />
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none z-0" aria-hidden="true" />

        <header className="relative z-10 flex items-center justify-between gap-gutter-md">
          <Link to="/home" className="flex items-center gap-gutter-sm group">
            <div className="relative overflow-hidden logo-sweep w-10 h-10 rounded bg-accent flex items-center justify-center text-on-accent font-headline font-bold text-title-md shadow-sm">
              FX
            </div>
            <div>
              <span className="font-headline text-headline-md text-on-primary tracking-tight block leading-none">
                FinovaX
              </span>
              <span className="font-label text-label-sm text-primary-container/90 block mt-0.5">
                Audit Intelligence
              </span>
            </div>
          </Link>

          <Link
            to="/home"
            onClick={() => FinovaXAudio.playClick()}
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-1.5 rounded border border-on-primary/25 text-on-primary font-label text-label-sm hover:bg-on-primary/10 transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Home</span>
          </Link>
        </header>

        <div className="relative z-10 my-gutter-lg lg:my-gutter-xl flex flex-col gap-gutter-md max-w-xl">
          <div className="animate-reveal stagger-1 inline-flex items-center gap-gutter-xs self-start px-gutter-sm py-gutter-xs rounded-full bg-accent text-on-accent">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              verified_user
            </span>
            <span className="font-label text-label-sm">SOC 2 Type II · Autonomous Audit Mesh</span>
          </div>

          <h1 className="animate-reveal stagger-2 font-display text-display-md-mobile lg:text-display-md text-on-primary text-balance">
            Institutional financial intelligence, verified at every node.
          </h1>

          <p className="animate-reveal stagger-3 font-body text-body-md text-on-primary/95 max-w-prose text-pretty">
            Sign in to orchestrate multi-agent ledger reconciliations, inspect grounded RAG citations, and govern human-in-the-loop audit sign-offs.
          </p>

          <div className="hidden sm:block animate-reveal stagger-4 rounded-md border border-on-primary/20 bg-primary/70 p-gutter-md">
            <div className="flex items-center justify-between gap-gutter-sm mb-gutter-sm">
              <span className="font-label text-label-sm text-on-primary">Multi-Agent Verification Stream</span>
              <span className="font-mono text-mono-sm text-on-primary tabular-nums">6-Stage Pipeline</span>
            </div>
            <svg viewBox="0 0 460 110" className="w-full h-24" role="img" aria-label="Animated financial verification graph and AI nodes">
              <line x1="0" y1="30" x2="460" y2="30" stroke="#C4E7FF" strokeOpacity="0.15" strokeDasharray="3 3" />
              <line x1="0" y1="70" x2="460" y2="70" stroke="#C4E7FF" strokeOpacity="0.15" strokeDasharray="3 3" />
              <path d="M 36 82 L 130 56 L 230 64 L 330 28 L 428 20" fill="none" stroke="#C4E7FF" strokeWidth="2" className="svg-flow" />
              <path d="M 130 56 L 210 26 L 330 28" fill="none" stroke="#FFDBCA" strokeWidth="1.5" strokeOpacity="0.7" className="svg-flow" />
              <polyline points="36,88 130,68 230,72 330,44 428,28" fill="none" stroke="#FFDBCA" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="36" cy="82" r="5" fill="#C4E7FF" className="svg-node" />
              <circle cx="130" cy="56" r="5" fill="#FFFFFF" className="svg-node" />
              <circle cx="210" cy="26" r="4" fill="#FFDBCA" className="svg-node" />
              <circle cx="230" cy="64" r="5" fill="#C4E7FF" className="svg-node" />
              <circle cx="330" cy="28" r="6" fill="#FFDBCA" className="svg-node" />
              <circle cx="428" cy="20" r="6" fill="#C7FFC4" className="svg-node" />
            </svg>
          </div>
        </div>

        <footer className="relative z-10 flex flex-wrap items-center justify-between gap-gutter-md pt-gutter-md border-t border-on-primary/15">
          <span className="font-mono text-mono-sm text-on-primary">JWT Bearer · Owner-Scoped · ASC 606</span>
          <div className="flex items-center gap-gutter-sm">
            <span className="font-body text-body-sm text-on-primary">FinovaX Audit Cloud</span>
            <button
              type="button"
              onClick={() => setSoundOn(toggleSoundEnabled())}
              aria-pressed={soundOn}
              aria-label="Toggle sound effects"
              className="inline-flex items-center justify-center w-7 h-7 rounded-full text-on-primary/85 hover:bg-on-primary/15 hover:text-on-primary transition-colors duration-state-change cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {soundOn ? 'volume_up' : 'volume_off'}
              </span>
            </button>
          </div>
        </footer>
      </section>

      {/* Right 45%: Authentication Card */}
      <main className="w-full lg:w-[45%] flex items-center justify-center p-gutter-lg lg:p-section bg-surface">
        <div
          className={`w-full max-w-md bg-surface-container-lowest rounded-md border border-outline-variant/60 p-gutter-lg lg:p-gutter-xl shadow-[0_20px_40px_-12px_rgba(0,83,114,0.14)] flex flex-col gap-gutter-lg ${shake ? 'animate-shake' : ''}`}
        >
          {(mode === 'login' || mode === 'register') && (
            <div role="tablist" aria-label="Authentication mode" className="relative grid grid-cols-2 p-1 rounded bg-surface-container-low border border-outline-variant/50">
              <div
                className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded bg-primary shadow-sm transition-transform duration-surface-enter ease-surface-enter"
                style={{ transform: mode === 'register' ? 'translateX(100%)' : 'translateX(0%)' }}
                aria-hidden="true"
              />
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`relative z-10 py-gutter-sm rounded font-label text-label-lg transition-colors duration-state-change cursor-pointer ${
                  mode === 'login' ? 'text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={`relative z-10 py-gutter-sm rounded font-label text-label-lg transition-colors duration-state-change cursor-pointer ${
                  mode === 'register' ? 'text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          <header className="animate-reveal stagger-1">
            <h2 className="font-headline text-headline-lg text-on-surface">{cardTitle}</h2>
            <p className="font-body text-body-md text-on-surface-variant mt-1">{cardSubtitle}</p>
          </header>

          {errorMsg && (
            <div role="alert" className="flex items-start gap-gutter-sm p-gutter-md rounded bg-error-container text-on-error-container border border-error/30">
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                error
              </span>
              <p className="font-body text-body-sm">{errorMsg}</p>
            </div>
          )}

          {successInfo && (
            <div role="status" className="flex items-start gap-gutter-sm p-gutter-md rounded bg-success-container text-on-success-container border border-success/30">
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                check_circle
              </span>
              <div className="flex flex-col gap-1 min-w-0">
                <p className="font-label text-label-lg">{successInfo.title}</p>
                <p className="font-body text-body-sm">{successInfo.message}</p>
                {successInfo.resetLink && (
                  <Link
                    to={successInfo.resetLink}
                    className="inline-flex items-center gap-1 font-label text-label-sm underline text-on-success-container hover:text-primary mt-1"
                  >
                    <span>Proceed to Password Reset</span>
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </Link>
                )}
              </div>
            </div>
          )}

          {/* LOGIN FORM */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="flex flex-col gap-gutter-md" noValidate>
              <div>
                <label htmlFor="login-email" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Work Email
                </label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  list="finovax-remembered-emails"
                  required
                  autoComplete="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="auditor@company.com"
                  className="w-full px-gutter-md py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-body text-body-md text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                {rememberedEmails.length > 0 && (
                  <datalist id="finovax-remembered-emails">
                    {rememberedEmails.map((savedEmail) => (
                      <option key={savedEmail} value={savedEmail} />
                    ))}
                  </datalist>
                )}
              </div>

              <div>
                <label htmlFor="login-password" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    name="password"
                    type={showLoginPw ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-gutter-md pr-11 py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-body text-body-md text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPw((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-2.5 text-on-surface-variant hover:text-primary cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      {showLoginPw ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="font-label text-label-sm text-accent hover:text-primary transition-colors duration-state-change cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-shimmer w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 bg-primary text-on-primary rounded font-label text-label-lg shadow-sm hover:bg-accent disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-colors duration-state-change cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {loading ? 'progress_activity' : 'login'}
                </span>
                <span>{loading ? 'Signing In…' : 'Sign In to Workspace'}</span>
              </button>
              {slowWake && (
                <p className="text-center font-body text-body-xs text-on-surface-variant animate-pulse">
                  Waking cloud server from sleep — first visit takes ~15–25s…
                </p>
              )}
            </form>
          )}

          {/* REGISTER FORM */}
          {mode === 'register' && (
            <form onSubmit={handleRegister} className="flex flex-col gap-gutter-md" noValidate>
              <div>
                <label htmlFor="reg-name" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Full Name
                </label>
                <input
                  id="reg-name"
                  name="full_name"
                  type="text"
                  autoComplete="name"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="e.g. Jordan Patel, CPA"
                  className="w-full px-gutter-md py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-body text-body-md text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="reg-username" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Username
                </label>
                <input
                  id="reg-username"
                  name="username"
                  type="text"
                  required
                  autoComplete="username"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  placeholder="auditor_handle"
                  className="w-full px-gutter-md py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-body text-body-md text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="reg-email" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Corporate Email
                </label>
                <input
                  id="reg-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-gutter-md py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-body text-body-md text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="reg-password" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Create Password (min. 8 chars)
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    name="password"
                    type={showRegPw ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full pl-gutter-md pr-11 py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-body text-body-md text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPw((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-2.5 text-on-surface-variant hover:text-primary cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      {showRegPw ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-shimmer w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 bg-accent text-on-accent rounded font-label text-label-lg shadow-sm hover:bg-primary disabled:opacity-60 transition-colors duration-state-change cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  person_add
                </span>
                <span>{loading ? 'Provisioning…' : 'Create Audit Account'}</span>
              </button>
            </form>
          )}

          {/* FORGOT PASSWORD FORM */}
          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="flex flex-col gap-gutter-md" noValidate>
              <div>
                <label htmlFor="forgot-email" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Registered Work Email
                </label>
                <input
                  id="forgot-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-gutter-md py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-body text-body-md text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-shimmer w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 bg-primary text-on-primary rounded font-label text-label-lg shadow-sm hover:bg-accent disabled:opacity-60 transition-colors duration-state-change cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  mail
                </span>
                <span>{loading ? 'Dispatching…' : 'Send Reset Link'}</span>
              </button>

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-label text-label-sm text-primary hover:text-accent transition-colors duration-state-change text-center cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {/* RESET PASSWORD FORM */}
          {mode === 'reset' && (
            <form onSubmit={handleReset} className="flex flex-col gap-gutter-md" noValidate>
              {resetTokenValid !== false && (
                <div>
                  <label htmlFor="reset-password" className="block font-label text-label-sm text-on-surface-variant mb-1">
                    New Password (min. 8 chars)
                  </label>
                  <input
                    id="reset-password"
                    type="password"
                    required
                    value={resetNewPw}
                    onChange={(e) => setResetNewPw(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full px-gutter-md py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-body text-body-md text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              )}

              {resetTokenValid !== false && (
                <button
                  type="submit"
                  disabled={loading}
                  className="btn-shimmer w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 bg-primary text-on-primary rounded font-label text-label-lg shadow-sm hover:bg-accent disabled:opacity-60 transition-colors duration-state-change cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    lock_reset
                  </span>
                  <span>{loading ? 'Updating…' : 'Update Password'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-label text-label-sm text-primary hover:text-accent transition-colors duration-state-change text-center cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}

          <p className="font-body text-body-sm text-on-surface-variant text-center pt-gutter-sm border-t border-outline-variant/40">
            Protected by JWT Bearer authentication &amp; tenant isolation.
          </p>
        </div>
      </main>
    </div>
  )
}
