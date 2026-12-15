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

export const FIREBASE_CONFIG: FirebaseWebConfig | null = {
  apiKey: 'AIzaSyAW9JPnpey50P8csRWJjtYP3_djXu5lR74',
  authDomain: 'umbra-9f3e2.firebaseapp.com',
  projectId: 'umbra-9f3e2',
  storageBucket: 'umbra-9f3e2.firebasestorage.app',
  messagingSenderId: '966769677983',
  appId: '1:966769677983:web:c5b396dd105038a78af4aa'
};

// Identificador del cliente web de OAuth de Google para el botón oficial de inicio de sesión.
// Lo crea Firebase al activar el proveedor Google: Authentication → Método de acceso → Google →
// «Configuración del SDK web» → «ID de cliente web». Su lista de «Orígenes autorizados de
// JavaScript» (Google Cloud → APIs y servicios → Credenciales) debe incluir el dominio del juego.
// Si es `null`, se usa la ventana emergente de Firebase (no funciona en iPhone).
export const GOOGLE_CLIENT_ID: string | null = '966769677983-dcgc2bm8hkhm8fpjbrlc3k3pisq0n7tk.apps.googleusercontent.com';
