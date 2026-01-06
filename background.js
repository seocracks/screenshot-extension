// MV3 service worker (module)

const latestCropByTabId = new Map();
const cleanScreenshotByTabId = new Map();

chrome.action.onClicked.addListener(async (tab) => {
  try {
    if (!tab || !tab.id) return;
    
    // PRIMERO capturar la pantalla limpia antes del overlay
    console.log("Capturando pantalla limpia...");
    const cleanScreenshot = await chrome.tabs.captureVisibleTab({ format: "png" });
    
    // Guardar la captura limpia para este tab
    const tabId = tab.id;
    const response = await fetch(cleanScreenshot);
    const cleanBlob = await response.blob();
    cleanScreenshotByTabId.set(tabId, cleanBlob);
    console.log("Pantalla limpia guardada para tab:", tabId);
    
    // DESPUÉS insertar CSS y script del overlay
    await chrome.scripting.insertCSS({
      target: { tabId: tab.id },
      files: ["styles/overlay.css"],
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["scripts/overlay.js"],
    });
    await chrome.tabs.sendMessage(tab.id, { type: "START_SELECTION" });
  } catch (error) {
    console.error("Error al iniciar selección:", error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("Mensaje recibido:", message);
  
  // Manejo específico por tipo de mensaje
  if (message?.type === "SELECTION_DONE") {
    handleSelectionDone(message, sender);
    return false;
  }
  
  if (message?.type === "REQUEST_IMAGE_FOR_EDITOR") {
    handleImageForEditor(sender);
    return false;
  }
  
  if (message?.type === "REQUEST_DOWNLOAD") {
    handleDownloadRequest(message, sender);
    return false;
  }
  
  if (message?.type === "REQUEST_DOWNLOAD_ANNOTATED") {
    handleDownloadAnnotated(message, sender);
    return false;
  }
  
  if (message?.type === "REQUEST_UPLOAD_IMGBB") {
    handleUploadRequest(message, sender);
    return false;
  }
  
  if (message?.type === "REQUEST_UPLOAD_ANNOTATED") {
    handleUploadAnnotated(message, sender);
    return false;
  }
  
  if (message?.type === "CLEANUP_MEMORY") {
    const tabId = sender?.tab?.id;
    if (tabId) {
      cleanScreenshotByTabId.delete(tabId);
      latestCropByTabId.delete(tabId);
      console.log("Memoria limpiada para tab:", tabId);
    }
    return false;
  }
  
  return false;
});

async function handleSelectionDone(message, sender) {
  try {
    console.log("Procesando SELECTION_DONE");
    const tabId = sender?.tab?.id;
    if (!tabId) return;
    const { x, y, width, height, dpr } = message.payload || {};
    const blob = await captureAndCrop({ x, y, width, height, dpr }, tabId);
    latestCropByTabId.set(tabId, blob);
    console.log("Crop listo, enviando CROP_READY");
    await chrome.tabs.sendMessage(tabId, { type: "CROP_READY" });
  } catch (err) {
    console.error("Error en SELECTION_DONE:", err);
  }
}

async function handleImageForEditor(sender) {
  try {
    console.log("Procesando REQUEST_IMAGE_FOR_EDITOR");
    const tabId = sender?.tab?.id;
    if (!tabId) return;
    
    const blob = latestCropByTabId.get(tabId);
    if (!blob) {
      console.error("No hay blob para el editor en tab:", tabId);
      return;
    }
    
    const dataUrl = await blobToBase64(blob);
    console.log("Enviando imagen al editor, longitud:", dataUrl.length);
    await chrome.tabs.sendMessage(tabId, { 
      type: "IMAGE_FOR_EDITOR", 
      payload: { imageDataUrl: dataUrl }
    });
  } catch (err) {
    console.error("Error en REQUEST_IMAGE_FOR_EDITOR:", err);
  }
}

async function handleDownloadRequest(message, sender) {
  try {
    console.log("Procesando REQUEST_DOWNLOAD");
    const tabId = sender?.tab?.id;
    if (!tabId) {
      console.error("No hay tabId");
      return;
    }
    const blob = latestCropByTabId.get(tabId);
    if (!blob) {
      console.error("No hay blob guardado para tabId:", tabId);
      return;
    }
    console.log("Blob encontrado, tamaño:", blob.size);
    
    const dataUrl = await blobToBase64(blob);
    await downloadImage(dataUrl, tabId);
  } catch (err) {
    console.error("Error en REQUEST_DOWNLOAD:", err);
  }
}

async function handleDownloadAnnotated(message, sender) {
  try {
    console.log("Procesando REQUEST_DOWNLOAD_ANNOTATED");
    const tabId = sender?.tab?.id;
    if (!tabId) {
      console.error("No hay tabId");
      return;
    }
    
    const dataUrl = message.payload?.imageDataUrl;
    if (!dataUrl) {
      console.error("No hay imageDataUrl en el mensaje");
      return;
    }
    
    await downloadImage(dataUrl, tabId);
  } catch (err) {
    console.error("Error en REQUEST_DOWNLOAD_ANNOTATED:", err);
  }
}

async function downloadImage(dataUrl, tabId) {
  const when = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const filename = `Captura ${when.getFullYear()}-${pad(when.getMonth()+1)}-${pad(when.getDate())} ${pad(when.getHours())}.${pad(when.getMinutes())}.${pad(when.getSeconds())}.png`;
  
  console.log("Iniciando descarga con filename:", filename);
  try {
    const downloadId = await chrome.downloads.download({
      url: dataUrl,
      filename,
      saveAs: true,
      conflictAction: "uniquify",
    });
    console.log("Descarga iniciada, ID:", downloadId);
  } catch (e) {
    console.error("Error en chrome.downloads.download:", e);
    await chrome.tabs.sendMessage(tabId, { type: "DOWNLOAD_ERROR", payload: { error: `No se pudo descargar: ${String(e)}` } });
  }
}

async function handleUploadRequest(message, sender) {
  try {
    console.log("Procesando REQUEST_UPLOAD_IMGBB");
    const tabId = sender?.tab?.id;
    if (!tabId) {
      console.error("No hay tabId para upload");
      return;
    }
    const blob = latestCropByTabId.get(tabId);
    if (!blob) {
      console.error("No hay blob guardado para upload en tab:", tabId);
      await chrome.tabs.sendMessage(tabId, { type: "UPLOAD_RESULT", payload: { ok: false, error: "No hay imagen para subir" } });
      return;
    }
    
    console.log("Blob encontrado para upload, tamaño:", blob.size);
    const result = await uploadToImgBB(blob);
    await handleUploadResult(result, tabId);
  } catch (err) {
    console.error("Error en REQUEST_UPLOAD_IMGBB:", err);
    const tabId = sender?.tab?.id;
    if (tabId) {
      await chrome.tabs.sendMessage(tabId, { type: "UPLOAD_RESULT", payload: { ok: false, error: `Error: ${String(err)}` } });
    }
  }
}

async function handleUploadAnnotated(message, sender) {
  try {
    console.log("Procesando REQUEST_UPLOAD_ANNOTATED");
    const tabId = sender?.tab?.id;
    if (!tabId) {
      console.error("No hay tabId para upload anotado");
      return;
    }
    
    const dataUrl = message.payload?.imageDataUrl;
    if (!dataUrl) {
      console.error("No hay imageDataUrl en el mensaje");
      await chrome.tabs.sendMessage(tabId, { type: "UPLOAD_RESULT", payload: { ok: false, error: "No hay imagen para subir" } });
      return;
    }
    
    // Convertir dataUrl a blob
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    
    console.log("Blob anotado para upload, tamaño:", blob.size);
    const result = await uploadToImgBB(blob);
    await handleUploadResult(result, tabId);
  } catch (err) {
    console.error("Error en REQUEST_UPLOAD_ANNOTATED:", err);
    const tabId = sender?.tab?.id;
    if (tabId) {
      await chrome.tabs.sendMessage(tabId, { type: "UPLOAD_RESULT", payload: { ok: false, error: `Error: ${String(err)}` } });
    }
  }
}

async function handleUploadResult(result, tabId) {
  console.log("Resultado de subida:", result);
  
  if (result?.success && result?.url) {
    console.log("Subida exitosa, abriendo URL:", result.url);
    await chrome.tabs.create({ url: result.url, active: true });
    showNotification("✅ Subida exitosa", "Tu captura se ha subido correctamente.");
    try {
      await chrome.tabs.sendMessage(tabId, { type: "UPLOAD_RESULT", payload: { ok: true, url: result.url } });
    } catch (e) { /* Tab may be closed */ }
  } else {
    const errorMsg = result?.error || "Error de subida";
    console.error("Fallo en subida:", errorMsg);
    showNotification("❌ Error al subir", errorMsg);
    try {
      await chrome.tabs.sendMessage(tabId, { type: "UPLOAD_RESULT", payload: { ok: false, error: errorMsg } });
    } catch (e) { /* Tab may be closed */ }
  }
}

function showNotification(title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icon-128.png",
    title: title,
    message: message,
    priority: 2
  });
}

async function captureAndCrop(rect, tabId) {
  const { x, y, width, height, dpr } = rect;
  
  // Usar la captura limpia guardada previamente
  const cleanBlob = cleanScreenshotByTabId.get(tabId);
  if (!cleanBlob) {
    console.error("No hay captura limpia para tab:", tabId, "- usando captura actual");
  } else {
    console.log("Usando captura limpia guardada para tab:", tabId);
  }
  
  // Usar captura limpia si existe, sino fallback
  const sourceBlob = cleanBlob || await fetch(await chrome.tabs.captureVisibleTab({ format: "png" })).then(r => r.blob());
  const bitmap = await createImageBitmap(sourceBlob);

  const srcX = Math.max(0, Math.floor(x * dpr));
  const srcY = Math.max(0, Math.floor(y * dpr));
  const srcW = Math.max(1, Math.floor(width * dpr));
  const srcH = Math.max(1, Math.floor(height * dpr));

  console.log("Recortando área:", { srcX, srcY, srcW, srcH });

  const canvas = new OffscreenCanvas(srcW, srcH);
  const ctx = canvas.getContext("2d", { alpha: true });
  ctx.drawImage(bitmap, srcX, srcY, srcW, srcH, 0, 0, srcW, srcH);
  const outBlob = await canvas.convertToBlob({ type: "image/png" });
  return outBlob;
}

async function uploadToImgBB(blob) {
  try {
    const { imgbbApiKey } = await chrome.storage.sync.get(["imgbbApiKey"]);
    if (!imgbbApiKey) {
      return { success: false, error: "Configura tu API Key de ImgBB en Opciones." };
    }
    const base64 = await blobToBase64(blob);
    const form = new FormData();
    form.append("image", base64.split(",").pop());
    const url = `https://api.imgbb.com/1/upload?key=${encodeURIComponent(imgbbApiKey)}`;
    const res = await fetch(url, { method: "POST", body: form });
    if (!res.ok) {
      return { success: false, error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    if (json?.success) {
      const displayUrl = json?.data?.display_url || json?.data?.url;
      return { success: true, url: displayUrl };
    }
    return { success: false, error: json?.error?.message || "Respuesta no válida" };
  } catch (e) {
    return { success: false, error: String(e) };
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
