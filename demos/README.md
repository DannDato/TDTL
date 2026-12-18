# Demos de paquetes TDT

Estos archivos son plantillas ligeras para preparar publicaciones en TierraDeTodos. Extrae el ZIP que vayas a utilizar, añade tus archivos y vuelve a comprimir **su contenido**, conservando la estructura de carpetas.

## 1. Paquetes visuales

| ZIP | Perfil | Contenido recomendado |
| --- | --- | --- |
| calidad-demo.zip | Calidad (general) | Configuraciones y mods visuales compatibles con ambos fabricantes. |
| calidad_amd-demo.zip | Calidad AMD | Alternativa visual compatible con AMD. |
| calidad_nvidia-demo.zip | Calidad NVIDIA | Alternativa visual compatible con NVIDIA. |
| equilibrado-demo.zip | Equilibrado | Iluminación dinámica y optimizaciones moderadas. |
| rendimiento-demo.zip | Rendimiento | Optimizaciones para equipos de menores recursos. |

Todos utilizan la misma estructura:

```text
mods/
config/
defaultconfigs/
resourcepacks/
shaderpacks/
kubejs/
scripts/
```

- `mods/`: JAR exclusivos del perfil visual y sus dependencias exclusivas, compatibles con la versión publicada de Forge.
- `config/`: configuraciones de los mods del perfil. Elimina `ejemplo.txt` antes de agregar tus archivos, si lo deseas.
- `defaultconfigs/`: configuraciones predeterminadas para nuevos mundos.
- `resourcepacks/`: paquetes de recursos con su formato original.
- `shaderpacks/`: paquetes shader en su formato original, generalmente ZIP.
- `kubejs/` y `scripts/`: scripts requeridos por los mods correspondientes. Son opcionales.

Las carpetas son opcionales. Un ZIP completamente vacío también es válido si no quieres agregar archivos al perfil. El demo incluye un TXT inofensivo y ninguna dependencia falsa.

No incluyas JAR comunes, FancyMenu, sus dependencias comunes ni `config/fancymenu/` en los ZIP visuales. Usa el catálogo de Mods y el ZIP de FancyMenu para gestionarlos desde Publicación.

El ZIP admite hasta 5115 MiB comprimidos. No incluyas instaladores Java, versiones de Minecraft completas, archivos de usuario ni `servers.dat`. TDT administra esas partes por separado. El archivo base `options.txt` de Minecraft situado en la raíz del ZIP visual no forma parte de las carpetas administradas por el instalador.

## 2. Configuración de FancyMenu

Archivo: `fancymenu-demo.zip`

```text
config/
  fancymenu/
    customization/
      tdtl-main.txt
      tdt-return-to-menu.txt
    assets/
      tdtl/
        fondo.png
        logo.png
    options.txt
    customizablemenus.txt
    custom_gui_screens.txt
    ui_themes/
```

- `tdtl-main.txt`: layout de la pantalla principal. Conserva el botón personalizado con identificador `tdt_join` o un único botón llamado **Entrar**, con acción Join Server. TDT reemplaza el destino por el servidor publicado.
- `tdt-return-to-menu.txt`: layout de regreso después de desconectarse. Conserva su bloque `layout-meta`, identificador y botón que abre `title_screen`.
- `assets/tdtl/fondo.png` y `logo.png`: imágenes de ejemplo de 1 × 1 píxel. Reemplázalas por tus recursos reales. El fondo publicado en TierraDeTodos prevalece al abrir el juego.
- `options.txt`, `customizablemenus.txt`, `custom_gui_screens.txt` y `ui_themes/`: ajustes y recursos de FancyMenu. Puedes sustituirlos por la configuración exportada desde una instancia de Minecraft compatible.
- Incluye cualquier recurso adicional referenciado por los layouts, conservando la ruta local correspondiente dentro de `config/fancymenu/`. Evita rutas absolutas y direcciones reales del servidor en las plantillas.

El ZIP admite hasta 64 MiB comprimidos, 256 MiB extraídos y 4096 entradas. Los dos layouts indicados son obligatorios. La carpeta raíz del ZIP debe ser `config/`.

## 3. Publicar desde TierraDeTodos

1. En Gestión > Publicación, crea o actualiza los perfiles visuales correspondientes, usando su ZIP.
2. En Gestión > Mods, sube los JAR comunes y habilita las versiones compatibles con el Forge del servidor.
3. En el manifiesto común selecciona el instalador de Forge, el servidor y el fondo. El instalador de Forge es un JAR oficial y el fondo un PNG o JPG de hasta 8 MiB. Ninguno se empaqueta en estos ZIP.
4. Para habilitar FancyMenu, añade FancyMenu y sus dependencias al catálogo, activa su switch y sube el ZIP de configuración.
5. Publica el manifiesto común. TDT comprobará las nuevas versiones y descargará los archivos necesarios.
6. Para volver al menú estándar, desactiva FancyMenu y publica otra revisión. Sus dependencias quedan bajo el control del catálogo de Mods.

Comprueba siempre la compatibilidad de los JAR con la versión de Minecraft y Forge que vayas a publicar. Al utilizar los ejemplos vacíos no se instala ningún mod visual real y las imágenes de FancyMenu son simples marcadores de tamaño mínimo.
