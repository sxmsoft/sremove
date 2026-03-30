const form = document.querySelector("[data-upload-form]");
const fileInput = document.getElementById("image-input");
const dropzone = document.querySelector("[data-dropzone]");
const fileNameLabel = document.querySelector("[data-file-name]");
const submitButton = document.querySelector("[data-submit-button]");
const statusMessage = document.querySelector("[data-status]");
const originalImage = document.querySelector("[data-original-image]");
const originalPlaceholder = document.querySelector("[data-original-placeholder]");
const resultPlaceholder = document.querySelector("[data-result-placeholder]");
const canvasShell = document.querySelector("[data-canvas-shell]");
const editorCanvas = document.querySelector("[data-editor-canvas]");
const editorFrame = document.querySelector("[data-editor-frame]");
const brushIndicator = document.querySelector("[data-brush-indicator]");
const downloadButton = document.querySelector("[data-download-button]");
const undoButton = document.querySelector("[data-undo-button]");
const redoButton = document.querySelector("[data-redo-button]");
const resetButton = document.querySelector("[data-reset-button]");
const toolButtons = document.querySelectorAll("[data-tool-button]");
const matteButtons = document.querySelectorAll("[data-matte-button]");
const rangeInputs = document.querySelectorAll("[data-range-input]");
const brushSizeInput = document.querySelector("[data-brush-size-input]");
const brushSoftnessInput = document.querySelector("[data-brush-softness-input]");
const brushSizeOutput = document.querySelector("[data-brush-size-output]");
const brushSoftnessOutput = document.querySelector("[data-brush-softness-output]");
const magnifierCanvas = document.querySelector("[data-magnifier-canvas]");
const magnifierPlaceholder = document.querySelector("[data-magnifier-placeholder]");
const magnifierZoomInput = document.querySelector("[data-magnifier-zoom-input]");
const magnifierZoomOutput = document.querySelector("[data-magnifier-zoom-output]");
const inputResolution = document.querySelector("[data-input-resolution]");
const exportResolution = document.querySelector("[data-export-resolution]");
const modelBadge = document.querySelector("[data-model-badge]");
const modelSelect = document.querySelector("[data-model-select]");

const batchForm = document.querySelector("[data-batch-form]");
const batchInput = document.getElementById("batch-input");
const batchDropzone = document.querySelector("[data-batch-dropzone]");
const batchFileCount = document.querySelector("[data-batch-file-count]");
const batchSubmitButton = document.querySelector("[data-batch-submit-button]");
const batchStatusMessage = document.querySelector("[data-batch-status]");
const batchRangeInputs = document.querySelectorAll("[data-batch-range-input]");
const batchSummary = document.querySelector("[data-batch-summary]");
const batchCurrent = document.querySelector("[data-batch-current]");
const batchProgressFill = document.querySelector("[data-batch-progress-fill]");
const batchFileList = document.querySelector("[data-batch-file-list]");
const batchDownloadButton = document.querySelector("[data-batch-download-button]");

const editorCtx = editorCanvas.getContext("2d", { willReadFrequently: true });
const magnifierCtx = magnifierCanvas.getContext("2d");
const originalCanvas = document.createElement("canvas");
const originalCtx = originalCanvas.getContext("2d");
const baseOutputCanvas = document.createElement("canvas");
const baseOutputCtx = baseOutputCanvas.getContext("2d");
const brushCanvas = document.createElement("canvas");
const brushCtx = brushCanvas.getContext("2d");

const HISTORY_LIMIT = 8;

const state = {
  originalUrl: null,
  resultUrl: null,
  downloadName: "sremove-output.png",
  tool: "erase",
  matte: "grid",
  brushSize: Number(brushSizeInput.value),
  brushSoftness: Number(brushSoftnessInput.value) / 100,
  magnifierZoom: Number(magnifierZoomInput.value),
  isPainting: false,
  strokeDirty: false,
  lastPoint: null,
  inspectPoint: null,
  history: [],
  historyIndex: -1,
};

const batchState = {
  jobId: null,
  pollHandle: null,
};


function updateStatus(message, mode = "neutral") {
  statusMessage.textContent = message;
  statusMessage.classList.remove("is-error", "is-success");

  if (mode === "error") {
    statusMessage.classList.add("is-error");
  }

  if (mode === "success") {
    statusMessage.classList.add("is-success");
  }
}


function updateBatchStatus(message, mode = "neutral") {
  batchStatusMessage.textContent = message;
  batchStatusMessage.classList.remove("is-error", "is-success");

  if (mode === "error") {
    batchStatusMessage.classList.add("is-error");
  }

  if (mode === "success") {
    batchStatusMessage.classList.add("is-success");
  }
}


function revokeUrl(url) {
  if (url) {
    URL.revokeObjectURL(url);
  }
}


function formatModelLabel(value) {
  const labelMap = {
    "birefnet-general-lite": "BiRefNet General Lite",
    "isnet-general-use": "ISNet General Use",
    u2net: "U2Net",
    u2netp: "U2NetP",
  };

  return labelMap[value] || "BiRefNet General Lite";
}


function updateRangeOutputs() {
  rangeInputs.forEach((input) => {
    const output = input.closest(".range-group")?.querySelector("[data-range-output]");

    if (output) {
      output.textContent = input.value;
    }
  });
}


function updateBatchRangeOutputs() {
  batchRangeInputs.forEach((input) => {
    const output = input.closest(".range-group")?.querySelector("[data-batch-range-output]");

    if (output) {
      output.textContent = input.value;
    }
  });
}


function updateBrushOutputs() {
  state.brushSize = Number(brushSizeInput.value);
  state.brushSoftness = Number(brushSoftnessInput.value) / 100;
  brushSizeOutput.textContent = `${state.brushSize} px`;
  brushSoftnessOutput.textContent = `${brushSoftnessInput.value}%`;
}


function updateMagnifierOutput() {
  state.magnifierZoom = Number(magnifierZoomInput.value);
  magnifierZoomOutput.textContent = `${state.magnifierZoom}x`;
}


function updateToolButtons() {
  toolButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tool === state.tool);
  });
}


function updateMatteButtons() {
  matteButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.matte === state.matte);
  });

  editorFrame.dataset.matte = state.matte;
}


function updateHistoryButtons() {
  const hasHistory = state.history.length > 0;
  undoButton.disabled = !hasHistory || state.historyIndex <= 0;
  redoButton.disabled = !hasHistory || state.historyIndex >= state.history.length - 1;
  resetButton.disabled = !hasHistory;
}


function setPreviewFile(file) {
  if (!file) {
    return;
  }

  revokeUrl(state.originalUrl);
  state.originalUrl = URL.createObjectURL(file);
  originalImage.src = state.originalUrl;
  originalImage.classList.remove("hidden");
  originalPlaceholder.classList.add("hidden");
  fileNameLabel.textContent = file.name;
}


function resetMagnifier() {
  state.inspectPoint = null;
  magnifierCanvas.classList.add("hidden");
  magnifierPlaceholder.classList.remove("hidden");
  magnifierCtx.clearRect(0, 0, magnifierCanvas.width, magnifierCanvas.height);
}


function resetEditorSurface() {
  revokeUrl(state.resultUrl);
  state.resultUrl = null;
  state.downloadName = "sremove-output.png";
  state.history = [];
  state.historyIndex = -1;
  state.isPainting = false;
  state.strokeDirty = false;
  state.lastPoint = null;

  editorCanvas.width = 0;
  editorCanvas.height = 0;
  editorCtx.clearRect(0, 0, 1, 1);

  canvasShell.classList.add("hidden");
  brushIndicator.classList.add("hidden");
  resultPlaceholder.classList.remove("hidden");
  downloadButton.classList.add("hidden");
  inputResolution.textContent = "Waiting for upload";
  exportResolution.textContent = "Native PNG locked";
  modelBadge.textContent = formatModelLabel(modelSelect.value);
  resetMagnifier();
  updateHistoryButtons();
}


function pushHistorySnapshot() {
  if (!editorCanvas.width || !editorCanvas.height) {
    return;
  }

  const snapshot = editorCtx.getImageData(0, 0, editorCanvas.width, editorCanvas.height);
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(snapshot);

  if (state.history.length > HISTORY_LIMIT) {
    state.history.shift();
  }

  state.historyIndex = state.history.length - 1;
  updateHistoryButtons();
}


function applyHistorySnapshot(index) {
  const snapshot = state.history[index];

  if (!snapshot) {
    return;
  }

  editorCtx.putImageData(snapshot, 0, 0);
  state.historyIndex = index;
  updateHistoryButtons();
  renderMagnifier(state.inspectPoint);
}


function drawBaseOutput() {
  editorCtx.clearRect(0, 0, editorCanvas.width, editorCanvas.height);
  editorCtx.drawImage(baseOutputCanvas, 0, 0);
}


async function loadBitmap(source) {
  if ("createImageBitmap" in window) {
    return createImageBitmap(source);
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(source);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The image could not be decoded."));
    };
    image.src = url;
  });
}


async function buildEditor(originalFile, resultBlob) {
  const [originalBitmap, resultBitmap] = await Promise.all([
    loadBitmap(originalFile),
    loadBitmap(resultBlob),
  ]);

  const width = originalBitmap.width;
  const height = originalBitmap.height;

  originalCanvas.width = width;
  originalCanvas.height = height;
  originalCtx.clearRect(0, 0, width, height);
  originalCtx.drawImage(originalBitmap, 0, 0, width, height);

  baseOutputCanvas.width = width;
  baseOutputCanvas.height = height;
  baseOutputCtx.clearRect(0, 0, width, height);
  baseOutputCtx.drawImage(resultBitmap, 0, 0, width, height);

  editorCanvas.width = width;
  editorCanvas.height = height;
  drawBaseOutput();

  state.history = [];
  state.historyIndex = -1;
  pushHistorySnapshot();

  canvasShell.classList.remove("hidden");
  resultPlaceholder.classList.add("hidden");
  downloadButton.classList.remove("hidden");

  state.inspectPoint = {
    x: editorCanvas.width / 2,
    y: editorCanvas.height / 2,
  };
  renderMagnifier(state.inspectPoint);
}


function getFilenameFromHeader(headerValue) {
  if (!headerValue) {
    return "sremove-output.png";
  }

  const match = headerValue.match(/filename="(.+)"/i);
  return match ? match[1] : "sremove-output.png";
}


function getCanvasPoint(event) {
  const rect = editorCanvas.getBoundingClientRect();
  const scaleX = editorCanvas.width / rect.width;
  const scaleY = editorCanvas.height / rect.height;

  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}


function updateBrushIndicator(event) {
  if (!editorCanvas.width || !editorCanvas.height) {
    brushIndicator.classList.add("hidden");
    return;
  }

  const canvasRect = editorCanvas.getBoundingClientRect();
  const shellRect = canvasShell.getBoundingClientRect();
  const displayScale = canvasRect.width / editorCanvas.width;
  const size = Math.max(8, state.brushSize * displayScale);

  brushIndicator.style.width = `${size}px`;
  brushIndicator.style.height = `${size}px`;
  brushIndicator.style.left = `${event.clientX - shellRect.left + canvasShell.scrollLeft}px`;
  brushIndicator.style.top = `${event.clientY - shellRect.top + canvasShell.scrollTop}px`;
  brushIndicator.classList.remove("hidden");
}


function createBrushGradient(context, centerX, centerY, radius) {
  const innerRadius = Math.max(0, radius * (1 - state.brushSoftness));
  const gradient = context.createRadialGradient(
    centerX,
    centerY,
    innerRadius,
    centerX,
    centerY,
    radius,
  );

  gradient.addColorStop(0, "rgba(0, 0, 0, 1)");
  gradient.addColorStop(Math.min(0.98, innerRadius / radius || 0), "rgba(0, 0, 0, 1)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  return gradient;
}


function applyBrushAt(x, y) {
  const radius = state.brushSize / 2;
  const left = Math.max(0, Math.floor(x - radius));
  const top = Math.max(0, Math.floor(y - radius));
  const right = Math.min(editorCanvas.width, Math.ceil(x + radius));
  const bottom = Math.min(editorCanvas.height, Math.ceil(y + radius));
  const width = right - left;
  const height = bottom - top;

  if (width <= 0 || height <= 0) {
    return;
  }

  const localX = x - left;
  const localY = y - top;
  brushCanvas.width = width;
  brushCanvas.height = height;
  brushCtx.clearRect(0, 0, width, height);

  if (state.tool === "erase") {
    brushCtx.fillStyle = createBrushGradient(brushCtx, localX, localY, radius);
    brushCtx.fillRect(0, 0, width, height);

    editorCtx.save();
    editorCtx.globalCompositeOperation = "destination-out";
    editorCtx.drawImage(brushCanvas, left, top);
    editorCtx.restore();
    return;
  }

  brushCtx.drawImage(originalCanvas, left, top, width, height, 0, 0, width, height);
  brushCtx.globalCompositeOperation = "destination-in";
  brushCtx.fillStyle = createBrushGradient(brushCtx, localX, localY, radius);
  brushCtx.fillRect(0, 0, width, height);
  brushCtx.globalCompositeOperation = "source-over";
  editorCtx.drawImage(brushCanvas, left, top);
}


function paintLine(fromPoint, toPoint) {
  const distance = Math.hypot(toPoint.x - fromPoint.x, toPoint.y - fromPoint.y);
  const step = Math.max(1, state.brushSize / 5);

  if (!distance) {
    applyBrushAt(toPoint.x, toPoint.y);
    return;
  }

  for (let progress = 0; progress <= distance; progress += step) {
    const ratio = progress / distance;
    const x = fromPoint.x + (toPoint.x - fromPoint.x) * ratio;
    const y = fromPoint.y + (toPoint.y - fromPoint.y) * ratio;
    applyBrushAt(x, y);
  }

  applyBrushAt(toPoint.x, toPoint.y);
}


function beginPainting(event) {
  if (!editorCanvas.width || event.button !== 0) {
    return;
  }

  event.preventDefault();
  const point = getCanvasPoint(event);
  state.isPainting = true;
  state.strokeDirty = false;
  state.lastPoint = point;
  state.inspectPoint = point;
  editorCanvas.setPointerCapture(event.pointerId);
  paintLine(point, point);
  state.strokeDirty = true;
  updateBrushIndicator(event);
  renderMagnifier(point);
}


function continuePainting(event) {
  if (!editorCanvas.width) {
    return;
  }

  updateBrushIndicator(event);

  const point = getCanvasPoint(event);
  state.inspectPoint = point;
  renderMagnifier(point);

  if (!state.isPainting) {
    return;
  }

  paintLine(state.lastPoint, point);
  state.lastPoint = point;
  state.strokeDirty = true;
}


function endPainting() {
  if (!state.isPainting) {
    return;
  }

  state.isPainting = false;
  state.lastPoint = null;

  if (state.strokeDirty) {
    pushHistorySnapshot();
    state.strokeDirty = false;
    renderMagnifier(state.inspectPoint);
    updateStatus("Manual cleanup applied. Export the refined PNG whenever you are ready.", "success");
  }
}


function drawCheckerboard(context, width, height, tile = 18) {
  context.fillStyle = "#f2f2f2";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#d9d9d9";

  for (let y = 0; y < height; y += tile) {
    for (let x = 0; x < width; x += tile) {
      if ((x / tile + y / tile) % 2 === 0) {
        context.fillRect(x, y, tile, tile);
      }
    }
  }
}


function paintMagnifierBackground(context, width, height) {
  if (state.matte === "black") {
    context.fillStyle = "#050505";
    context.fillRect(0, 0, width, height);
    return;
  }

  if (state.matte === "white") {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    return;
  }

  drawCheckerboard(context, width, height);
}


function renderMagnifier(point) {
  if (!editorCanvas.width || !editorCanvas.height || !point) {
    resetMagnifier();
    return;
  }

  state.inspectPoint = point;
  magnifierPlaceholder.classList.add("hidden");
  magnifierCanvas.classList.remove("hidden");

  const destinationWidth = magnifierCanvas.width;
  const destinationHeight = magnifierCanvas.height;
  const zoom = Math.max(2, state.magnifierZoom);
  const sourceSize = Math.max(16, destinationWidth / zoom);
  const sx = Math.min(
    Math.max(0, point.x - sourceSize / 2),
    Math.max(0, editorCanvas.width - sourceSize),
  );
  const sy = Math.min(
    Math.max(0, point.y - sourceSize / 2),
    Math.max(0, editorCanvas.height - sourceSize),
  );

  magnifierCtx.clearRect(0, 0, destinationWidth, destinationHeight);
  paintMagnifierBackground(magnifierCtx, destinationWidth, destinationHeight);
  magnifierCtx.imageSmoothingEnabled = false;
  magnifierCtx.drawImage(
    editorCanvas,
    sx,
    sy,
    sourceSize,
    sourceSize,
    0,
    0,
    destinationWidth,
    destinationHeight,
  );

  magnifierCtx.strokeStyle = "rgba(255, 122, 0, 0.95)";
  magnifierCtx.lineWidth = 1;
  magnifierCtx.beginPath();
  magnifierCtx.moveTo(destinationWidth / 2, 0);
  magnifierCtx.lineTo(destinationWidth / 2, destinationHeight);
  magnifierCtx.moveTo(0, destinationHeight / 2);
  magnifierCtx.lineTo(destinationWidth, destinationHeight / 2);
  magnifierCtx.stroke();
}


async function downloadEditedOutput() {
  if (!editorCanvas.width || !editorCanvas.height) {
    return;
  }

  const blob = await new Promise((resolve) => {
    editorCanvas.toBlob(resolve, "image/png");
  });

  if (!blob) {
    updateStatus("The edited PNG could not be generated.", "error");
    return;
  }

  revokeUrl(state.resultUrl);
  state.resultUrl = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = state.resultUrl;
  link.download = state.downloadName;
  document.body.append(link);
  link.click();
  link.remove();
}


function setSelectedFile(file) {
  if (!file) {
    return;
  }

  const transfer = new DataTransfer();
  transfer.items.add(file);
  fileInput.files = transfer.files;
  setPreviewFile(file);
  resetEditorSurface();
  updateStatus("Image ready. Tune the settings or run the cleanup now.");
}


function resetBatchMonitor() {
  batchSummary.textContent = "Waiting for a batch job.";
  batchCurrent.textContent = "Current file and progress will appear here.";
  batchProgressFill.style.width = "0%";
  batchFileList.innerHTML = `
    <div class="batch-item empty">
      File-by-file progress will appear here after the batch starts.
    </div>
  `;
  batchDownloadButton.classList.add("hidden");
}


function renderBatchFiles(files) {
  if (!files.length) {
    resetBatchMonitor();
    return;
  }

  batchFileList.innerHTML = "";

  files.forEach((file) => {
    const item = document.createElement("div");
    item.className = `batch-item ${file.status || "queued"}`;

    const name = document.createElement("strong");
    name.textContent = file.original_name;

    const meta = document.createElement("span");
    meta.textContent =
      file.status === "completed"
        ? "Ready"
        : file.status === "failed"
          ? "Failed"
          : file.status === "processing"
            ? "Processing"
            : "Queued";

    item.append(name, meta);

    if (file.error) {
      const detail = document.createElement("small");
      detail.textContent = file.error;
      item.append(detail);
    }

    batchFileList.append(item);
  });
}


function stopBatchPolling() {
  if (batchState.pollHandle) {
    clearInterval(batchState.pollHandle);
    batchState.pollHandle = null;
  }
}


async function pollBatchStatus() {
  if (!batchState.jobId) {
    return;
  }

  try {
    const response = await fetch(`/api/batch-status/${batchState.jobId}`);
    if (!response.ok) {
      throw new Error("Batch status could not be fetched.");
    }

    const payload = await response.json();
    batchProgressFill.style.width = `${payload.progress}%`;
    batchSummary.textContent = `${payload.processed} / ${payload.total} processed | ${payload.succeeded} ready | ${payload.failed} failed`;
    batchCurrent.textContent = payload.current_filename
      ? `Current: ${payload.current_index}/${payload.total} - ${payload.current_filename} | ${payload.message}`
      : payload.message;
    renderBatchFiles(payload.files);
    updateBatchStatus(payload.message, payload.status === "failed" ? "error" : "success");

    if (payload.download_ready) {
      batchDownloadButton.classList.remove("hidden");
    }

    if (payload.status === "completed" || payload.status === "failed") {
      stopBatchPolling();
      batchSubmitButton.disabled = false;
      batchSubmitButton.textContent = "Start Batch Remove";
    }
  } catch (error) {
    stopBatchPolling();
    batchSubmitButton.disabled = false;
    batchSubmitButton.textContent = "Start Batch Remove";
    updateBatchStatus(error.message, "error");
  }
}


function startBatchPolling(jobId) {
  stopBatchPolling();
  batchState.jobId = jobId;
  pollBatchStatus();
  batchState.pollHandle = setInterval(pollBatchStatus, 1200);
}


dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropzone.classList.add("is-dragging");
});

dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("is-dragging");
});

dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropzone.classList.remove("is-dragging");

  const [file] = event.dataTransfer.files;
  setSelectedFile(file);
});

fileInput.addEventListener("change", () => {
  const [file] = fileInput.files;
  setSelectedFile(file);
});

rangeInputs.forEach((input) => {
  input.addEventListener("input", updateRangeOutputs);
});

batchRangeInputs.forEach((input) => {
  input.addEventListener("input", updateBatchRangeOutputs);
});

brushSizeInput.addEventListener("input", updateBrushOutputs);
brushSoftnessInput.addEventListener("input", updateBrushOutputs);
magnifierZoomInput.addEventListener("input", () => {
  updateMagnifierOutput();
  renderMagnifier(state.inspectPoint);
});

toolButtons.forEach((button) => {
  button.addEventListener("click", () => {
    state.tool = button.dataset.tool;
    updateToolButtons();
  });
});

matteButtons.forEach((button) => {
  button.addEventListener("click", () => {
    state.matte = button.dataset.matte;
    updateMatteButtons();
    renderMagnifier(state.inspectPoint);
  });
});

undoButton.addEventListener("click", () => {
  if (state.historyIndex > 0) {
    applyHistorySnapshot(state.historyIndex - 1);
  }
});

redoButton.addEventListener("click", () => {
  if (state.historyIndex < state.history.length - 1) {
    applyHistorySnapshot(state.historyIndex + 1);
  }
});

resetButton.addEventListener("click", () => {
  if (!editorCanvas.width) {
    return;
  }

  drawBaseOutput();
  pushHistorySnapshot();
  renderMagnifier(state.inspectPoint);
  updateStatus("The editor was reset back to the AI cutout.", "success");
});

downloadButton.addEventListener("click", downloadEditedOutput);

modelSelect.addEventListener("change", () => {
  modelBadge.textContent = formatModelLabel(modelSelect.value);
});

editorCanvas.addEventListener("pointerdown", beginPainting);
editorCanvas.addEventListener("pointermove", continuePainting);
editorCanvas.addEventListener("pointerup", endPainting);
editorCanvas.addEventListener("pointercancel", endPainting);
editorCanvas.addEventListener("pointerleave", () => {
  if (!state.isPainting) {
    brushIndicator.classList.add("hidden");
  }
});
editorCanvas.addEventListener("pointerenter", (event) => {
  updateBrushIndicator(event);
  const point = getCanvasPoint(event);
  renderMagnifier(point);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const [file] = fileInput.files;

  if (!file) {
    updateStatus("Choose an image before running the cleanup.", "error");
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = "Processing...";
  updateStatus("Running AI background removal. The first request per model may take longer while weights load.");

  try {
    const payload = new FormData(form);

    const response = await fetch("/api/remove-background", {
      method: "POST",
      body: payload,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || "Background removal failed.");
    }

    const outputBlob = await response.blob();
    state.downloadName = getFilenameFromHeader(response.headers.get("Content-Disposition"));
    inputResolution.textContent = `${response.headers.get("X-Image-Width")} x ${response.headers.get("X-Image-Height")}`;
    exportResolution.textContent = `${response.headers.get("X-Image-Width")} x ${response.headers.get("X-Image-Height")} PNG`;
    modelBadge.textContent = formatModelLabel(response.headers.get("X-Model-Name"));

    await buildEditor(file, outputBlob);
    updateStatus("Background removed. Use the cleanup brushes, magnifier, and matte previews for edge review.", "success");

    document.querySelector(".editor-card").scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  } catch (error) {
    resetEditorSurface();
    updateStatus(error.message, "error");
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Remove Background";
  }
});


batchDropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  batchDropzone.classList.add("is-dragging");
});

batchDropzone.addEventListener("dragleave", () => {
  batchDropzone.classList.remove("is-dragging");
});

batchDropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  batchDropzone.classList.remove("is-dragging");

  if (!event.dataTransfer.files.length) {
    return;
  }

  const transfer = new DataTransfer();
  Array.from(event.dataTransfer.files).forEach((file) => transfer.items.add(file));
  batchInput.files = transfer.files;
  batchFileCount.textContent = `${batchInput.files.length} file(s) selected`;
  updateBatchStatus("Batch files loaded. Start the queue when you are ready.");
});

batchInput.addEventListener("change", () => {
  batchFileCount.textContent = batchInput.files.length
    ? `${batchInput.files.length} file(s) selected`
    : "No files selected";
});

batchDownloadButton.addEventListener("click", () => {
  if (!batchState.jobId) {
    return;
  }

  window.location.href = `/api/batch-download/${batchState.jobId}`;
});

batchForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!batchInput.files.length) {
    updateBatchStatus("Choose one or more files before starting a batch job.", "error");
    return;
  }

  batchSubmitButton.disabled = true;
  batchSubmitButton.textContent = "Queueing...";
  batchDownloadButton.classList.add("hidden");
  resetBatchMonitor();
  updateBatchStatus("Uploading the batch and starting the queue.");

  try {
    const payload = new FormData(batchForm);
    const response = await fetch("/api/batch-remove", {
      method: "POST",
      body: payload,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || "Batch job could not be started.");
    }

    const data = await response.json();
    batchState.jobId = data.job_id;
    batchSubmitButton.textContent = "Processing Batch...";
    updateBatchStatus("Batch job started. Live progress is now active.", "success");
    startBatchPolling(data.job_id);
  } catch (error) {
    batchSubmitButton.disabled = false;
    batchSubmitButton.textContent = "Start Batch Remove";
    updateBatchStatus(error.message, "error");
  }
});

updateRangeOutputs();
updateBatchRangeOutputs();
updateBrushOutputs();
updateMagnifierOutput();
updateToolButtons();
updateMatteButtons();
updateHistoryButtons();
resetBatchMonitor();
modelBadge.textContent = formatModelLabel(modelSelect.value);
