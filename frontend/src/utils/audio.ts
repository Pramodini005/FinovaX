// FinovaX Institutional Web Audio API feedback synthesizer

const SOUND_KEY = 'finovax_sound_enabled'

let audioCtx: AudioContext | null = null

export function isSoundEnabled(): boolean {
  try {
    const val = localStorage.getItem(SOUND_KEY)
    return val === null ? true : val !== 'false'
  } catch {
    return true
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, String(enabled))
    window.dispatchEvent(new CustomEvent('finovax:sound-changed', { detail: { enabled } }))
  } catch {
    // ignore storage errors
  }
}

export function toggleSoundEnabled(): boolean {
  const next = !isSoundEnabled()
  setSoundEnabled(next)
  if (next) {
    FinovaXAudio.playClick()
  }
  return next
}

function getCtx(): AudioContext | null {
  if (!isSoundEnabled()) return null
  if (typeof window === 'undefined') return null
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    audioCtx = new Ctor()
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {})
  }
  return audioCtx
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', gainVal = 0.035, delay = 0): void {
  const ctx = getCtx()
  if (!ctx) return
  try {
    const now = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + dur + 0.01)
  } catch {
    // audio optional
  }
}

export const FinovaXAudio = {
  playClick: (): void => tone(760, 0.035, 'triangle', 0.03, 0),
  playSuccess: (): void => {
    tone(523.25, 0.09, 'sine', 0.04, 0)
    tone(659.25, 0.14, 'sine', 0.04, 0.07)
  },
  playNotify: (): void => tone(587.33, 0.12, 'sine', 0.03, 0),
  playError: (): void => {
    tone(220, 0.08, 'triangle', 0.04, 0)
    tone(185, 0.11, 'triangle', 0.04, 0.07)
  },
  playAiDone: (): void => {
    tone(659.25, 0.08, 'sine', 0.03, 0)
    tone(783.99, 0.09, 'sine', 0.03, 0.06)
    tone(987.77, 0.14, 'sine', 0.03, 0.12)
  },
}
