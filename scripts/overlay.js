(function() {
  if (window.__areaCaptureActive) return;
  window.__areaCaptureActive = true;

  const state = {
    startX: 0,
    startY: 0,
    currentX: 0,
    currentY: 0,
    dragging: false,
    ready: false,
  };

  // Estado del editor de anotaciones
  const editorState = {
    active: false,
    tool: 'rect', // 'rect' o 'line'
    drawing: false,
    startX: 0,
    startY: 0,
    history: [], // Historial de acciones para deshacer
    imageData: null, // Imagen original sin anotaciones
  };

  let overlay, dim, selection, toolbar, info;
  let editorContainer, editorCanvas, editorCtx, editorToolbar;

  chrome.runtime.onMessage.addListener((message) => {
    console.log('Content script recibió mensaje:', message);
    if (message?.type === "START_SELECTION") {
      console.log('Iniciando selección...');
      ensureOverlay();
    }
    if (message?.type === "CROP_READY") {
      console.log('Crop listo, solicitando imagen para edición...');
      state.ready = true;
      // Solicitar la imagen para el editor
      chrome.runtime.sendMessage({ type: 'REQUEST_IMAGE_FOR_EDITOR' });
    }
    if (message?.type === "IMAGE_FOR_EDITOR") {
      console.log('Imagen recibida para editor');
      showEditor(message.payload.imageDataUrl);
    }
    if (message?.type === "UPLOAD_RESULT") {
      showInfo(message.payload?.ok ? `Subida OK` : `Fallo subida: ${message.payload?.error || ''}`);
    }
    if (message?.type === "DOWNLOAD_ERROR") {
      showInfo(`Error descarga: ${message.payload?.error || 'Error desconocido'}`);
    }
  });

  function ensureOverlay() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'crs-overlay';
    overlay.tabIndex = -1;

    dim = document.createElement('div');
    dim.className = 'crs-dim';

    selection = document.createElement('div');
    selection.className = 'crs-selection';

    toolbar = document.createElement('div');
    toolbar.className = 'crs-toolbar';
    toolbar.style.display = 'none';

    info = document.createElement('div');
    info.className = 'crs-info';
    info.style.display = 'none';

    overlay.appendChild(dim);
    overlay.appendChild(selection);
    overlay.appendChild(toolbar);
    overlay.appendChild(info);
    document.documentElement.appendChild(overlay);

    overlay.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('keydown', onKeyDown, true);

    overlay.focus({ preventScroll: true });
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      cleanup();
    }
    // Ctrl+Z para deshacer en el editor
    if (e.ctrlKey && e.key === 'z' && editorState.active) {
      e.preventDefault();
      undoLastAction();
    }
  }

  function onMouseDown(e) {
    if (editorState.active) return; // No iniciar selección si está el editor activo
    e.preventDefault();
    state.dragging = true;
    state.startX = e.clientX;
    state.startY = e.clientY;
    state.currentX = e.clientX;
    state.currentY = e.clientY;
    updateSelection();
  }

  function onMouseMove(e) {
    if (editorState.active) return;
    if (!state.dragging) return;
    e.preventDefault();
    state.currentX = e.clientX;
    state.currentY = e.clientY;
    updateSelection();
  }

  function onMouseUp(e) {
    if (editorState.active) return;
    if (!state.dragging) return;
    e.preventDefault();
    state.dragging = false;
    const rect = getRect();
    if (rect.width < 2 || rect.height < 2) {
      cleanup();
      return;
    }
    chrome.runtime.sendMessage({
      type: 'SELECTION_DONE',
      payload: { ...rect, dpr: window.devicePixelRatio || 1 },
    });
  }

  function getRect() {
    const x1 = Math.min(state.startX, state.currentX);
    const y1 = Math.min(state.startY, state.currentY);
    const x2 = Math.max(state.startX, state.currentX);
    const y2 = Math.max(state.startY, state.currentY);
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  }

  function updateSelection() {
    const { x, y, width, height } = getRect();
    selection.style.left = x + 'px';
    selection.style.top = y + 'px';
    selection.style.width = width + 'px';
    selection.style.height = height + 'px';
    dim.style.clipPath = `polygon(0% 0%, 0% 100%, 0 100%, 0 0, 0 0), polygon(${x}px ${y}px, ${x+width}px ${y}px, ${x+width}px ${y+height}px, ${x}px ${y+height}px)`;
  }

  function showEditor(imageDataUrl) {
    editorState.active = true;
    editorState.history = [];

    // Ocultar la selección y el dim
    if (selection) selection.style.display = 'none';
    if (dim) dim.style.display = 'none';

    // Crear contenedor del editor
    editorContainer = document.createElement('div');
    editorContainer.className = 'crs-editor-container';

    // Crear toolbar del editor
    editorToolbar = document.createElement('div');
    editorToolbar.className = 'crs-editor-toolbar';

    // Botón Rectángulo
    const btnRect = document.createElement('button');
    btnRect.className = 'crs-tool-btn crs-tool-active';
    btnRect.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>`;
    btnRect.title = 'Rectángulo (R)';
    btnRect.dataset.tool = 'rect';
    btnRect.addEventListener('click', () => selectTool('rect'));

    // Botón Línea
    const btnLine = document.createElement('button');
    btnLine.className = 'crs-tool-btn';
    btnLine.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="19" x2="19" y2="5"/></svg>`;
    btnLine.title = 'Línea (L)';
    btnLine.dataset.tool = 'line';
    btnLine.addEventListener('click', () => selectTool('line'));

    // Separador
    const separator = document.createElement('div');
    separator.className = 'crs-toolbar-separator';

    // Botón Deshacer
    const btnUndo = document.createElement('button');
    btnUndo.className = 'crs-tool-btn crs-undo-btn';
    btnUndo.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7v6h6"/><path d="M3 13c0-4.97 4.03-9 9-9a9 9 0 0 1 9 9 9 9 0 0 1-9 9 8.96 8.96 0 0 1-5.36-1.77"/></svg>`;
    btnUndo.title = 'Deshacer (Ctrl+Z)';
    btnUndo.addEventListener('click', undoLastAction);

    // Separador 2
    const separator2 = document.createElement('div');
    separator2.className = 'crs-toolbar-separator';

    // Botón Guardar
    const btnSave = document.createElement('button');
    btnSave.className = 'crs-action-btn crs-btn-save';
    btnSave.textContent = 'Guardar';
    btnSave.addEventListener('click', () => saveAnnotatedImage());

    // Botón Subir
    const btnUpload = document.createElement('button');
    btnUpload.className = 'crs-action-btn crs-btn-upload';
    btnUpload.textContent = 'Subir';
    btnUpload.addEventListener('click', () => uploadAnnotatedImage());

    // Separador 3
    const separator3 = document.createElement('div');
    separator3.className = 'crs-toolbar-separator';

    // Botón Cancelar
    const btnCancel = document.createElement('button');
    btnCancel.className = 'crs-action-btn crs-btn-cancel';
    btnCancel.textContent = '✕';
    btnCancel.title = 'Cancelar (Esc)';
    btnCancel.addEventListener('click', cleanup);

    editorToolbar.appendChild(btnRect);
    editorToolbar.appendChild(btnLine);
    editorToolbar.appendChild(separator);
    editorToolbar.appendChild(btnUndo);
    editorToolbar.appendChild(separator2);
    editorToolbar.appendChild(btnSave);
    editorToolbar.appendChild(btnUpload);
    editorToolbar.appendChild(separator3);
    editorToolbar.appendChild(btnCancel);

    // Crear canvas del editor
    const canvasWrapper = document.createElement('div');
    canvasWrapper.className = 'crs-canvas-wrapper';

    editorCanvas = document.createElement('canvas');
    editorCanvas.className = 'crs-editor-canvas';
    
    canvasWrapper.appendChild(editorCanvas);
    editorContainer.appendChild(editorToolbar);
    editorContainer.appendChild(canvasWrapper);
    overlay.appendChild(editorContainer);

    // Cargar la imagen en el canvas
    const img = new Image();
    img.onload = () => {
      // Calcular el tamaño máximo del canvas para que quepa en pantalla
      const maxWidth = window.innerWidth * 0.85;
      const maxHeight = window.innerHeight * 0.75;
      
      let displayWidth = img.width;
      let displayHeight = img.height;
      
      // Escalar si es muy grande
      if (displayWidth > maxWidth || displayHeight > maxHeight) {
        const scaleX = maxWidth / displayWidth;
        const scaleY = maxHeight / displayHeight;
        const scale = Math.min(scaleX, scaleY);
        displayWidth = Math.floor(displayWidth * scale);
        displayHeight = Math.floor(displayHeight * scale);
      }

      editorCanvas.width = img.width;
      editorCanvas.height = img.height;
      editorCanvas.style.width = displayWidth + 'px';
      editorCanvas.style.height = displayHeight + 'px';
      
      editorCtx = editorCanvas.getContext('2d');
      editorCtx.drawImage(img, 0, 0);
      
      // Guardar la imagen original
      editorState.imageData = editorCtx.getImageData(0, 0, editorCanvas.width, editorCanvas.height);
      
      // Agregar eventos de dibujo
      editorCanvas.addEventListener('mousedown', onEditorMouseDown);
      editorCanvas.addEventListener('mousemove', onEditorMouseMove);
      editorCanvas.addEventListener('mouseup', onEditorMouseUp);
      editorCanvas.addEventListener('mouseleave', onEditorMouseUp);
    };
    img.src = imageDataUrl;

    // Atajos de teclado para herramientas
    window.addEventListener('keydown', onEditorKeyDown, true);
  }

  function onEditorKeyDown(e) {
    if (!editorState.active) return;
    if (e.key === 'r' || e.key === 'R') {
      selectTool('rect');
    } else if (e.key === 'l' || e.key === 'L') {
      selectTool('line');
    }
  }

  function selectTool(tool) {
    editorState.tool = tool;
    const buttons = editorToolbar.querySelectorAll('.crs-tool-btn');
    buttons.forEach(btn => {
      btn.classList.toggle('crs-tool-active', btn.dataset.tool === tool);
    });
  }

  function getCanvasCoords(e) {
    const rect = editorCanvas.getBoundingClientRect();
    const scaleX = editorCanvas.width / rect.width;
    const scaleY = editorCanvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  }

  function onEditorMouseDown(e) {
    if (!editorState.active) return;
    e.preventDefault();
    e.stopPropagation();
    
    const coords = getCanvasCoords(e);
    editorState.drawing = true;
    editorState.startX = coords.x;
    editorState.startY = coords.y;
  }

  function onEditorMouseMove(e) {
    if (!editorState.active || !editorState.drawing) return;
    e.preventDefault();
    e.stopPropagation();
    
    const coords = getCanvasCoords(e);
    
    // Redibujar la imagen y todas las anotaciones del historial
    redrawCanvas();
    
    // Dibujar la forma temporal
    drawShape(editorState.startX, editorState.startY, coords.x, coords.y, editorState.tool);
  }

  function onEditorMouseUp(e) {
    if (!editorState.active || !editorState.drawing) return;
    e.preventDefault();
    e.stopPropagation();
    
    const coords = getCanvasCoords(e);
    editorState.drawing = false;
    
    // Verificar que hay un trazo significativo
    const dx = Math.abs(coords.x - editorState.startX);
    const dy = Math.abs(coords.y - editorState.startY);
    if (dx < 5 && dy < 5) return;
    
    // Guardar la acción en el historial
    editorState.history.push({
      tool: editorState.tool,
      startX: editorState.startX,
      startY: editorState.startY,
      endX: coords.x,
      endY: coords.y
    });
    
    // Redibujar todo
    redrawCanvas();
    updateUndoButton();
  }

  function drawShape(startX, startY, endX, endY, tool) {
    editorCtx.strokeStyle = '#FF0000';
    editorCtx.lineWidth = 3;
    editorCtx.lineCap = 'round';
    editorCtx.lineJoin = 'round';
    
    if (tool === 'rect') {
      const x = Math.min(startX, endX);
      const y = Math.min(startY, endY);
      const w = Math.abs(endX - startX);
      const h = Math.abs(endY - startY);
      editorCtx.strokeRect(x, y, w, h);
    } else if (tool === 'line') {
      editorCtx.beginPath();
      editorCtx.moveTo(startX, startY);
      editorCtx.lineTo(endX, endY);
      editorCtx.stroke();
    }
  }

  function redrawCanvas() {
    // Restaurar imagen original
    editorCtx.putImageData(editorState.imageData, 0, 0);
    
    // Redibujar todas las anotaciones del historial
    for (const action of editorState.history) {
      drawShape(action.startX, action.startY, action.endX, action.endY, action.tool);
    }
  }

  function undoLastAction() {
    if (editorState.history.length === 0) return;
    editorState.history.pop();
    redrawCanvas();
    updateUndoButton();
    showInfo('Deshecho');
  }

  function updateUndoButton() {
    const undoBtn = editorToolbar.querySelector('.crs-undo-btn');
    if (undoBtn) {
      undoBtn.style.opacity = editorState.history.length > 0 ? '1' : '0.5';
    }
  }

  function getAnnotatedImageDataUrl() {
    return editorCanvas.toDataURL('image/png');
  }

  function saveAnnotatedImage() {
    const dataUrl = getAnnotatedImageDataUrl();
    chrome.runtime.sendMessage({ 
      type: 'REQUEST_DOWNLOAD_ANNOTATED',
      payload: { imageDataUrl: dataUrl }
    });
    cleanup();
  }

  function uploadAnnotatedImage() {
    const dataUrl = getAnnotatedImageDataUrl();
    chrome.runtime.sendMessage({ 
      type: 'REQUEST_UPLOAD_ANNOTATED',
      payload: { imageDataUrl: dataUrl }
    });
    cleanup();
  }

  function showInfo(text) {
    info.textContent = text;
    info.style.display = 'block';
    setTimeout(() => { info.style.display = 'none'; }, 2000);
  }

  function cleanup() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    window.removeEventListener('mousemove', onMouseMove, true);
    window.removeEventListener('mouseup', onMouseUp, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keydown', onEditorKeyDown, true);
    window.__areaCaptureActive = false;
    editorState.active = false;
    editorState.history = [];
    
    // Notificar al background para limpiar memoria
    chrome.runtime.sendMessage({ type: 'CLEANUP_MEMORY' });
  }
})();
