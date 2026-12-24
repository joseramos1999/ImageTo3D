# ImageTo3D

App de escritorio para Windows y macOS que convierte un PNG (o JPG, WEBP, SVG o un texto) en un logo 3D extruido, permite darle material, iluminación y animación (intro, bucle y salida), y lo exporta como vídeo MP4, WebM o AVI (los dos con transparencia), secuencia PNG, imagen PNG o modelo GLB/STL.

Funciona sin conexión: todo se renderiza en local, con la GPU.

## Descargar

### Windows

Descarga `ImageTo3D-Setup-<versión>.exe` desde la [última versión](https://github.com/joseramos1999/ImageTo3D/releases/latest) y ejecútalo. Funciona en Windows 10 y 11 de 64 bits, sin instalar nada más (lleva .NET dentro). Se instala para tu usuario, sin pedir administrador.

El instalador no está firmado, así que la primera vez Windows SmartScreen mostrará «Windows protegió su PC»: pulsa **Más información** → **Ejecutar de todas formas**.

Desde la 1.0.1 la app se actualiza sola: al arrancar (y cada 12 h) consulta la última versión en GitHub y, si hay una nueva, avisa con sus novedades. «Actualizar ahora» descarga el instalador, comprueba su huella SHA-256 con la publicada en GitHub, lo instala en silencio y vuelve a abrir la app, conservando proyectos y recientes. También se puede comprobar a mano pulsando el número de versión en la barra superior.

### macOS

Descarga de la [última versión](https://github.com/joseramos1999/ImageTo3D/releases/latest) el `.dmg` de tu Mac: `ImageTo3D-<versión>-mac-arm64.dmg` para Apple Silicon (M1, M2, M3, M4…) o `ImageTo3D-<versión>-mac-x64.dmg` para Intel (menú Apple → Acerca de este Mac → «Chip» o «Procesador»). Ábrelo y arrastra ImageTo3D a Aplicaciones. Funciona en macOS 12 Monterey o posterior.

La app no está firmada con un certificado de Apple, así que la primera vez macOS no la deja abrir («No se puede abrir porque Apple no puede comprobar…»):
1. Pulsa **OK** (o **Hecho**) en ese aviso.
2. Abre **Ajustes del Sistema → Privacidad y seguridad**, baja hasta «Seguridad» y pulsa **Abrir igualmente** junto a ImageTo3D. Confirma con tu contraseña.
3. Las veces siguientes se abre con normalidad.

Si macOS dice que la app «está dañada», es la cuarentena de los archivos descargados; en Terminal: `xattr -dr com.apple.quarantine /Applications/ImageTo3D.app`.

En el Mac también avisa de las versiones nuevas, pero no se actualiza sola (sin firma, macOS no deja que una app se sustituya): el aviso abre la página de la versión, descargas el `.dmg` nuevo y arrastras la app encima de la anterior. Tus proyectos y recientes se conservan.

## Qué hace

- **Texto 3D:** escribe un texto y elige entre 84 fuentes incluidas en la app (iguales en Windows y Mac, sin instalar nada), en 13 estilos: gruesas, estrechas, redondeadas, futuristas, con serifa, slab y western, divertidas, retro y art déco, caligrafía, rotulador y grafiti, góticas y terror, plantilla y militar, y píxel y código. El selector muestra tu texto en cada fuente, con buscador y filtro por estilo; con el texto ya en 3D, elegir otra fuente lo cambia al momento.
- **SVG vectorial:** los SVG se construyen desde sus propios trazados: curvas exactas, agujeros según su fill-rule, todos sus colores (también degradados) y el orden de pintado, con cada color en su capa. Los trazos (iconos de línea) y los textos se dibujan con su grosor, remates, discontinuidad y fuentes y se convierten en piezas. Pegar código SVG con Ctrl+V (Figma «Copy as SVG», Illustrator) también funciona. Si el SVG lleva imágenes incrustadas, se traza como imagen; también se puede elegir así en «Recorte».
- **Capas:** con «Separar por colores» (o en un SVG, sus colores) cada color del logo es una capa: icono, texto, borde… Cada capa tiene su grosor (sale hacia delante), su material y se puede ocultar, y hay animaciones que las usan («Por capas», «Capas fuera», «Despiece»).
- **Recorte:** separa el logo del fondo de forma automática (transparencia o color del borde), por transparencia, por color (con cuentagotas) o por luminosidad. Tiene umbral, quitar motas, rellenar huecos pequeños, unir fragmentos, inversión, relleno de agujeros y una vista previa antes / comparar / después. «Editar a mano…» abre un editor grande con pincel para borrar, recuperar (lo que el recorte tomó por fondo) o suavizar bordes, y clic para quitar una pieza o rellenar un hueco; las ediciones se guardan con el proyecto y se deshacen con Ctrl+Z.
- **Geometría:** profundidad, bisel (con su propio material si quieres: color, oro, cromo o un filo de neón que brilla), laterales del material, de un color o en degradado hacia atrás, suavizado y escala, y **relieve**: «Inflar» (abombado desde el borde, como un sticker) o «Pintado» con un editor de pincel (subir, bajar, suavizar, aplanar) y degradados lineal y radial, con vista 3D al lado; altura, borde y opción de relieve en las dos caras (medallas).
- **Aspecto:** 24 materiales, cada uno ajustable («Ajustar material»: tinte —oro rosa, cromo del color de tu marca—, rugosidad, metal, barniz y emisión), 6 iluminaciones con dirección de la luz arrastrable, 9 entornos de reflejo (lo que reflejan el metal y el cristal: estudio, softbox, caja de luz, anillo de joyería, tira de luz, atardecer, ciudad de noche, neón y el color de tu marca), que pueden girar una vuelta por clip («Reflejos en movimiento»), 5 suelos, 14 fondos (incluidos Transparente y el propio entorno desenfocado), bloom con tamaño del halo (también con fondo transparente: el halo se exporta como luz semitransparente), destello que barre el logo, partículas y 15 movimientos de cámara con intensidad regulable (incluidos los de producto: macro, órbita parcial y paralaje).
- **Animación:** 166 animaciones (65 bucles, 53 intros y 48 salidas; desde el simple fundido o el encendido de un tubo con brillo propio; algunas revelan el logo con planos de recorte y otras usan efectos: trazado del contorno con líneas de luz, deformación elástica real —ondas, gelatina, torsión, curvatura, glitch de franjas—, disolución en partículas o humo y su reconstrucción, portal y barrido de luz metálica) que se encadenan en la pestaña **Secuencia** (intro → bucle × N repeticiones → salida, con uniones suaves; la duración sale de las partes); y 92 estilos **Predeterminados** que aplican la escena completa con un clic, con filtro por estilo (lujo, neón, corporativo, redes, cine, tecnología, divertido, naturaleza, retro y minimalista). Cada animación tiene su **Intensidad** (de ×0,25 a ×2: cuánto se mueve, también sus efectos; los giros completos se respetan para que el bucle cierre). La pestaña **Keyframes** anima con tres puntos (inicio, medio y final) la posición, rotación, escala, opacidad y brillo del logo, la cámara (zoom, órbita, altura) y la luz (dirección, elevación, intensidad), con curva suave, pausa en el medio o lineal, y opción de volver al inicio para un bucle perfecto.
- **Plantillas:** el botón «Plantillas» de la barra superior abre una galería orientada a resultados (Logo de app, Intro YouTube, Reel vertical, Badge metálico, Rótulo neón, Avatar 3D, Placa para impresión, Superposición transparente), con miniaturas de tu propio logo. Cada una prepara el formato y el tamaño de salida, la escena, la cámara y la animación, y el relieve o la base de impresión cuando hacen falta.
- **Exportar en lote:** arrastra varias imágenes, elige si aplicarles los ajustes actuales, un predeterminado o una plantilla, y se exportan en cola con el nombre de su archivo (en la app de escritorio, directamente en la carpeta elegida y sin sobrescribir nada). Al terminar vuelve tu logo con sus ajustes.
- **Vista previa:** la imagen se reproduce exactamente como se exporta, y el encuadre automático tiene en cuenta toda la animación (y el movimiento de cámara) para que el logo no se salga del cuadro. Guías de composición con G: tercios, zonas seguras y, en vertical, la interfaz de TikTok, Reels y Shorts. Bajo ella, una barra con las partes del clip (intro, bucle, salida) y un cabezal: Espacio reproduce o pausa, ← → avanzan fotograma a fotograma (Mayús, de 10 en 10) y el PNG sale del instante del cabezal.
- **Mis looks:** «＋ Guardar look» en Predeterminadas guarda la escena, el material (con sus ajustes) y la animación (suelta, secuencia o keyframes, con su intensidad) como un look tuyo, el primero de la lista y con miniatura de tu logo. Se renombra, se borra (con deshacer), se exporta e importa como archivo `.i3dlook` (arrastrándolo o con «Importar…») y se puede usar en «Exportar en lote». Al importar solo se aceptan ajustes conocidos y valores dentro de rango.
- **Proyectos:** archivos `.i3d` con la imagen incrustada, menú de recientes (los 12 últimos; el resto, con «Guardar»), recuperación automática al reiniciar y deshacer / rehacer.
- **Exportación:** MP4, WebM (con canal alfa si el fondo es transparente), MOV de QuickTime con fotogramas PNG y alfa (para Final Cut, Premiere, After Effects y DaVinci, en Mac y Windows), AVI en Motion JPEG (el más compatible) o sin compresión con canal alfa (como el códec «Ninguno» con «RGB + alfa» de After Effects) y secuencia PNG en ZIP, hasta 4K60, escritos a disco mientras se renderizan y con bucle perfecto, y con **desenfoque de movimiento** opcional (obturador de 90°, 180° o 360°, de 4 a 16 renders por fotograma: los giros rápidos dejan estela en vez de saltar); PNG, GLB (estático o **animado**: el movimiento de la animación activa y de la cámara como pistas glTF) y STL en milímetros con **comprobación para impresión 3D**: base automática (placa o siguiendo el contorno), orientación tumbada o de pie, malla cerrada, grosor, paredes más finas que la boquilla (con mapa en rojo), detalles pequeños y piezas sueltas o flotantes, con vista de la pieza impresa. Tamaños predefinidos (YouTube, Shorts/Reels/TikTok, Instagram 1:1 y 4:5, 4:3, 21:9…) o personalizado.

## Arquitectura

```
ImageTo3D.exe (WPF, .NET 10)
 └─ WebView2 (Chromium de Edge, viene con Windows 11)
     └─ https://app.imageto3d/  →  carpeta wwwroot/ (host virtual, sin servidor)
         ├─ js/imaging.js         dimensiones por cabecera, límites, decodificación ya reducida
         ├─ js/pipeline*.js       Web Worker: trazado, textura de color y vista previa del recorte
         │   ├─ js/trace.js       llave de recorte → campo de "tinta" → marching squares interpolado → contornos
         │   └─ js/colormap.js    textura de color sin halos (erosión + dilatación + push-pull)
         ├─ js/vector.js          SVG real: trazados de SVGLoader → contornos por capas y textura de color
         ├─ js/layers.js          capas por color en imágenes trazadas (k-means en Lab, un campo por color)
         ├─ js/layers-ui.js       panel Capas: grosor, material y visibilidad por capa
         ├─ js/mask-editor.js     editor de recorte a mano (pincel y quitar piezas)
         ├─ js/relief.js          relieve: malla de la cara refinada + alturas de una rejilla suavizada
         ├─ js/relief-ui.js       controles de relieve y editor «Pintar relieve»
         ├─ js/geometry.js        contornos → ExtrudeGeometry con bisel y UV planares (hilo principal)
         ├─ js/materials.js       24 materiales
         ├─ js/animations.js      166 animaciones, funciones puras del tiempo
         ├─ js/effects.js         efectos que usan las animaciones: deformación (shader), disolución, contorno, portal, barrido
         ├─ js/presets.js         92 predeterminados en 10 estilos
         ├─ js/looks.js           «Mis looks»: formato .i3dlook y validación al importar
         ├─ js/templates.js       8 plantillas por resultado (formato, tamaño, escena, animación, relieve, impresión)
         ├─ js/sequence-ui.js     pestaña Secuencia: intro, bucle × N y salida
         ├─ js/keys.js, keys-ui.js  pestaña Keyframes: tres puntos interpolados
         ├─ js/print.js           pieza imprimible (base, orientación) y comprobaciones para impresión 3D
         ├─ js/stage.js           render, luces, suelos, fondos, bloom (también con alfa), partículas, cámara
         ├─ js/environments.js    entornos de reflejo: escenas de paneles de luz horneadas en un PMREM
         ├─ js/exporter.js        MP4 (H.264), WebM (VP9, con alfa), MOV (PNG con alfa, js/mov.js), AVI (Motion JPEG o RGBA sin compresión, OpenDML, js/avi.js), secuencia PNG (js/zip.js), PNG, GLB, STL
         ├─ js/formats.js         tamaños de salida predefinidos y personalizado
         ├─ js/filesink.js        escritura del vídeo a disco a través del host
         ├─ js/project.js         formato .i3d e historial de deshacer
         ├─ js/store.js           IndexedDB: recientes y recuperación
         └─ js/app.js, mask-ui.js interfaz ↔ motor
```

El host en C# ([MainWindow.xaml.cs](src/ImageTo3D/MainWindow.xaml.cs) y [UpdateService.cs](src/ImageTo3D/UpdateService.cs)) se encarga de:
- mostrar el diálogo nativo "Guardar como" al exportar;
- escribir en disco los vídeos que llegan por trozos, y en lote dentro de una carpeta elegida por el usuario (solo esa carpeta y nombres de archivo simples);
- abrir los `.i3d` que se le pasan por línea de comandos (doble clic en el Explorador);
- mostrar una pantalla de error con "Reintentar" si el motor no arranca o WebView2 falla;
- buscar versiones nuevas en GitHub Releases, descargar el instalador verificado y relanzarse actualizado (para probarlo sin GitHub, la variable de entorno `IMAGETO3D_UPDATE_URL` apunta a un JSON con la forma de la API).

### Decisiones clave

- **Trazado con precisión de subpíxel.** La máscara no se umbraliza: marching squares interpola sobre el canal alfa (o sobre la distancia de color al fondo en imágenes opacas). Así un logo con antialiasing da contornos suaves sin escalones.
- **Colores del logo.** UV planares en todas las caras. La textura de color sustituye el borde (mezclado con el fondo) por el color sólido más cercano, de modo que el bisel y los laterales no muestran halos.
- **Vídeo determinista.** Cada frame se renderiza en un instante exacto (`i / fps`) y se codifica con WebCodecs. No se pierden frames aunque el equipo sea lento.
- **Bucle perfecto.** La velocidad se ajusta para que quepa un número entero de ciclos en la duración elegida. La cámara y las partículas también son periódicas en esa duración.
- **La interfaz nunca se congela.** El trazado y la textura van en un Web Worker. Las imágenes de más de 100 MP se rechazan antes de decodificarse, y las que pasan de 4096 px se decodifican ya reducidas.
- **Memoria plana al exportar.** En la app de escritorio el vídeo o el ZIP se escribe en el archivo mientras se codifica, no en memoria. Los trozos pasan por un búfer compartido con el host (`PostSharedBufferToScript`), sin base64: más de 1 GB/s, necesario para el AVI sin compresión (~8 MB por fotograma en 1080p).
- **AVI de más de 2 GB.** El AVI se escribe como OpenDML (AVI 2.0): segmentos RIFF de hasta 1 GB con índices `ix00` y un superíndice `indx`, más un `idx1` clásico en el primero para lectores antiguos.
- **WebM con transparencia sin soporte nativo.** WebCodecs no codifica alfa en Edge, así que se codifican dos flujos VP9 (color y alfa como luma) y el alfa se guarda como `BlockAdditional`, igual que hace Chrome por dentro. Requiere un parche de una línea en `vendor/webm-muxer`, comentado en el código.

## Desarrollo

Requisitos: .NET SDK 10 y WebView2 Runtime (preinstalado en Windows 11).

```bash
dotnet run --project src/ImageTo3D
```

Para depurar el motor en un navegador normal con DevTools:

```bash
powershell -ExecutionPolicy Bypass -File tools/serve.ps1 -Port 5188
```

En las compilaciones Debug de la app también se puede pulsar F12 dentro de la ventana.

## Instalador

Doble clic en `Crear instalador.bat` o, desde una terminal:

```bash
powershell -ExecutionPolicy Bypass -File Compilar-ImageTo3D.ps1
```

Requisitos: SDK de .NET 10 e [Inno Setup 6](https://jrsoftware.org/isinfo.php). Inno Setup se instala sin permisos de administrador con:

```bash
winget install --id JRSoftware.InnoSetup -e --scope user
```

El script publica la app **autocontenida** (lleva .NET dentro, no hace falta instalar nada más) en `build/publish` y genera `build/installer/ImageTo3D-Setup-<versión>.exe` (~43 MB). La versión sale de `<Version>` en [ImageTo3D.csproj](src/ImageTo3D/ImageTo3D.csproj).

Qué hace el instalador ([installer/ImageTo3D.iss](installer/ImageTo3D.iss)):
- Asistente en español o inglés. Instala por usuario sin pedir administrador, aunque se puede elegir "para todos los usuarios".
- Crea un acceso en el menú Inicio, opcionalmente otro en el escritorio, y abre la app al terminar.
- Avisa si falta WebView2 Runtime, que viene con Windows 11 y Windows 10 actualizado.
- Asocia los archivos `.i3d`: un doble clic abre el proyecto en ImageTo3D.
- Las actualizaciones se instalan encima (mismo `AppId`), cierran la app si está abierta y conservan los recientes.
- El desinstalador también borra `%LOCALAPPDATA%\ImageTo3D`: la caché, los ajustes y la lista de recientes. Los `.i3d` guardados por el usuario no se tocan.

Para probar el código actual en tu propio PC, doble clic en `Instalar en este PC.bat` (o `Compilar-ImageTo3D.ps1 -Instalar`): hace lo mismo, instala el resultado encima de la versión que tengas (para tu usuario, o para todos si la tenías así, y entonces Windows pide permiso) y abre la app.

`-SinInstalador` solo publica. El icono se regenera con `tools/make-icon.ps1`.

## App para macOS

La versión de Mac ([mac/](mac)) es el mismo motor (`src/ImageTo3D/wwwroot`, sin copias) dentro de Electron en lugar de WPF + WebView2. [main.js](mac/main.js) hace de `MainWindow.xaml.cs`: sirve el motor desde `app://imageto3d/`, muestra los diálogos nativos de guardar y de carpeta, escribe los vídeos por trozos ([host/files.js](mac/host/files.js)), abre los `.i3d` desde Finder, muestra la pantalla de error con «Reintentar» y avisa de versiones nuevas ([host/updates.js](mac/host/updates.js)). La página solo ve el canal de mensajes de [preload.js](mac/preload.js), y [host.js](src/ImageTo3D/wwwroot/js/host.js) usa el de WebView2 o el de Electron; en Electron los trozos de vídeo viajan como binario en el propio mensaje.

Para probarla en cualquier sistema (también en Windows), con Node.js 24:

```bash
cd mac && npm ci && node node_modules/electron/install.js && npm start
```

`npm run smoke` hace la prueba de humo: arranca la app sin tocarla, comprueba WebGL 2 y el codificador H.264, importa un SVG, exporta MP4, WebM transparente, PNG, STL y un lote de dos imágenes, comprueba cada archivo en disco y los shaders de los efectos, repasa que el trabajo no se pierde ni se mezcla (cambiar de proyecto, quitarlo de recientes, un `.i3d` dañado, soltar o deshacer durante una exportación, cancelar sobre un archivo que ya existe) y sale con 0 si todo pasa. Usa un perfil temporal, no el de la app. Con `IMAGETO3D_SMOKE_NO_GPU=1` (los Mac Intel de GitHub, máquinas virtuales sin GPU ni WebGL por software) solo comprueba que arranca, sirve el motor, tiene el puente con el host y el codificador H.264, y que lo único que falla es WebGL.

El `.dmg` solo se puede compilar en un Mac, así que lo hace GitHub Actions ([.github/workflows/macos.yml](.github/workflows/macos.yml)): al publicar una release compila en un Mac Apple Silicon y en uno Intel, pasa la prueba de humo a cada app y adjunta `ImageTo3D-<versión>-mac-arm64.dmg` / `-x64.dmg` (y sus `.zip`) a la release. La versión sale de la etiqueta. También se puede lanzar a mano desde la pestaña Actions, con o sin etiqueta a la que adjuntar. La app lleva solo una firma ad hoc (sin Apple Developer ID): ver «Descargar → macOS». El icono (`mac/build/icon.png`) se genera con `tools/make-icon.ps1`.

## Licencias de terceros

- three.js r186: MIT ([wwwroot/vendor/three/LICENSE](src/ImageTo3D/wwwroot/vendor/three/LICENSE))
- mp4-muxer 5.2.2: MIT
- webm-muxer 5.1.4: MIT (con un parche de una línea para el alfa, comentado)
- Microsoft.Web.WebView2: licencia de Microsoft
- 84 fuentes de Google Fonts para el texto 3D: 77 con SIL Open Font License 1.1 y 7 con Apache License 2.0 (avisos de copyright y licencias en [wwwroot/fonts/LICENCIAS.txt](src/ImageTo3D/wwwroot/fonts/LICENCIAS.txt))
