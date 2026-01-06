Captura rápida de selección — Extensión Chrome (MV3)

Instalación en modo desarrollador

1. Abre `chrome://extensions/` en Google Chrome.
2. Activa "Modo desarrollador" (arriba a la derecha).
3. Haz clic en "Cargar descomprimida" y selecciona la carpeta `screenshot`.
4. Verás el icono de la extensión en la barra. Haz clic para iniciar la selección.

Uso

- Un clic en el icono → aparece un overlay para arrastrar y seleccionar un área.
- Suelta el ratón → se procesa el recorte. Aparece una mini barra de acciones:
  - "Guardar": abre el cuadro de "Guardar como" (usa `chrome.downloads`).
  - "Subir": sube a ImgBB (requiere API Key en Opciones) y abre la URL.
- Pulsa `Esc` para cancelar.

Configuración de subida

- Abre las opciones de la extensión y pega tu API Key de ImgBB.
- Puedes crear una API Key en `https://api.imgbb.com/`.

Notas técnicas

- MV3 service worker en `background.js`.
- Selección implementada en `scripts/overlay.js` con estilos en `styles/overlay.css`.
- El recorte usa `chrome.tabs.captureVisibleTab` y `OffscreenCanvas` para el crop.

Limitaciones

- Por políticas de Chrome, no se puede "forzar" guardar siempre en el Escritorio; se usa "Guardar como" para que elijas la carpeta (puedes configurar la ruta por defecto en Chrome).
- `prnt.sc` (Lightshot) no ofrece API pública documentada; se usa ImgBB como alternativa estable.


