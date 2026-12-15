// Contrato del guardado en la nube. La implementación con Firebase (firebase-cloud.ts) se carga
// bajo demanda para que el SDK no aumente el tamaño de la carga inicial del juego.
import type { GameState } from './game-rules';
import type { RunRecord } from './game-storage';
import { FIREBASE_CONFIG } from './firebase-config';

export interface CloudUser {
  uid: string;
  name: string;
  email: string;
  photo: string | null;
}

export interface CloudSave {
  savedAt: number;
  state: GameState;
}

export interface CloudSettings {
  music: boolean;
  sfx: boolean;
}

export interface CloudProfile {
  record: RunRecord | null;
  settings: CloudSettings | null;
}

export interface CloudBackend {
  /** Avisa del usuario actual al arrancar y en cada cambio de sesión. Devuelve la función para dejar de escuchar. */
  onUser(callback: (user: CloudUser | null) => void): () => void;
  /** Ventana emergente de Firebase (alternativa si el botón oficial de Google no carga). */
  signIn(remember: boolean): Promise<CloudUser>;
  /** Inicia sesión en Firebase con el token que devuelve el botón oficial de Google. */
  signInWithGoogleToken(idToken: string, remember: boolean): Promise<CloudUser>;
  signOut(): Promise<void>;
  loadSave(uid: string): Promise<CloudSave | null>;
  writeSave(uid: string, save: CloudSave): Promise<void>;
  loadProfile(uid: string): Promise<CloudProfile>;
  writeProfile(uid: string, displayName: string, profile: CloudProfile): Promise<void>;
}

export class CloudError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

export function isCloudConfigured(): boolean {
  return FIREBASE_CONFIG !== null;
}

let backend: Promise<CloudBackend> | null = null;

export function loadCloudBackend(): Promise<CloudBackend> {
  if (!FIREBASE_CONFIG) return Promise.reject(new CloudError('El guardado en la nube no está configurado.', 'not-configured'));
  const config = FIREBASE_CONFIG;
  backend ??= import('./firebase-cloud').then((m) => m.createFirebaseBackend(config));
  return backend;
}
