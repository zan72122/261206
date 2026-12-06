import { getWorldBounds, screenToWorld, worldToScreen } from './projection.js';

const RETURN_DURATION_MS = 200;
const MIN_DRAG_DISTANCE_PX = 16;
const TRAY_EXIT_MARGIN_PX = 12;
const SCALE_TRANSITION_ABOVE_TRAY_PX = 80;
const SCALE_LERP_RATE = 16;
const MIN_ZOOM_RATIO = 0.85;
const MAX_ZOOM_RATIO = 12;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function easeOutCubic(t) {
  const clamped = clamp(t, 0, 1);
  return 1 - Math.pow(1 - clamped, 3);
}

export class InteractionController {
  constructor({
    mapCanvas,
    gameState,
    trayView,
    getView,
    getInitialView,
    getViewport,
    setView,
    onPieceSnapped,
    requestRender,
  }) {
    this.mapCanvas = mapCanvas;
    this.gameState = gameState;
    this.trayView = trayView;
    this.getView = getView;
    this.getInitialView = getInitialView;
    this.getViewport = getViewport;
    this.setView = setView;
    this.onPieceSnapped = onPieceSnapped;
    this.requestRender = requestRender;

    this.drag = null;
    this.returning = null;
    this._animFrameId = null;

    // Map pan / two-finger pinch state
    this.mapPointers = new Map();
    this.panState = null;
    this.pinchState = null;

    // Bind handlers
    this._onMapPointerDown = this._onMapPointerDown.bind(this);
    this._onMapPointerMove = this._onMapPointerMove.bind(this);
    this._onMapPointerUp = this._onMapPointerUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onDragPointerMove = this._onDragPointerMove.bind(this);
    this._onDragPointerUp = this._onDragPointerUp.bind(this);
    this._onDragPointerCancel = this._onDragPointerCancel.bind(this);
    this._tickAnimations = this._tickAnimations.bind(this);

    this.mapCanvas.addEventListener('pointerdown', this._onMapPointerDown);
    this.mapCanvas.addEventListener('wheel', this._onWheel, { passive: false });
    window.addEventListener('pointermove', this._onMapPointerMove);
    window.addEventListener('pointerup', this._onMapPointerUp);
    window.addEventListener('pointercancel', this._onMapPointerUp);
  }

  _getCanvasPoint(clientX, clientY) {
    const rect = this.mapCanvas.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
      rect,
    };
  }

  clampView(view) {
    const bounds = getWorldBounds();
    const initialView = this.getInitialView();
    const viewport = this.getViewport();

    const minScale = initialView.scale * MIN_ZOOM_RATIO;
    const maxScale = initialView.scale * MAX_ZOOM_RATIO;
    const scale = clamp(view.scale, minScale, maxScale);

    const width = Math.max(1, viewport.width);
    const mapAreaHeight = Math.max(
      1,
      this.gameState.completed ? viewport.height : viewport.height - viewport.trayHeight
    );

    const marginX = Math.min(180, width * 0.25);
    const marginY = Math.min(140, mapAreaHeight * 0.25);

    const rawMaxOffsetX = width - marginX - bounds.minX * scale;
    const rawMinOffsetX = marginX - bounds.maxX * scale;
    const rawMaxOffsetY = mapAreaHeight - marginY - bounds.minY * scale;
    const rawMinOffsetY = marginY - bounds.maxY * scale;

    const minOffsetX = Math.min(rawMinOffsetX, rawMaxOffsetX);
    const maxOffsetX = Math.max(rawMinOffsetX, rawMaxOffsetX);
    const minOffsetY = Math.min(rawMinOffsetY, rawMaxOffsetY);
    const maxOffsetY = Math.max(rawMinOffsetY, rawMaxOffsetY);

    return {
      scale,
      offsetX: clamp(view.offsetX, minOffsetX, maxOffsetX),
      offsetY: clamp(view.offsetY, minOffsetY, maxOffsetY),
    };
  }

  // ===== Piece Drag from Tray =====

  startTrayDrag(e, slotIndex, metric) {
    if (this.drag) {
      return;
    }

    // If a previous piece is mid-return, complete its return immediately
    if (this.returning) {
      this._finishReturnAnimation();
    }

    // Cancel any active map pan/pinch
    this._clearMapGestures();

    const { piece } = metric;
    if (!this.gameState.beginHold(piece.id)) {
      return;
    }

    const { x: pointerX, y: pointerY, rect: canvasRect } = this._getCanvasPoint(
      e.clientX,
      e.clientY
    );
    const slotCanvasRect = this.trayView.getSlotCanvasRect(slotIndex);
    const trayTop = this.trayView.getTrayTop() - canvasRect.top;

    const trayRefScreenX = slotCanvasRect.left - canvasRect.left + metric.centerX;
    const trayRefScreenY = slotCanvasRect.top - canvasRect.top + metric.centerY;

    const initialAnchorScreenX =
      trayRefScreenX + (piece.anchor.x - metric.refWorldX) * metric.trayScale;
    const initialAnchorScreenY =
      trayRefScreenY + (piece.anchor.y - metric.refWorldY) * metric.trayScale;

    const view = this.getView();
    const targetMapScale = view.scale * piece.minSizeScale;

    this.drag = {
      pointerId: e.pointerId,
      piece,
      slotIndex,
      trayScale: metric.trayScale,
      targetMapScale,
      currentScale: metric.trayScale,
      visualT: 0,
      targetT: 0,
      startX: pointerX,
      startY: pointerY,
      pointerX,
      pointerY,
      trayTop,
      initialAnchorScreenX,
      initialAnchorScreenY,
      pickupOffsetX: initialAnchorScreenX - pointerX,
      pickupOffsetY: initialAnchorScreenY - pointerY,
      refScreenX: initialAnchorScreenX,
      refScreenY: initialAnchorScreenY,
      maxDragDist: 0,
      draggedOutOfTray: false,
      lastTime: performance.now(),
    };

    this.trayView.setSlotLifted(slotIndex, true);
    this.mapCanvas.classList.add('is-dragging');

    window.addEventListener('pointermove', this._onDragPointerMove);
    window.addEventListener('pointerup', this._onDragPointerUp);
    window.addEventListener('pointercancel', this._onDragPointerCancel);

    this.requestRender();
  }

  _updateDragPosition(pointerX, pointerY, now) {
    const drag = this.drag;
    if (!drag) {
      return;
    }

    drag.pointerX = pointerX;
    drag.pointerY = pointerY;

    const distFromStart = Math.hypot(pointerX - drag.startX, pointerY - drag.startY);
    if (distFromStart > drag.maxDragDist) {
      drag.maxDragDist = distFromStart;
    }

    drag.draggedOutOfTray =
      pointerY < drag.trayTop + TRAY_EXIT_MARGIN_PX &&
      drag.maxDragDist >= MIN_DRAG_DISTANCE_PX;

    const yStart = drag.startY;
    const yEnd = drag.trayTop - SCALE_TRANSITION_ABOVE_TRAY_PX;
    const span = Math.max(40, yStart - yEnd);
    drag.targetT = clamp((yStart - pointerY) / span, 0, 1);

    const elapsedSec = (now - drag.lastTime) / 1000;
    const dt = clamp(elapsedSec > 0 ? elapsedSec : 0.016, 0.008, 0.05);
    const alpha = 1 - Math.exp(-SCALE_LERP_RATE * dt);
    drag.visualT += (drag.targetT - drag.visualT) * alpha;
    if (Math.abs(drag.targetT - drag.visualT) < 0.002) {
      drag.visualT = drag.targetT;
    }
    drag.lastTime = now;

    this._recomputeDragVisuals();

    if (Math.abs(drag.targetT - drag.visualT) > 0.001) {
      this._ensureAnimationLoop();
    }
  }

  _recomputeDragVisuals() {
    const drag = this.drag;
    if (!drag) {
      return;
    }

    const scaleEased = easeOutCubic(drag.visualT);
    drag.currentScale = drag.trayScale + (drag.targetMapScale - drag.trayScale) * scaleEased;

    const posEased = easeOutCubic(Math.max(drag.visualT, drag.targetT));
    drag.refScreenX = drag.pointerX + drag.pickupOffsetX * (1 - posEased);
    drag.refScreenY = drag.pointerY + drag.pickupOffsetY * (1 - posEased);
  }

  _onDragPointerMove(e) {
    if (!this.drag || e.pointerId !== this.drag.pointerId) {
      return;
    }
    e.preventDefault();
    const { x, y } = this._getCanvasPoint(e.clientX, e.clientY);
    this._updateDragPosition(x, y, performance.now());
    this.requestRender();
  }

  _onDragPointerUp(e) {
    if (!this.drag || e.pointerId !== this.drag.pointerId) {
      return;
    }
    e.preventDefault();
    const { x, y } = this._getCanvasPoint(e.clientX, e.clientY);
    this._updateDragPosition(x, y, performance.now());
    this._finalizeDrag(false);
  }

  _onDragPointerCancel(e) {
    if (!this.drag || e.pointerId !== this.drag.pointerId) {
      return;
    }
    this._finalizeDrag(true);
  }

  _detachDragListeners() {
    window.removeEventListener('pointermove', this._onDragPointerMove);
    window.removeEventListener('pointerup', this._onDragPointerUp);
    window.removeEventListener('pointercancel', this._onDragPointerCancel);
    this.mapCanvas.classList.remove('is-dragging');
  }

  _finalizeDrag(cancelled) {
    const drag = this.drag;
    if (!drag) {
      return;
    }

    this.drag = null;
    this._detachDragListeners();

    const { piece, slotIndex } = drag;

    if (!cancelled && drag.draggedOutOfTray) {
      const view = this.getView();
      const targetScreen = worldToScreen(piece.anchor.x, piece.anchor.y, view);
      const dist = Math.hypot(
        drag.refScreenX - targetScreen.x,
        drag.refScreenY - targetScreen.y
      );
      const pieceSpan =
        Math.max(piece.mainBBox.width, piece.mainBBox.height) *
        piece.minSizeScale *
        view.scale;
      const snapRadiusPx = Math.max(30, Math.min(76, pieceSpan * 0.35));

      if (dist <= snapRadiusPx) {
        if (this.onPieceSnapped) {
          this.onPieceSnapped(piece.id);
        }
        this.requestRender();
        return;
      }
    }

    // Did not snap: never auto-place; smoothly return piece to its tray slot
    this.gameState.endHold();

    if (drag.maxDragDist < 4) {
      this.trayView.setSlotLifted(slotIndex, false);
      this.requestRender();
      return;
    }

    this.returning = {
      piece,
      slotIndex,
      fromX: drag.refScreenX,
      fromY: drag.refScreenY,
      fromScale: drag.currentScale,
      toX: drag.initialAnchorScreenX,
      toY: drag.initialAnchorScreenY,
      toScale: drag.trayScale,
      currentX: drag.refScreenX,
      currentY: drag.refScreenY,
      currentScale: drag.currentScale,
      startTime: performance.now(),
      duration: RETURN_DURATION_MS,
    };

    this._ensureAnimationLoop();
    this.requestRender();
  }

  _finishReturnAnimation() {
    if (!this.returning) {
      return;
    }
    const { slotIndex } = this.returning;
    this.returning = null;
    this.trayView.setSlotLifted(slotIndex, false);
  }

  _ensureAnimationLoop() {
    if (this._animFrameId === null) {
      this._animFrameId = requestAnimationFrame(this._tickAnimations);
    }
  }

  _tickAnimations(now) {
    this._animFrameId = null;
    let keepRunning = false;

    if (this.drag) {
      const drag = this.drag;
      const diff = drag.targetT - drag.visualT;
      if (Math.abs(diff) > 0.001) {
        const dt = clamp((now - drag.lastTime) / 1000, 0.004, 0.05);
        const alpha = 1 - Math.exp(-SCALE_LERP_RATE * dt);
        drag.visualT += diff * alpha;
        if (Math.abs(drag.targetT - drag.visualT) < 0.002) {
          drag.visualT = drag.targetT;
        } else {
          keepRunning = true;
        }
        drag.lastTime = now;
        this._recomputeDragVisuals();
        this.requestRender();
      }
    }

    if (this.returning) {
      const ret = this.returning;
      const rawT = (now - ret.startTime) / ret.duration;
      if (rawT >= 1) {
        this._finishReturnAnimation();
        this.requestRender();
      } else {
        const eased = easeOutCubic(rawT);
        ret.currentX = ret.fromX + (ret.toX - ret.fromX) * eased;
        ret.currentY = ret.fromY + (ret.toY - ret.fromY) * eased;
        ret.currentScale = ret.fromScale + (ret.toScale - ret.fromScale) * eased;
        keepRunning = true;
        this.requestRender();
      }
    }

    if (keepRunning) {
      this._animFrameId = requestAnimationFrame(this._tickAnimations);
    }
  }

  // ===== Map Pan & Zoom (disabled while dragging a piece) =====

  _clearMapGestures() {
    this.mapPointers.clear();
    this.panState = null;
    this.pinchState = null;
    this.mapCanvas.classList.remove('is-panning');
  }

  _beginSinglePan(pointer) {
    const view = this.getView();
    this.panState = {
      startX: pointer.x,
      startY: pointer.y,
      startOffsetX: view.offsetX,
      startOffsetY: view.offsetY,
    };
    this.pinchState = null;
    this.mapCanvas.classList.add('is-panning');
  }

  _beginPinch() {
    const pts = Array.from(this.mapPointers.values());
    if (pts.length < 2) {
      return;
    }
    const [p1, p2] = pts;
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const view = this.getView();
    const worldMid = screenToWorld(midX, midY, view);

    this.pinchState = {
      startDist: Math.max(dist, 1),
      startScale: view.scale,
      worldMidX: worldMid.x,
      worldMidY: worldMid.y,
    };
    this.panState = null;
    this.mapCanvas.classList.add('is-panning');
  }

  _onMapPointerDown(e) {
    if (this.drag) {
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }

    e.preventDefault();
    try {
      this.mapCanvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events may not have an active pointer id
    }

    const { x, y } = this._getCanvasPoint(e.clientX, e.clientY);
    this.mapPointers.set(e.pointerId, { x, y });

    if (this.mapPointers.size === 1) {
      this._beginSinglePan({ x, y });
    } else if (this.mapPointers.size === 2) {
      this._beginPinch();
    }
  }

  _onMapPointerMove(e) {
    if (this.drag || !this.mapPointers.has(e.pointerId)) {
      return;
    }

    e.preventDefault();
    const { x, y } = this._getCanvasPoint(e.clientX, e.clientY);
    this.mapPointers.set(e.pointerId, { x, y });

    if (this.mapPointers.size >= 2 && this.pinchState) {
      const pts = Array.from(this.mapPointers.values());
      const [p1, p2] = pts;
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);

      const scaleFactor = dist > 2 ? dist / this.pinchState.startDist : 1;
      const initialView = this.getInitialView();
      const targetScale = clamp(
        this.pinchState.startScale * scaleFactor,
        initialView.scale * MIN_ZOOM_RATIO,
        initialView.scale * MAX_ZOOM_RATIO
      );

      const nextView = this.clampView({
        scale: targetScale,
        offsetX: midX - this.pinchState.worldMidX * targetScale,
        offsetY: midY - this.pinchState.worldMidY * targetScale,
      });
      this.setView(nextView);
      this.requestRender();
    } else if (this.mapPointers.size === 1 && this.panState) {
      const view = this.getView();
      const nextView = this.clampView({
        scale: view.scale,
        offsetX: this.panState.startOffsetX + (x - this.panState.startX),
        offsetY: this.panState.startOffsetY + (y - this.panState.startY),
      });
      this.setView(nextView);
      this.requestRender();
    }
  }

  _onMapPointerUp(e) {
    if (!this.mapPointers.has(e.pointerId)) {
      return;
    }

    this.mapPointers.delete(e.pointerId);
    try {
      if (this.mapCanvas.hasPointerCapture(e.pointerId)) {
        this.mapCanvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer capture release errors
    }

    if (this.mapPointers.size === 1) {
      const [remaining] = this.mapPointers.values();
      this._beginSinglePan(remaining);
    } else if (this.mapPointers.size === 0) {
      this._clearMapGestures();
    }
  }

  _onWheel(e) {
    e.preventDefault();
    if (this.drag) {
      return;
    }

    const { x, y } = this._getCanvasPoint(e.clientX, e.clientY);
    const view = this.getView();
    const initialView = this.getInitialView();

    const rawDelta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const clampedDelta = clamp(rawDelta, -140, 140);
    const zoomFactor = Math.exp(-clampedDelta * 0.0022);

    const newScale = clamp(
      view.scale * zoomFactor,
      initialView.scale * MIN_ZOOM_RATIO,
      initialView.scale * MAX_ZOOM_RATIO
    );

    if (Math.abs(newScale - view.scale) < 1e-6) {
      return;
    }

    const worldPt = screenToWorld(x, y, view);
    const nextView = this.clampView({
      scale: newScale,
      offsetX: x - worldPt.x * newScale,
      offsetY: y - worldPt.y * newScale,
    });

    this.setView(nextView);
    this.requestRender();
  }

  // ===== Rendering & Lifecycle =====

  renderOverlay(ctx, mapRenderer) {
    if (this.drag) {
      const { piece, refScreenX, refScreenY, currentScale } = this.drag;
      mapRenderer.renderPieceAt(ctx, piece, refScreenX, refScreenY, currentScale, {
        refWorldX: piece.anchor.x,
        refWorldY: piece.anchor.y,
        shadow: true,
        alpha: 1,
        clipAntimeridian: false,
      });
    } else if (this.returning) {
      const { piece, currentX, currentY, currentScale } = this.returning;
      mapRenderer.renderPieceAt(ctx, piece, currentX, currentY, currentScale, {
        refWorldX: piece.anchor.x,
        refWorldY: piece.anchor.y,
        shadow: true,
        alpha: 1,
        clipAntimeridian: false,
      });
    }
  }

  getDragStateSnapshot() {
    if (!this.drag) {
      return null;
    }
    return {
      pieceId: this.drag.piece.id,
      slotIndex: this.drag.slotIndex,
      trayScale: this.drag.trayScale,
      targetMapScale: this.drag.targetMapScale,
      currentScale: this.drag.currentScale,
      progress: this.drag.visualT,
      targetProgress: this.drag.targetT,
      refScreenX: this.drag.refScreenX,
      refScreenY: this.drag.refScreenY,
      pointerX: this.drag.pointerX,
      pointerY: this.drag.pointerY,
      draggedOutOfTray: this.drag.draggedOutOfTray,
    };
  }

  cancelAll() {
    if (this.drag) {
      const { slotIndex } = this.drag;
      this.drag = null;
      this._detachDragListeners();
      this.trayView.setSlotLifted(slotIndex, false);
    }
    if (this.returning) {
      this._finishReturnAnimation();
    }
    this._clearMapGestures();
    if (this._animFrameId !== null) {
      cancelAnimationFrame(this._animFrameId);
      this._animFrameId = null;
    }
  }

  destroy() {
    this.cancelAll();
    this.mapCanvas.removeEventListener('pointerdown', this._onMapPointerDown);
    this.mapCanvas.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('pointermove', this._onMapPointerMove);
    window.removeEventListener('pointerup', this._onMapPointerUp);
    window.removeEventListener('pointercancel', this._onMapPointerUp);
  }
}
