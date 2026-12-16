# TDT

TDT es el launcher de escritorio de Tierra de Todos para Windows. Usa Electron para la ventana y el proceso principal, React y Vite para la interfaz, y la API de Tierra de Todos para la cuenta, el catálogo de instalaciones y los eventos de sesión.

## Arrancar el proyecto

Abre PowerShell en la raíz del repositorio. El proyecto se ha ejecutado con Node.js 24 y pnpm 11.21.0. Para trabajar con una cuenta local, inicia primero la API y la web de Tierra de Todos.

```powershell
node --version
pnpm --version
pnpm install
if (!(Test-Path .env)) { Copy-Item .env.example .env }
pnpm run start
```

Copia `.env.example` solo si todavía no tienes un `.env`. Estos son los valores del ejemplo local.

```dotenv
VITE_TDT_API_BASE_URL=http://localhost:3005
VITE_TDT_WEBSITE_URL=http://localhost:5173
```

| Comando | Uso |
| --- | --- |
| `pnpm run start` | Compila la interfaz y abre Electron. Úsalo después de cambios en el proceso principal o antes de verificar el resultado final. |
| `pnpm run dev` | Inicia Vite en el puerto 5175. Déjalo abierto y ejecuta `pnpm run start:dev` en otra terminal para trabajar con recarga en caliente. |
| `pnpm run build` | Compila la interfaz a `dist/`. |
| `pnpm run start:built` | Abre en Electron la interfaz que ya existe en `dist/`. |

En Windows, la **X** manda TDT a la bandeja. Para cargar cambios en Electron, cierra Minecraft y elige **Salir de TDT** en el menú del icono junto al reloj. Después vuelve a ejecutar `pnpm run start`.

## Qué archivo modificar para cada cambio

| Quiero cambiar… | Archivo y punto de entrada |
| --- | --- |
| La escala inicial, el volumen de música y otras opciones de Minecraft | [tdt-game-modpack.js](electron/game/tdt-game-modpack.js), función `setMinecraftLaunchOptions`. |
| Resolución, pantalla completa o modo de ventana | [launcher-preferences.js](src/shared/launcher-preferences.js), valores de `gameDisplayModes`. La elección inicial está en `defaultLauncherPreferences.displayMode`. |
| Qué hace TDT al abrir o cerrar Minecraft | [launcher-preferences.js](src/shared/launcher-preferences.js), valores `launcherAction` y `restoreLauncher`, y [main.js](electron/launcher/main.js), función `applyGameWindowAction`. |
| RAM automática por perfil | [tdt-game.js](electron/game/tdt-game.js), tabla `memoryTargets` y función `gameMemoryMiB`. Los valores de la tabla están en MiB. El límite de RAM manual está en [tdt-launcher-preferences.js](electron/launcher/tdt-launcher-preferences.js), función `maxGameMemoryGiB`. |
| Nombres de Calidad, Equilibrado y Rendimiento | [installation-profiles.js](src/shared/installation-profiles.js). Cambia los textos visibles. Las claves `calidad`, `equilibrado` y `rendimiento` también se usan en la API y en las carpetas locales. |
| Selección automática AMD o NVIDIA y texto de recomendación | [graphics-modes.js](src/shared/graphics-modes.js). La pantalla está en [LauncherPreferences.jsx](src/pages/settings/LauncherPreferences.jsx). |
| Inicio, botón Iniciar e Instalaciones | [Home.jsx](src/pages/home/Home.jsx), [InstallationStatus.jsx](src/pages/home/InstallationStatus.jsx) y [useInstallation.js](src/pages/home/useInstallation.js). |
| Inicio de sesión y pantalla de cuenta bloqueada | [Login.jsx](src/pages/auth/Login.jsx) y [AccountStatus.jsx](src/pages/auth/AccountStatus.jsx). Las rutas y el estado de pantalla están en [App.jsx](src/App.jsx). |
| Estilos, fondo de respaldo y barra superior | [global.css](src/assets/styles/global.css). El HTML de la barra está en [index.html](index.html) y los controles nativos se configuran en [main.js](electron/launcher/main.js), al crear `BrowserWindow`. |
| Icono de TDT | [tdtl-icon.png](public/img/tdtl-icon.png). Lo usan la ventana, la bandeja y la configuración del instalador de Windows. |
| Menú de Minecraft | [Plantilla de FancyMenu](public/fancymenu/tdtl-main.txt), compartida por todos los perfiles. |
| FAQ y tickets integrados en TDT | [tdt-support-view.js](electron/launcher/tdt-support-view.js) y [SupportView.jsx](src/pages/support/SupportView.jsx). El contenido de esas páginas se mantiene en la aplicación web de Tierra de Todos. |
| Galería y archivo de capturas | [Gallery.jsx](src/pages/gallery/Gallery.jsx) para la vista y [tdt-screenshots.js](electron/launcher/tdt-screenshots.js) para guardar y listar las capturas. |

### Cambiar los menús de Minecraft

Usa `pnpm run dev` y `pnpm run start:dev` para abrir Minecraft con los atajos de edición de FancyMenu disponibles. El instalador y `pnpm run start` activan el modo modpack, que deshabilita esos atajos y sigue usando ambos layouts. TDT aplica esta opción al abrir cada perfil.

1. Abre el editor de FancyMenu en la pantalla de inicio de Minecraft y guarda el diseño con **Save As**.
2. Copia el archivo exportado desde `config/fancymenu/customization/` sobre [public/fancymenu/tdtl-main.txt](public/fancymenu/tdtl-main.txt). Conserva el botón `tdt_join` o deja un único botón personalizado llamado **Entrar** con la acción **Join Server**.
3. Si agregaste recursos, cópialos a `public/fancymenu/assets/`. En el diseño, referencia cada recurso mediante una ruta local. Un archivo `banner.png` usa `[source:local]config/fancymenu/assets/tdtl/banner.png`.
4. Vuelve a abrir Minecraft desde TDT para aplicar el diseño. Si distribuyes el launcher, vuelve a compilarlo para incluir la plantilla en el instalador.

Para cambiar el menú al desconectarte, copia el segundo layout exportado sobre [public/fancymenu/tdt-return-to-menu.txt](public/fancymenu/tdt-return-to-menu.txt). En ese diseño, agrega un botón **Volver al inicio** que abra `title_screen`. TDT asigna el identificador del menú de regreso y configura el reemplazo de la lista multijugador para conexiones directas.

TDT asigna al botón Entrar el servidor de la publicación y usa el fondo publicado para la pantalla de inicio. [fondo.png](public/img/fondo.png) es el respaldo local y [tdtLine.png](public/img/tdtLine.png) proporciona el logo base. Los nombres `fondo.png` y `logo.png` dentro de los recursos del menú están reservados.


### Configuración base de Minecraft

Para recomendar otra escala o volumen, abre [tdt-game-modpack.js](electron/game/tdt-game-modpack.js) y busca `defaults` dentro de `setMinecraftLaunchOptions`.

```js
const defaults = { guiScale: 2, soundCategory_music: 0.0 };
```

- `guiScale: 2` selecciona la escala 2.
- `soundCategory_music: 0.0` deja la música en 0 %. Para recomendar 25 %, usa `0.25`.
- TDT agrega estos valores cuando faltan en el `options.txt` de la instancia. Una elección guardada por el jugador tiene prioridad. Para comprobar un cambio de valores iniciales, usa una instancia de prueba que aún no tenga esas claves.
- El objeto `settings` de la misma función contiene opciones que TDT aplica en cada arranque. Ahí se sincronizan la pantalla completa y las dimensiones de ventana con **Ajustes**.
- Para cambiar el valor que recibe un usuario al entrar por primera vez a **Ajustes** de TDT, edita `defaultLauncherPreferences` en [launcher-preferences.js](src/shared/launcher-preferences.js). Las preferencias guardadas de ese usuario conservan su valor.

### Qué se cambia en el dashboard

Usa **Publicación** en la app web para cambiar la versión publicada, los paquetes visuales, los mods comunes, el instalador de Forge, el servidor o el fondo de una versión. TDT lee ese manifiesto al consultar el perfil y vuelve a comprobarlo antes de abrir Minecraft.

- El endpoint es `/launcher/game-versions/<perfil>/manifest?format=2`, relativo a la URL base de la API. Calidad puede añadir `gpu=amd` o `gpu=nvidia`.
- TDT toma la versión de Minecraft, Forge y la versión principal de Java del manifiesto. Edita [tdt-forge.js](electron/install/tdt-forge.js) si necesitas cambiar cómo el launcher interpreta o instala esos componentes.
- La publicación puede entregar un fondo dinámico. Edita `public/img/fondo.png` para cambiar el fondo de respaldo.
- TDT prepara marcadores, archivos y mods de cada instancia en [tdt-installation.js](electron/install/tdt-installation.js), [tdt-common-mods.js](electron/install/tdt-common-mods.js) y [tdt-game-modpack.js](electron/game/tdt-game-modpack.js). La conexión del botón **Entrar** y la lista local de servidores se gestionan en [tdt-fancy-menu.js](electron/game/tdt-fancy-menu.js) y [tdt-minecraft-server.js](electron/game/tdt-minecraft-server.js).

## Cómo se reparte el código

| Carpeta | Responsabilidad |
| --- | --- |
| [electron/startup](electron/startup) | Entrada de los comandos de arranque. En Windows aparta la DLL opcional de SwiftShader de la copia de Electron usada en desarrollo. |
| [electron/launcher](electron/launcher) | Ventana, bandeja, ajustes persistentes, capturas, soporte y puente IPC. `main.js` valida el origen de las solicitudes y `preload.cjs` expone `window.launcher` a React. |
| [electron/account](electron/account) | Inicio de sesión, autorización desde el navegador, sesión local y eventos de cuenta y tickets por WebSocket. |
| [electron/install](electron/install) | Manifiestos, espacio en disco, perfiles, Java, Forge, extracción de ZIP y verificación de archivos. |
| [electron/downloads](electron/downloads) | Transporte de descargas y preparación de recursos de Minecraft. |
| [electron/game](electron/game) | Preparación de instancias, opciones, FancyMenu, servidor y ciclo de vida de Minecraft. |
| [src/pages](src/pages) | Pantallas de React organizadas por sección. |
| [src/shared](src/shared) | Modelos de preferencias, perfiles y configuración usados por el proceso principal y la interfaz. |
| [build](build) | Integración del instalador NSIS, preparación de ProgramData y exclusión de SwiftShader del paquete instalado. |
| [legacy](legacy) | Archivos de versiones anteriores, fuera del flujo de arranque y del paquete de Windows. |

Antes de añadir una operación entre React y Electron, busca el patrón `handleLauncherCall` en [main.js](electron/launcher/main.js) y su llamada correspondiente en [preload.cjs](electron/launcher/preload.cjs).

### Cuenta, bandeja y cierre de Minecraft

[tdt-auth.js](electron/account/tdt-auth.js) consulta `/launcher/account-status` y usa `/user/profile` si la API responde 404. [tdt-session-events.js](electron/account/tdt-session-events.js) mantiene la conexión en `/launcher/session-events`. Durante una partida, el proceso principal también comprueba el acceso cada cuatro segundos. Cuando la cuenta deja de estar activa, TDT cancela el arranque o cierra el proceso de Minecraft que inició. La bandeja mantiene estas comprobaciones cuando la ventana está oculta.

## Dónde se guardan los archivos

| Ubicación | Contenido |
| --- | --- |
| `%APPDATA%\TDTL` | Ajustes de TDT, sesión local y datos de Electron. `TDTL` es el nombre conservado de la carpeta de usuario. |
| `%ProgramData%\Datech\NorteL\<SID de Windows>\<ámbito de la API>` | Manifiestos, paquetes en caché, Java y las instancias de Minecraft. |
| `…\instances\<perfil>\options.txt` | Configuración de Minecraft del perfil, incluida la escala y los volúmenes. |
| `…\instances\<perfil>\logs\tdt-launch.log` | Registro del último arranque de Minecraft para ese perfil. |
| `%ProgramData%\Datech\NorteL\<SID de Windows>\capturas\<ámbito de la API>` | Capturas archivadas, fuera de las instalaciones de Minecraft. |

La URL base de la API determina el ámbito de almacenamiento. Cambiar de local a producción puede mostrar otro conjunto de instalaciones y usar otra sesión. El instalador para todo el equipo prepara el almacenamiento compartido y TDT crea la carpeta privada del usuario al iniciar.

## Generar el instalador de Windows

El nombre, el icono y el destino NSIS se configuran en [electron-builder.yml](electron-builder.yml). La versión del instalador sale de [package.json](package.json).

Para compilar contra producción desde una terminal PowerShell, establece la URL antes de construir. Vite incorpora las variables `VITE_` al compilar la interfaz. El instalador excluye los archivos `.env` y el proceso principal usa las URLs públicas por defecto en una instalación normal.

```powershell
$env:VITE_TDT_API_BASE_URL = 'https://tdt.dannprod.com/api'
$env:VITE_TDT_WEBSITE_URL = 'https://tdt.dannprod.com'
pnpm run build
pnpm exec electron-builder --win nsis
```

El resultado es `release/TDT-Setup-<versión>.exe`. Para revisar el contenido sin generar el instalador, usa `pnpm exec electron-builder --win --dir` y mira `release/win-unpacked`. [exclude-swiftshader.cjs](build/exclude-swiftshader.cjs) quita la DLL opcional y su manifiesto del paquete de Windows.

Si añades un módulo de `src/shared` que importa Electron, inclúyelo en `files` de `electron-builder.yml`. Después comprueba el arranque del ejecutable empaquetado. La configuración actual puede producir un instalador sin firma si el entorno no tiene una identidad de firma configurada.

## Comprobaciones cuando algo falla

| Síntoma | Qué revisar |
| --- | --- |
| TDT abre con una API o web distinta de la esperada | Revisa las dos variables en `.env` y en la terminal que hizo el build. Sal de TDT desde la bandeja y vuelve a compilar y abrir. |
| TDT indica que no pudo preparar el almacenamiento | Ejecuta el instalador NSIS para preparar ProgramData. El punto de entrada es [installer.nsh](build/installer.nsh), que ejecuta [prepare-program-data.ps1](build/prepare-program-data.ps1). |
| TDT muestra «Sin versión publicada» | Comprueba que el perfil aparezca en la publicación del entorno al que apunta TDT y que la variante solicitada tenga un paquete disponible. |
| Minecraft abre y se cierra enseguida | Revisa `tdt-launch.log` y el manifiesto publicado. Para una instalación incompleta, usa la opción de reparar el perfil en TDT. |
| El bloqueo se refleja tarde o no llegan eventos en vivo | Comprueba que el proxy deje pasar WebSocket en la ruta `/launcher/session-events` de la API. En producción, esa ruta va bajo `/api`. |
| Un cambio en el instalador no aparece al ejecutar un EXE anterior | Vuelve a generar el NSIS con la versión y la configuración actuales, y prueba el EXE recién generado. |
