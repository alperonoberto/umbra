// Configuración web de Firebase para el guardado en la nube.
//
// Mientras sea `null`, el juego funciona solo con el almacenamiento del navegador y el botón
// «Guardar en la nube» no aparece. Para activarlo, pega aquí el objeto `firebaseConfig` de
// Consola de Firebase → Configuración del proyecto → Tus apps → App web.
// Estos valores no son secretos: identifican el proyecto; la seguridad la dan las reglas
// de Firestore (firestore.rules) y la lista de dominios autorizados de Authentication.
export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

export const FIREBASE_CONFIG: FirebaseWebConfig | null = null;
