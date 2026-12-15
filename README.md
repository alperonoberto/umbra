# Umbra: La última vigilia

RPG roguelite de fantasía oscura para un jugador, en pixel art isométrico. Baja por una mazmorra generada al azar, combate por turnos, sube de nivel, consigue botín e intenta superar tu récord. Está hecho con Angular y Phaser y funciona en el navegador.

## Requisitos

- [Node.js](https://nodejs.org/) 24 o posterior (incluye npm).
- Un navegador actualizado.

## Ejecutar en tu ordenador

```bash
cd frontend
npm install
npm start
```

Después abre en el navegador la dirección que aparece en la terminal.

## Cómo se juega

- Elige una clase, una vestimenta y un nombre, y pulsa **Comenzar**.
- **Haz clic** en una casilla para caminar hasta ella, o en un enemigo para atacarlo.
- Usa **WASD** o las **flechas** para moverte casilla a casilla. Choca contra puertas, cofres o barriles para usarlos.
- **1** ataca, **2** usa la habilidad de clase, **3** bebe una poción, **Espacio** pasa el turno, **Tab** cambia de objetivo y **E** baja por la escalera.
- Los enemigos actúan después de cada acción tuya.
- Las casillas que parpadean recibirán un ataque en el turno siguiente: apártate.
- Si mueres, la partida termina. Pulsa **?** dentro del juego para ver la ayuda.

## Guardar la partida

- La partida se guarda sola en el navegador. Puedes cerrar la pestaña y continuar más tarde en el mismo navegador.
- Si el juego tiene activado el guardado en la nube, puedes iniciar sesión con Google para continuar en cualquier dispositivo. Es opcional: sin cuenta se puede jugar igual.

## Publicar tu propia copia

El repositorio incluye un flujo de GitHub Actions que compila el juego y lo publica en GitHub Pages con cada push a la rama `main`.

1. Haz un fork o sube el código a un repositorio de GitHub.
2. En el repositorio, ve a **Settings → Pages** y en **Source** elige **GitHub Actions**.
3. Haz un push a `main`. Al terminar, el juego estará en `https://<tu-usuario>.github.io/<tu-repositorio>/`.

Si prefieres otro alojamiento, compila con `npm run build` dentro de `frontend` y sube el contenido de `frontend/dist/frontend/browser`.

## Activar el inicio de sesión con Google (opcional)

Sin este paso el juego funciona igual, guardando solo en el navegador. Para activar el guardado en la nube necesitas un proyecto gratuito de Firebase:

1. Crea un proyecto en la [consola de Firebase](https://console.firebase.google.com/).
2. En **Authentication → Método de acceso**, activa **Google**.
3. En **Authentication → Configuración → Dominios autorizados**, añade el dominio donde publiques el juego.
4. Crea una base de datos en **Firestore Database** y, en la pestaña **Reglas**, pega el contenido del archivo `firestore.rules`.
5. En **Configuración del proyecto → Tus apps**, registra una app web y copia los valores de su configuración en `FIREBASE_CONFIG`, dentro de `frontend/src/app/firebase-config.ts`. Para desactivar la nube, pon `null` en su lugar.

Esos valores identifican el proyecto pero no son secretos: lo que protege los datos son las reglas de Firestore y la lista de dominios autorizados.

## Estructura del proyecto

| Carpeta o archivo | Contenido |
| --- | --- |
| `frontend/src/app/` | Código del juego: reglas, escena, gráficos, sonido, guardado y cuenta. |
| `frontend/src/app/firebase-config.ts` | Configuración de Firebase (`null` = sin guardado en la nube). |
| `firestore.rules` | Reglas de seguridad para la base de datos de Firestore. |
| `.github/workflows/deploy.yml` | Publicación automática en GitHub Pages. |

## Licencia

GPL-3.0. Consulta el archivo [LICENSE](LICENSE).
