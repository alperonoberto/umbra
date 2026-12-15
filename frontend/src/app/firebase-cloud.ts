// Implementación del guardado en la nube con Firebase Authentication (Google) y Cloud Firestore.
// Este archivo solo se descarga cuando el jugador usa la nube (ver cloud.ts).
import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithCredential,
  signInWithPopup,
  signOut,
  User
} from 'firebase/auth';
import { doc, getDoc, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore';
import { CloudBackend, CloudError, CloudProfile, CloudSave, CloudUser } from './cloud';
import type { FirebaseWebConfig } from './firebase-config';
import { mergeRecords, normalizeGameState } from './game-storage';

const AUTH_ERRORS: Record<string, string> = {
  'auth/popup-closed-by-user': 'Has cerrado la ventana de Google antes de terminar.',
  'auth/cancelled-popup-request': 'Ya hay una ventana de Google abierta.',
  'auth/popup-blocked': 'El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes para este sitio.',
  'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase (Authentication → Configuración → Dominios autorizados).',
  'auth/operation-not-allowed': 'El acceso con Google no está activado en Firebase (Authentication → Método de acceso).',
  'auth/network-request-failed': 'No hay conexión con Google. Comprueba tu red.',
  'auth/internal-error': 'Google no ha podido completar el acceso. Inténtalo de nuevo.'
};

function toUser(user: User): CloudUser {
  return {
    uid: user.uid,
    name: user.displayName ?? user.email ?? 'Viajero',
    email: user.email ?? '',
    photo: user.photoURL
  };
}

function wrap(error: unknown): CloudError {
  const code = String((error as { code?: string })?.code ?? 'desconocido').replace(/^firestore\//, '');
  // Se registra el error completo para poder diagnosticarlo desde la consola del navegador.
  console.error('[Umbra] Error de la nube:', code, error);
  const known: Record<string, string> = {
    ...AUTH_ERRORS,
    'permission-denied': 'Firestore ha rechazado la operación: revisa que las reglas de firestore.rules estén publicadas.',
    'unauthenticated': 'La sesión de Google ha caducado. Cierra sesión y vuelve a entrar.',
    'unavailable': 'Sin conexión con la nube. Se reintentará más tarde.',
    'not-found': 'La base de datos de Firestore no existe en este proyecto.',
    'failed-precondition': 'Firestore no está listo en este proyecto (revisa que la base de datos esté creada).',
    'resource-exhausted': 'Se ha agotado la cuota gratuita de hoy. Se reintentará más tarde.',
    'invalid-argument': 'Firestore no acepta los datos de la partida.'
  };
  return new CloudError(`${known[code] ?? 'No se ha podido conectar con la nube.'} (código: ${code})`, code);
}

export function createFirebaseBackend(config: FirebaseWebConfig): CloudBackend {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  return {
    onUser(callback) {
      return onAuthStateChanged(auth, (user) => callback(user ? toUser(user) : null));
    },

    async signIn(remember) {
      try {
        // La ventana emergente se abre lo primero, dentro del mismo clic: si se esperara antes a
        // otra operación, el navegador la bloquearía. Ventana y no redirección: funciona fuera de
        // Firebase Hosting aunque el navegador bloquee el almacenamiento de terceros.
        const result = await signInWithPopup(auth, provider);
        // «Recordarme» guarda la sesión de forma permanente; si no, termina al cerrar la pestaña.
        // Cambiar la persistencia después traslada la sesión ya iniciada al nuevo almacenamiento.
        await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
        return toUser(result.user);
      } catch (error) {
        throw wrap(error);
      }
    },

    async signInWithGoogleToken(idToken, remember) {
      try {
        const result = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
        await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
        return toUser(result.user);
      } catch (error) {
        throw wrap(error);
      }
    },

    async signOut() {
      await signOut(auth);
    },

    async loadSave(uid) {
      try {
        const snapshot = await getDoc(doc(db, 'users', uid, 'saves', 'current'));
        if (!snapshot.exists()) return null;
        const data = snapshot.data();
        const state = normalizeGameState(JSON.parse(String(data['state'] ?? 'null')));
        if (!state) return null;
        return { savedAt: Number(data['savedAt'] ?? 0), state };
      } catch (error) {
        throw wrap(error);
      }
    },

    async writeSave(uid, save: CloudSave) {
      try {
        const p = save.state.player;
        await setDoc(doc(db, 'users', uid, 'saves', 'current'), {
          state: JSON.stringify(save.state),
          version: save.state.version,
          savedAt: save.savedAt,
          floor: save.state.floor,
          level: p.level,
          turn: save.state.turn,
          status: save.state.status,
          playerClass: p.class,
          heroName: p.name.slice(0, 40),
          updatedAt: serverTimestamp()
        });
      } catch (error) {
        throw wrap(error);
      }
    },

    async loadProfile(uid) {
      try {
        const snapshot = await getDoc(doc(db, 'users', uid));
        if (!snapshot.exists()) return { record: null, settings: null };
        const data = snapshot.data();
        return {
          record: data['record'] ? mergeRecords(data['record'], null) : null,
          settings: data['settings'] ? { music: !!data['settings'].music, sfx: !!data['settings'].sfx } : null
        };
      } catch (error) {
        throw wrap(error);
      }
    },

    async writeProfile(uid, displayName, profile: CloudProfile) {
      try {
        await setDoc(doc(db, 'users', uid), {
          displayName: displayName.slice(0, 80),
          record: mergeRecords(profile.record, null),
          settings: profile.settings ?? { music: true, sfx: true },
          updatedAt: serverTimestamp()
        });
      } catch (error) {
        throw wrap(error);
      }
    }
  };
}
