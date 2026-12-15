// Botón oficial «Iniciar sesión con Google» (Google Identity Services).
//
// Se usa en lugar de la ventana emergente de Firebase porque en iPhone (Safari y Chrome, que
// usa el mismo motor) esa ventana se bloquea y, aunque se permita, se queda en blanco: Firebase
// entrega el resultado a través de su propio dominio y el iPhone aísla ese almacenamiento.
// Google dibuja este botón dentro del juego, abre su ventana en el mismo toque y devuelve el
// token directamente; después se entrega a Firebase con signInWithCredential.

interface GsiCredentialResponse { credential: string; }
interface GsiApi {
  initialize(config: Record<string, unknown>): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
}
declare global {
  interface Window { google?: { accounts?: { id?: GsiApi } }; }
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client?hl=es';
let loading: Promise<GsiApi> | null = null;
let initializedFor: string | null = null;
let onCredential: ((idToken: string) => void) | null = null;

function loadScript(): Promise<GsiApi> {
  loading ??= new Promise<GsiApi>((resolve, reject) => {
    const ready = () => window.google?.accounts?.id;
    if (ready()) { resolve(ready()!); return; }
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (ready() ? resolve(ready()!) : reject(new Error('Google Identity Services no está disponible.')));
    script.onerror = () => reject(new Error('No se ha podido cargar el botón de Google.'));
    document.head.appendChild(script);
    setTimeout(() => reject(new Error('El botón de Google tarda demasiado en cargar.')), 10_000);
  }).catch((error) => {
    loading = null; // permite reintentarlo más tarde
    throw error;
  });
  return loading;
}

/**
 * Dibuja el botón de Google dentro de `container`. Cada vez que el jugador elige una cuenta
 * se llama a `callback` con el token de identidad de Google.
 */
export async function renderGoogleButton(container: HTMLElement, clientId: string, callback: (idToken: string) => void): Promise<void> {
  const gsi = await loadScript();
  onCredential = callback;
  if (initializedFor !== clientId) {
    gsi.initialize({
      client_id: clientId,
      callback: (response: GsiCredentialResponse) => onCredential?.(response.credential),
      ux_mode: 'popup',
      auto_select: false,
      itp_support: true,
      use_fedcm_for_button: true,
      context: 'signin'
    });
    initializedFor = clientId;
  }
  container.replaceChildren();
  gsi.renderButton(container, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'continue_with',
    shape: 'rectangular',
    logo_alignment: 'center',
    width: String(Math.max(200, Math.min(400, Math.floor(container.clientWidth || 320))))
  });
}
