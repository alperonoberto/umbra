// Audio de Umbra: efectos y música chiptune (8 bits) sintetizados con WebAudio.
// No hace falta ningún archivo de audio: todo se genera con osciladores y ruido.
export type SoundId =
  | 'step' | 'hit' | 'crit' | 'hurt' | 'dodge' | 'death' | 'coin' | 'potion' | 'levelup'
  | 'door' | 'chest' | 'break' | 'magic' | 'note' | 'descend' | 'boss' | 'defeat' | 'click' | 'block'
  | 'warn' | 'explosion' | 'roar' | 'teleport' | 'arrow' | 'heal' | 'victory';

export type TrackId = 'explore' | 'boss';

interface Track {
  bpm: number;
  lead: string[];          // 16 pasos por compás: nota, '.' mantener, '-' silencio
  bass: string[];          // raíz de cada compás
  chords: string[][];      // notas del arpegio de cada compás
  drums: string;           // un compás: k bombo, s caja, h charles, - nada
  bassStyle: 'walk' | 'drive';
  arpFromBar: number;      // el arpegio entra en este compás para dar variación
}

const TRACKS: Record<TrackId, Track> = {
  // «Criptas»: la menor, pausado y lúgubre.
  explore: {
    bpm: 92,
    lead: [
      'E5 . . . C5 . D5 . E5 . . . A4 . . .',
      'F5 . . . E5 . D5 . C5 . . . A4 . . .',
      'G4 . C5 . E5 . . . D5 . C5 . B4 . . .',
      'B4 . . . G#4 . . . E4 . . . - - - -',
      'A5 . . . G5 . E5 . C5 . . . E5 . . .',
      'F5 . E5 . D5 . C5 . A4 . C5 . F5 . . .',
      'G5 . . . F5 . D5 . B4 . D5 . G4 . . .',
      'G#4 . B4 . E5 . . . . . . . - - - -'
    ],
    bass: ['A2', 'F2', 'C3', 'E2', 'A2', 'F2', 'G2', 'E2'],
    chords: [['A3', 'C4', 'E4'], ['F3', 'A3', 'C4'], ['C4', 'E4', 'G4'], ['E3', 'G#3', 'B3'], ['A3', 'C4', 'E4'], ['F3', 'A3', 'C4'], ['G3', 'B3', 'D4'], ['E3', 'G#3', 'B3']],
    drums: 'k - - - h - - - k - - - h - h -',
    bassStyle: 'walk',
    arpFromBar: 4
  },
  // «El trono de hueso»: re menor, rápido y urgente.
  boss: {
    bpm: 152,
    lead: [
      'D5 . F5 . A5 . F5 . D5 . F5 . A5 . C6 .',
      'D6 . . . C6 . A5 . A#5 . . . F5 . . .',
      'E5 . G5 . C6 . G5 . E5 . G5 . C6 . E6 .',
      'C#6 . . . A5 . . . E5 . F5 . G5 . A5 .',
      'D6 . A5 . F5 . A5 . D6 . E6 . F6 . E6 .',
      'D6 . . . A#5 . . . F5 . A#5 . D6 . . .',
      'G5 . A#5 . D6 . A#5 . G5 . A#5 . D6 . G6 .',
      'E6 . C#6 . A5 . E5 . C#5 . E5 . A5 . . .'
    ],
    bass: ['D2', 'A#1', 'C2', 'A1', 'D2', 'A#1', 'G1', 'A1'],
    chords: [['D4', 'F4', 'A4'], ['A#3', 'D4', 'F4'], ['C4', 'E4', 'G4'], ['A3', 'C#4', 'E4'], ['D4', 'F4', 'A4'], ['A#3', 'D4', 'F4'], ['G3', 'A#3', 'D4'], ['A3', 'C#4', 'E4']],
    drums: 'k - h - s - h - k - k - s - h h',
    bassStyle: 'drive',
    arpFromBar: 0
  }
};

const NOTE_INDEX: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };

function noteToFreq(note: string, transpose = 0): number {
  const match = /^([A-G]#?)(-?\d)$/.exec(note);
  if (!match) return 0;
  const midi = (Number(match[2]) + 1) * 12 + NOTE_INDEX[match[1]] + transpose;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface NoteEvent { step: number; freq: number; steps: number; }
interface CompiledTrack { stepSeconds: number; length: number; lead: NoteEvent[]; bass: NoteEvent[]; arp: NoteEvent[]; drums: string[]; }

function compile(track: Track, transpose: number): CompiledTrack {
  const bars = track.lead.length;
  const lead: NoteEvent[] = [];
  track.lead.forEach((bar, b) => {
    const tokens = bar.split(/\s+/);
    tokens.forEach((token, i) => {
      if (token === '.' || token === '-') return;
      let steps = 1;
      while (tokens[i + steps] === '.') steps++;
      lead.push({ step: b * 16 + i, freq: noteToFreq(token, transpose), steps });
    });
  });
  const bass: NoteEvent[] = [];
  const arp: NoteEvent[] = [];
  track.bass.forEach((root, b) => {
    const r = noteToFreq(root, transpose);
    const pattern = track.bassStyle === 'walk' ? [1, 2, 1, 2, 1, 2, 1.5, 2] : [1, 1, 2, 1, 1, 1, 2, 1];
    pattern.forEach((mult, i) => bass.push({ step: b * 16 + i * 2, freq: r * mult, steps: 2 }));
    if (b >= track.arpFromBar) {
      const chord = track.chords[b];
      for (let i = 0; i < 16; i++) arp.push({ step: b * 16 + i, freq: noteToFreq(chord[i % chord.length], transpose + 12), steps: 1 });
    }
  });
  return { stepSeconds: 60 / track.bpm / 4, length: bars * 16, lead, bass, arp, drums: track.drums.split(/\s+/) };
}

/** WAV de 0,1 s en silencio (8 kHz, 8 bits) para el truco del canal multimedia en iOS. */
const SILENT_WAV = (() => {
  const samples = 800;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  text(36, 'data'); view.setUint32(40, samples, true);
  bytes.fill(128, 44);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return 'data:audio/wav;base64,' + btoa(binary);
})();

class SoundEngine {
  private ctx?: AudioContext;
  private sfxGain?: GainNode;
  private musicGain?: GainNode;
  private noiseBuffer?: AudioBuffer;
  private current?: { id: TrackId; transpose: number; track: CompiledTrack };
  private nextTime = 0;
  private step = 0;
  private timer?: ReturnType<typeof setInterval>;
  muted = false;
  musicOn = true;

  constructor() {
    try {
      this.muted = localStorage.getItem('umbra.muted') === '1';
      this.musicOn = localStorage.getItem('umbra.music') !== '0';
    } catch { /* sin almacenamiento */ }
  }

  setMuted(value: boolean): void {
    this.muted = value;
    try { localStorage.setItem('umbra.muted', value ? '1' : '0'); } catch { /* sin almacenamiento */ }
  }

  setMusic(value: boolean): void {
    this.musicOn = value;
    try { localStorage.setItem('umbra.music', value ? '1' : '0'); } catch { /* sin almacenamiento */ }
    if (!value) this.stopMusic();
  }

  private context(): AudioContext | undefined {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new Ctor();
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.32;
        this.sfxGain.connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.16;
        this.musicGain.connect(this.ctx.destination);
        const length = this.ctx.sampleRate * 0.5;
        this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      }
      // iOS deja el contexto en «suspended» o «interrupted» (llamadas, cambiar de app…).
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
      return this.ctx;
    } catch {
      return undefined;
    }
  }

  /** true cuando el navegador ya permite que suene el audio. */
  get ready(): boolean {
    return this.ctx?.state === 'running';
  }

  /**
   * Desbloquea el audio. Debe llamarse dentro de un gesto del usuario que el navegador
   * acepte para el sonido: en iOS solo valen touchend, click y keydown (pointerdown no).
   * Se puede llamar en cada gesto: no hace nada si el audio ya está funcionando.
   */
  unlock(): void {
    this.useMediaChannel();
    const ctx = this.context();
    if (!ctx) return;
    try {
      // Un sonido vacío dentro del gesto es lo que termina de activar el contexto en WebKit.
      const source = ctx.createBufferSource();
      source.buffer = ctx.createBuffer(1, 1, 22050);
      source.connect(ctx.destination);
      source.start(0);
    } catch { /* sin audio */ }
  }

  private mediaChannelReady = false;

  /**
   * En iPhone, Web Audio sigue el interruptor de silencio como si fuera un tono de aviso.
   * Pidiendo la sesión de audio de reproducción (o, en iOS antiguos, reproduciendo un
   * <audio> silencioso en bucle) el juego suena como un vídeo o una canción.
   */
  private useMediaChannel(): void {
    if (this.mediaChannelReady) return;
    try {
      const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
      if (session) {
        session.type = 'playback';
        this.mediaChannelReady = true;
        return;
      }
      if (!/iPad|iPhone|iPod/.test(navigator.userAgent) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
        this.mediaChannelReady = true;
        return;
      }
      const el = document.createElement('audio');
      el.setAttribute('x-webkit-airplay', 'deny');
      el.preload = 'auto';
      el.loop = true;
      el.src = SILENT_WAV;
      void el.play().then(() => { this.mediaChannelReady = true; }).catch(() => undefined);
    } catch { /* sin audio */ }
  }


  private tone(freq: number, duration: number, type: OscillatorType, volume: number, delay = 0, slideTo?: number, out = this.sfxGain, at?: number): void {
    const ctx = this.ctx;
    if (!ctx || !out || freq <= 0) return;
    const t = at ?? ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.008);
    gain.gain.setValueAtTime(volume, t + Math.max(0.01, duration * 0.7));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private noise(duration: number, volume: number, filterFreq: number, delay = 0, type: BiquadFilterType = 'lowpass', out = this.sfxGain, at?: number): void {
    const ctx = this.ctx;
    if (!ctx || !out || !this.noiseBuffer) return;
    const t = at ?? ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(filter).connect(gain).connect(out);
    source.start(t);
    source.stop(t + duration + 0.02);
  }

  // ------------------------------------------------------------ música

  /** Reproduce un tema en bucle. `transpose` (semitonos) da a cada región su propio color. */
  playMusic(id: TrackId, transpose = 0): void {
    if (!this.musicOn) return;
    if (!this.context()) return;
    if (this.current?.id === id && this.current.transpose === transpose && this.timer) return;
    this.current = { id, transpose, track: compile(TRACKS[id], transpose) };
    this.step = 0;
    this.nextTime = this.ctx!.currentTime + 0.08;
    if (this.musicGain) {
      this.musicGain.gain.cancelScheduledValues(this.ctx!.currentTime);
      this.musicGain.gain.setValueAtTime(0.16, this.ctx!.currentTime);
    }
    if (!this.timer) this.timer = setInterval(() => this.schedule(), 25);
  }

  stopMusic(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.current = undefined;
  }

  currentTrack(): TrackId | undefined {
    return this.current?.id;
  }

  private schedule(): void {
    const ctx = this.ctx;
    const current = this.current;
    if (!ctx || !current) return;
    const { track } = current;
    // Si la pestaña estuvo en segundo plano, no intentes recuperar todas las notas perdidas.
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.12) {
      const step = this.step;
      const t = this.nextTime;
      const out = this.musicGain;
      for (const n of track.lead) if (n.step === step) {
        this.tone(n.freq, n.steps * track.stepSeconds * 0.95, 'square', 0.07, 0, undefined, out, t);
        this.tone(n.freq * 1.005, n.steps * track.stepSeconds * 0.9, 'square', 0.025, 0, undefined, out, t); // coro leve
      }
      for (const n of track.bass) if (n.step === step) this.tone(n.freq, n.steps * track.stepSeconds * 0.9, 'triangle', 0.16, 0, undefined, out, t);
      for (const n of track.arp) if (n.step === step) this.tone(n.freq, track.stepSeconds * 0.6, 'square', 0.018, 0, undefined, out, t);
      const drum = track.drums[step % 16];
      if (drum === 'k') this.tone(150, 0.12, 'sine', 0.28, 0, 42, out, t);
      if (drum === 's') this.noise(0.09, 0.16, 1800, 0, 'highpass', out, t);
      if (drum === 'h') this.noise(0.03, 0.05, 7000, 0, 'highpass', out, t);
      this.step = (step + 1) % track.length;
      this.nextTime += track.stepSeconds;
    }
  }

  // ------------------------------------------------------------ efectos

  play(id: SoundId): void {
    if (this.muted || !this.context()) return;
    switch (id) {
      case 'step': this.noise(0.05, 0.08, 900); break;
      case 'click': this.tone(660, 0.05, 'square', 0.05); break;
      case 'hit': this.noise(0.09, 0.35, 2200); this.tone(180, 0.09, 'square', 0.12, 0, 90); break;
      case 'crit':
        this.noise(0.14, 0.5, 3200); this.tone(260, 0.16, 'sawtooth', 0.18, 0, 70);
        this.tone(1200, 0.12, 'square', 0.08, 0.02, 600); break;
      case 'block': this.tone(900, 0.12, 'triangle', 0.15, 0, 700); this.noise(0.05, 0.2, 5000, 0, 'highpass'); break;
      case 'hurt': this.tone(220, 0.18, 'sawtooth', 0.16, 0, 110); this.noise(0.1, 0.25, 1200); break;
      case 'dodge': this.noise(0.12, 0.15, 3000, 0, 'highpass'); this.tone(500, 0.1, 'sine', 0.06, 0, 900); break;
      case 'death': this.tone(300, 0.35, 'square', 0.1, 0, 60); this.noise(0.3, 0.2, 700); break;
      case 'coin': this.tone(988, 0.07, 'square', 0.07); this.tone(1319, 0.14, 'square', 0.07, 0.06); break;
      case 'potion': [523, 659, 784].forEach((f, i) => this.tone(f, 0.12, 'sine', 0.12, i * 0.05)); break;
      case 'levelup': [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.22, 'square', 0.07, i * 0.07)); break;
      case 'victory': [392, 523, 659, 784, 659, 1047].forEach((f, i) => this.tone(f, i === 5 ? 0.6 : 0.16, 'square', 0.08, i * 0.12)); break;
      case 'door': this.tone(110, 0.25, 'sawtooth', 0.08, 0, 80); this.noise(0.2, 0.12, 400); break;
      case 'chest': this.noise(0.1, 0.2, 600); [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.08, 0.08 + i * 0.06)); break;
      case 'break': this.noise(0.22, 0.4, 1400); this.tone(140, 0.12, 'square', 0.1, 0, 70); break;
      case 'magic': this.tone(400, 0.25, 'sawtooth', 0.08, 0, 1600); this.noise(0.2, 0.12, 4000, 0.05, 'highpass'); break;
      case 'arrow': this.noise(0.12, 0.15, 2500, 0, 'bandpass'); this.tone(900, 0.08, 'triangle', 0.05, 0, 500); break;
      case 'heal': [660, 880, 1100].forEach((f, i) => this.tone(f, 0.15, 'triangle', 0.07, i * 0.05)); break;
      case 'note': this.tone(784, 0.18, 'triangle', 0.12); this.tone(1175, 0.2, 'triangle', 0.08, 0.06); break;
      case 'descend': [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.1, i * 0.09)); break;
      case 'boss': this.tone(55, 1.2, 'sawtooth', 0.18, 0, 40); this.noise(1, 0.2, 200); break;
      case 'roar': this.tone(90, 0.9, 'sawtooth', 0.2, 0, 45); this.tone(130, 0.7, 'square', 0.08, 0.05, 60); this.noise(0.8, 0.25, 500); break;
      case 'warn': this.tone(880, 0.09, 'square', 0.07); this.tone(880, 0.09, 'square', 0.07, 0.14); break;
      case 'explosion': this.noise(0.5, 0.55, 900); this.tone(90, 0.4, 'square', 0.15, 0, 35); break;
      case 'teleport': this.tone(300, 0.3, 'sine', 0.1, 0, 1800); this.tone(1800, 0.3, 'sine', 0.06, 0.15, 300); break;
      case 'defeat': [330, 294, 262, 196].forEach((f, i) => this.tone(f, 0.45, 'sawtooth', 0.08, i * 0.22)); break;
    }
  }
}

export const sound = new SoundEngine();
