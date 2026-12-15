// Almacenamiento en el navegador.
//
// - localStorage: lo que debe sobrevivir al cierre del navegador (partida, récord, ajustes).
//   Cada perfil (invitado o cuenta de Google) tiene sus propias claves.
// - sessionStorage: lo que solo vale para esta pestaña (identificador de pestaña, ayuda ya
//   mostrada, pista de sesión de Google sin «recordarme»).
// - BroadcastChannel: avisa cuando el mismo perfil está abierto en otra pestaña.
import { GameState } from './game-rules';

export const GUEST_PROFILE = 'invitado';

const SAVE_PREFIX = 'umbra.save.v3:';
const RECORD_PREFIX = 'umbra.record.v1:';
const LEGACY_SAVE_KEYS = ['umbra.save.v2', 'umbra.save.v1'];
const LEGACY_RECORD_KEY = 'umbra.record.v1';

export interface RunRecord {
  bestFloor: number;
  bestScore: number;
  runs: number;
  totalKills: number;
}

/** Partida guardada junto con el momento en que se guardó (para resolver conflictos con la nube). */
export interface StoredGame {
  savedAt: number;
  state: GameState;
}

const EMPTY_RECORD: RunRecord = { bestFloor: 0, bestScore: 0, runs: 0, totalKills: 0 };

// ---------------------------------------------------------------- acceso seguro

function local(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

function session(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

function read(storage: Storage | null, key: string): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}

function write(storage: Storage | null, key: string, value: string): void {
  try { storage?.setItem(key, value); } catch { /* lleno o desactivado: el juego sigue */ }
}

function remove(storage: Storage | null, key: string): void {
  try { storage?.removeItem(key); } catch { /* sin almacenamiento */ }
}

// ---------------------------------------------------------------- partida

/** Mueve la partida y el récord de la versión anterior (sin perfiles) al perfil de invitado. */
export function migrateLegacyStorage(): void {
  const store = local();
  if (!store) return;
  for (const legacyKey of LEGACY_SAVE_KEYS) {
    const raw = read(store, legacyKey);
    if (raw && legacyKey === 'umbra.save.v2' && !read(store, SAVE_PREFIX + GUEST_PROFILE)) {
      try {
        const state = normalizeGameState(JSON.parse(raw));
        if (state) write(store, SAVE_PREFIX + GUEST_PROFILE, JSON.stringify({ savedAt: Date.now(), state }));
      } catch { /* partida corrupta: se descarta */ }
    }
    remove(store, legacyKey);
  }
  const record = read(store, LEGACY_RECORD_KEY);
  if (record && !read(store, RECORD_PREFIX + GUEST_PROFILE)) write(store, RECORD_PREFIX + GUEST_PROFILE, record);
  remove(store, LEGACY_RECORD_KEY);
}

export function loadSavedGame(profile: string): StoredGame | null {
  const raw = read(local(), SAVE_PREFIX + profile);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredGame>;
    const state = normalizeGameState(parsed.state);
    if (!state) {
      remove(local(), SAVE_PREFIX + profile);
      return null;
    }
    return { savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0, state };
  } catch {
    return null;
  }
}

export function saveGame(state: GameState, profile: string, savedAt = Date.now()): StoredGame {
  const stored = { savedAt, state };
  write(local(), SAVE_PREFIX + profile, JSON.stringify(stored));
  return stored;
}

export function clearSavedGame(profile: string): void {
  remove(local(), SAVE_PREFIX + profile);
}

// ---------------------------------------------------------------- récord

export function loadRecord(profile: string): RunRecord {
  const raw = read(local(), RECORD_PREFIX + profile);
  if (!raw) return { ...EMPTY_RECORD };
  try {
    return { ...EMPTY_RECORD, ...(JSON.parse(raw) as Partial<RunRecord>) };
  } catch {
    return { ...EMPTY_RECORD };
  }
}

export function saveRecord(record: RunRecord, profile: string): void {
  write(local(), RECORD_PREFIX + profile, JSON.stringify(record));
}

/** Combina dos récords quedándose con lo mejor de cada uno. */
export function mergeRecords(a: Partial<RunRecord> | null | undefined, b: Partial<RunRecord> | null | undefined): RunRecord {
  const x = { ...EMPTY_RECORD, ...(a ?? {}) };
  const y = { ...EMPTY_RECORD, ...(b ?? {}) };
  return {
    bestFloor: Math.max(x.bestFloor, y.bestFloor),
    bestScore: Math.max(x.bestScore, y.bestScore),
    runs: Math.max(x.runs, y.runs),
    totalKills: Math.max(x.totalKills, y.totalKills)
  };
}

// ---------------------------------------------------------------- ajustes y pestaña

export function readLocalFlag(key: string): string | null {
  return read(local(), key);
}

export function writeLocalFlag(key: string, value: string | null): void {
  if (value === null) remove(local(), key);
  else write(local(), key, value);
}

export function readSessionFlag(key: string): string | null {
  return read(session(), key);
}

export function writeSessionFlag(key: string, value: string | null): void {
  if (value === null) remove(session(), key);
  else write(session(), key, value);
}

/** Identificador de esta pestaña: se conserva al recargar, pero cada pestaña nueva tiene el suyo. */
export function tabId(): string {
  let id = readSessionFlag('umbra.tab');
  if (!id) {
    id = Math.random().toString(36).slice(2, 10);
    writeSessionFlag('umbra.tab', id);
  }
  return id;
}

// ---------------------------------------------------------------- validación

export function normalizeGameState(value: unknown): GameState | null {
  if (!isGameState(value)) return null;
  // Partidas guardadas antes de añadir zonas de peligro y enemigos con habilidades.
  return {
    ...value,
    hazards: Array.isArray(value.hazards) ? value.hazards : [],
    enemies: value.enemies.map((e) => ({ ...e, dodge: e.dodge ?? 0, cooldown: e.cooldown ?? 0, phase: e.phase ?? 1 }))
  };
}

function isGameState(value: unknown): value is GameState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<GameState>;
  return candidate.version === 2 && !!candidate.player && Array.isArray(candidate.enemies) &&
    typeof candidate.tiles === 'string' && typeof candidate.discovered === 'string' &&
    typeof candidate.width === 'number' && candidate.tiles.length === candidate.width * (candidate.height ?? 0) &&
    ['active', 'defeat'].includes(candidate.status ?? '') && Array.isArray(candidate.log);
}

// ---------------------------------------------------------------- varias pestañas

type TabMessage =
  | { type: 'hello'; tab: string; profile: string }
  | { type: 'here'; tab: string; profile: string }
  | { type: 'takeover'; tab: string; profile: string };

/**
 * Detecta si el mismo perfil está abierto en otra pestaña. Si dos pestañas guardaran a la vez,
 * una sobrescribiría la partida de la otra: la pestaña que toma el control pausa a las demás.
 */
export class TabGuard {
  private channel?: BroadcastChannel;
  private readonly id = tabId();

  constructor(
    private readonly profile: () => string,
    private readonly onConflict: () => void,
    private readonly onPaused: () => void
  ) {
    try {
      this.channel = new BroadcastChannel('umbra');
      this.channel.onmessage = (event: MessageEvent<TabMessage>) => this.receive(event.data);
    } catch {
      this.channel = undefined; // navegador sin BroadcastChannel: no hay aviso, pero el juego funciona
    }
  }

  announce(): void {
    this.post({ type: 'hello', tab: this.id, profile: this.profile() });
  }

  takeOver(): void {
    this.post({ type: 'takeover', tab: this.id, profile: this.profile() });
  }

  close(): void {
    this.channel?.close();
  }

  private receive(message: TabMessage): void {
    if (!message || message.tab === this.id || message.profile !== this.profile()) return;
    if (message.type === 'hello') {
      this.post({ type: 'here', tab: this.id, profile: this.profile() });
      this.onConflict();
    } else if (message.type === 'here') {
      this.onConflict();
    } else if (message.type === 'takeover') {
      this.onPaused();
    }
  }

  private post(message: TabMessage): void {
    try { this.channel?.postMessage(message); } catch { /* canal cerrado */ }
  }
}
