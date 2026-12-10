const SOUND_PREF_KEY = 'sparktown_sound_enabled';

let audioCtx = null;

export function isSoundEnabled() {
  const val = localStorage.getItem(SOUND_PREF_KEY);
  return val === null ? true : val === 'true';
}

export function setSoundEnabled(enabled) {
  localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
}

function playTone(freq, duration, type = 'square', delay = 0) {
  if (!isSoundEnabled()) return;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
    }
    const now = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  } catch (_) {}
}

export function playCorrectSound() {
  playTone(523.25, 0.08, 'square', 0);
  playTone(659.25, 0.1, 'square', 0.07);
}

export function playWrongSound() {
  playTone(196, 0.12, 'sawtooth', 0);
}

export function playBuySound() {
  playTone(587.33, 0.07, 'square', 0);
  playTone(880, 0.12, 'square', 0.06);
}
