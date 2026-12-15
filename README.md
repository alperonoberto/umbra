# Umbra: La última vigilia

![Umbra: La última vigilia. Un caballero, una maga y un bardo en una cripta isométrica, frente a esqueletos y un gran guardián de piedra.](docs/banner.png)

RPG roguelite de fantasía oscura para un jugador, en pixel art isométrico. Baja por una mazmorra generada al azar, combate por turnos, sube de nivel, consigue botín e intenta superar tu récord. Está hecho con Angular y Phaser y funciona en el navegador.

## Prueba el juego
![Enlace al juego](https://alperonoberto.github.io/umbra)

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

**En el móvil:** desliza el dedo sobre el tablero para moverte (si lo mantienes, sigues andando) y toca una casilla o un enemigo para ir o atacar. Los botones de abajo sirven para atacar, usar la habilidad, beber pociones y esperar. Para instalar el juego como una app, usa la opción **Añadir a pantalla de inicio** del navegador.

## Guardar la partida

- La partida se guarda sola en el navegador. Puedes cerrar la pestaña y continuar más tarde en el mismo navegador.
- Si el juego tiene activado el guardado en la nube, puedes iniciar sesión con Google para continuar en cualquier dispositivo. Es opcional: sin cuenta se puede jugar igual.

## Estructura del proyecto

| Carpeta o archivo | Contenido |
| --- | --- |
| `frontend/src/app/` | Código del juego: reglas, escena, gráficos, sonido, guardado y cuenta. |
| `frontend/src/app/firebase-config.ts` | Configuración de Firebase (`null` = sin guardado en la nube). |
| `firestore.rules` | Reglas de seguridad para la base de datos de Firestore. |
| `.github/workflows/deploy.yml` | Publicación automática en GitHub Pages. |

## Licencia

GPL-3.0. Consulta el archivo [LICENSE](LICENSE).
