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

// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyAW9JPnpey50P8csRWJjtYP3_djXu5lR74",
  authDomain: "umbra-9f3e2.firebaseapp.com",
  projectId: "umbra-9f3e2",
  storageBucket: "umbra-9f3e2.firebasestorage.app",
  messagingSenderId: "966769677983",
  appId: "1:966769677983:web:c5b396dd105038a78af4aa"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
