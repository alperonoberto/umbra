// Cuenta opcional de Google y sincronización con la nube.
//
// El juego funciona siempre en local. Con sesión iniciada, además se sube la partida a Firestore,
// pero sin escribir en cada turno: solo cuando pasa algo importante (piso, nivel, muerte), al
// ocultar la pestaña y, como mucho, cada 30 segundos.
import { computed, Injectable, signal } from '@angular/core';
import { CloudBackend, CloudError, CloudProfile, CloudSave, CloudSettings, CloudUser, isCloudConfigured, loadCloudBackend } from './cloud';
import type { GameState } from './game-rules';
import { GUEST_PROFILE, readLocalFlag, readSessionFlag, RunRecord, StoredGame, writeLocalFlag, writeSessionFlag } from './game-storage';

export type SyncState = 'off' | 'pending' | 'saving' | 'saved' | 'error';
export type SaveChoice = 'none' | 'local' | 'cloud' | 'ask';

const HINT_KEY = 'umbra.cloud.hint';
const SYNC_INTERVAL_MS = 30_000;
const RESTORE_TIMEOUT_MS = 5_000;

/** Decide qué partida conservar al juntar la de este navegador con la de la nube. */
export function chooseSave(local: StoredGame | null, cloud: CloudSave | null): SaveChoice {
  if (!local && !cloud) return 'none';
  if (local && !cloud) return 'local';
  if (!local && cloud) return 'cloud';
  const a = local!.state, b = cloud!.state;
  const same = a.floor === b.floor && a.turn === b.turn && a.player.name === b.player.name &&
    a.player.class === b.player.class && a.status === b.status;
  return same ? 'local' : 'ask';
}

/** Momentos clave de una partida: cuando cambian, se sube a la nube sin esperar. */
function milestone(state: GameState): string {
  return `${state.player.name}|${state.floor}|${state.player.level}|${state.status}|${state.stats.bossKills}`;
}

@Injectable({ providedIn: 'root' })
export class AccountService {
  readonly configured = isCloudConfigured();
  readonly user = signal<CloudUser | null>(null);
  readonly syncState = signal<SyncState>('off');
  readonly lastSyncedAt = signal<number | null>(null);
  readonly error = signal<string | null>(null);
  readonly working = signal(false);
  readonly profile = computed(() => this.user()?.uid ?? GUEST_PROFILE);

  private backend?: CloudBackend;
  private pending: CloudSave | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private lastMilestone = '';
  private stopListening?: () => void;
  private onSignedOutElsewhere?: () => void;

  /** ¿Inició sesión antes en este navegador (recordado) o en esta pestaña (sin recordar)? */
  hadSession(): boolean {
    return this.configured && (readLocalFlag(HINT_KEY) === '1' || readSessionFlag(HINT_KEY) === '1');
  }

  /**
   * Recupera la sesión de Google al cargar la página. Solo descarga Firebase si el jugador
   * ya había iniciado sesión: los invitados no pagan ese coste.
   */
  async restore(onSignedOutElsewhere: () => void): Promise<CloudUser | null> {
    this.onSignedOutElsewhere = onSignedOutElsewhere;
    if (!this.hadSession()) return null;
    try {
      const backend = await this.load();
      const user = await new Promise<CloudUser | null>((resolve) => {
        const timeout = setTimeout(() => resolve(null), RESTORE_TIMEOUT_MS);
        let first = true;
        this.stopListening?.();
        this.stopListening = backend.onUser((current) => {
          if (first) {
            first = false;
            clearTimeout(timeout);
            resolve(current);
            return;
          }
          // La sesión se cerró desde otra pestaña o caducó.
          if (!current && this.user()) this.handleSignedOut();
        });
      });
      if (!user) this.clearHints();
      this.setUser(user);
      return user;
    } catch (error) {
      this.error.set(error instanceof CloudError ? error.message : 'No se ha podido recuperar la sesión.');
      return null;
    }
  }

  /** Descarga Firebase en segundo plano al abrir el diálogo, para abrir la ventana de Google al instante. */
  preload(): void {
    if (this.configured) void this.load().catch(() => undefined);
  }

  async signIn(remember: boolean, idToken?: string): Promise<CloudUser> {
    this.working.set(true);
    this.error.set(null);
    try {
      const backend = this.backend ?? await this.load();
      const user = idToken ? await backend.signInWithGoogleToken(idToken, remember) : await backend.signIn(remember);
      this.clearHints();
      if (remember) writeLocalFlag(HINT_KEY, '1');
      else writeSessionFlag(HINT_KEY, '1');
      this.stopListening ??= backend.onUser((current) => {
        if (!current && this.user()) this.handleSignedOut();
      });
      this.setUser(user);
      return user;
    } catch (error) {
      const message = error instanceof CloudError ? error.message : 'No se ha podido iniciar sesión.';
      this.error.set(message);
      throw error;
    } finally {
      this.working.set(false);
    }
  }

  async signOut(): Promise<void> {
    this.working.set(true);
    try {
      await this.flush();
      await this.backend?.signOut();
    } finally {
      this.clearHints();
      this.setUser(null);
      this.working.set(false);
    }
  }

  async loadSave(): Promise<CloudSave | null> {
    const user = this.user();
    if (!user || !this.backend) return null;
    return this.backend.loadSave(user.uid);
  }

  async loadProfile(): Promise<CloudProfile> {
    const user = this.user();
    if (!user || !this.backend) return { record: null, settings: null };
    return this.backend.loadProfile(user.uid);
  }

  async saveProfile(record: RunRecord, settings: CloudSettings): Promise<void> {
    const user = this.user();
    if (!user || !this.backend) return;
    try {
      await this.backend.writeProfile(user.uid, user.name, { record, settings });
    } catch (error) {
      this.fail(error);
    }
  }

  /** Programa la subida de la partida: inmediata en momentos clave, agrupada el resto del tiempo. */
  queueSave(save: StoredGame, force = false): void {
    if (!this.user()) return;
    this.pending = { savedAt: save.savedAt, state: save.state };
    const key = milestone(save.state);
    if (force || key !== this.lastMilestone) {
      void this.flush();
      return;
    }
    this.syncState.set('pending');
    this.timer ??= setTimeout(() => { this.timer = undefined; void this.flush(); }, SYNC_INTERVAL_MS);
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const user = this.user();
    const save = this.pending;
    if (!user || !save || !this.backend) return;
    this.pending = null;
    this.syncState.set('saving');
    try {
      await this.backend.writeSave(user.uid, save);
      this.lastMilestone = milestone(save.state);
      this.lastSyncedAt.set(Date.now());
      this.syncState.set(this.pending ? 'pending' : 'saved');
      this.error.set(null);
    } catch (error) {
      this.pending ??= save; // se reintentará en la próxima subida
      this.fail(error);
    }
  }

  private fail(error: unknown): void {
    this.syncState.set('error');
    this.error.set(error instanceof CloudError ? error.message : 'No se ha podido guardar en la nube.');
  }

  private async load(): Promise<CloudBackend> {
    this.backend ??= await loadCloudBackend();
    return this.backend;
  }

  private setUser(user: CloudUser | null): void {
    this.user.set(user);
    this.syncState.set(user ? 'saved' : 'off');
    this.lastMilestone = '';
    if (!user) {
      this.pending = null;
      this.lastSyncedAt.set(null);
    }
  }

  private handleSignedOut(): void {
    this.clearHints();
    this.setUser(null);
    this.onSignedOutElsewhere?.();
  }

  private clearHints(): void {
    writeLocalFlag(HINT_KEY, null);
    writeSessionFlag(HINT_KEY, null);
  }
}
