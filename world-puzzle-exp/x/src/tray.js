import { renderTrayPieceCanvas } from './mapRenderer.js';
import { TRAY_SIZE } from './pieces.js';

export class TrayView {
  constructor({ trayEl, gameState, onSlotPointerDown }) {
    this.trayEl = trayEl;
    this.gameState = gameState;
    this.onSlotPointerDown = onSlotPointerDown;

    this.slotEls = [];
    this.canvasEls = [];
    this.slotMetrics = new Array(TRAY_SIZE).fill(null);
    this.liftedSlots = new Set();

    for (let i = 0; i < TRAY_SIZE; i += 1) {
      const slotEl = this.trayEl.querySelector(`[data-slot="${i}"]`);
      const canvasEl = slotEl ? slotEl.querySelector('canvas') : null;
      this.slotEls.push(slotEl);
      this.canvasEls.push(canvasEl);
    }

    this._handlePointerDown = this._handlePointerDown.bind(this);
    this.trayEl.addEventListener('pointerdown', this._handlePointerDown);
  }

  _handlePointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    const slotEl = e.target.closest('.tray-slot');
    if (!slotEl || !this.trayEl.contains(slotEl)) {
      return;
    }
    const slotIndex = Number(slotEl.dataset.slot);
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= TRAY_SIZE) {
      return;
    }

    const piece = this.gameState.getTraySlotPiece(slotIndex);
    if (!piece) {
      return;
    }

    // Ensure metric is fresh if slot was resized or not yet measured
    if (!this.slotMetrics[slotIndex] || this.slotMetrics[slotIndex].piece.id !== piece.id) {
      this._renderSingleSlot(slotIndex, piece);
    }

    const metric = this.slotMetrics[slotIndex];
    if (!metric) {
      return;
    }

    e.preventDefault();
    if (this.onSlotPointerDown) {
      this.onSlotPointerDown(e, slotIndex, metric);
    }
  }

  _renderSingleSlot(slotIndex, piece) {
    const slotEl = this.slotEls[slotIndex];
    const canvas = this.canvasEls[slotIndex];
    if (!slotEl || !canvas) {
      return;
    }

    if (!piece) {
      slotEl.dataset.occupied = 'false';
      delete slotEl.dataset.pieceId;
      slotEl.classList.remove('is-lifted');
      this.liftedSlots.delete(slotIndex);
      this.slotMetrics[slotIndex] = null;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    slotEl.dataset.occupied = 'true';
    slotEl.dataset.pieceId = piece.id;

    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || slotEl.clientWidth || 160));
    const height = Math.max(1, Math.round(rect.height || slotEl.clientHeight || 120));
    const padding = Math.max(10, Math.min(18, Math.round(Math.min(width, height) * 0.12)));

    const renderInfo = renderTrayPieceCanvas(canvas, piece, {
      width,
      height,
      padding,
    });

    this.slotMetrics[slotIndex] = {
      piece,
      slotIndex,
      ...renderInfo,
    };

    const isLifted =
      this.liftedSlots.has(slotIndex) || this.gameState.heldPieceId === piece.id;
    slotEl.classList.toggle('is-lifted', isLifted);
  }

  render() {
    this.trayEl.classList.toggle('is-completed', Boolean(this.gameState.completed));

    for (let i = 0; i < TRAY_SIZE; i += 1) {
      const piece = this.gameState.completed ? null : this.gameState.getTraySlotPiece(i);
      this._renderSingleSlot(i, piece);
    }
  }

  setSlotLifted(slotIndex, lifted) {
    const slotEl = this.slotEls[slotIndex];
    if (!slotEl) {
      return;
    }
    if (lifted) {
      this.liftedSlots.add(slotIndex);
      slotEl.classList.add('is-lifted');
    } else {
      this.liftedSlots.delete(slotIndex);
      slotEl.classList.remove('is-lifted');
    }
  }

  clearAllLifted() {
    this.liftedSlots.clear();
    for (const slotEl of this.slotEls) {
      if (slotEl) {
        slotEl.classList.remove('is-lifted');
      }
    }
  }

  getTrayHeight() {
    return this.trayEl.offsetHeight || Math.round(this.trayEl.getBoundingClientRect().height) || 160;
  }

  getTrayTop() {
    return this.trayEl.getBoundingClientRect().top;
  }

  getSlotRect(slotIndex) {
    const slotEl = this.slotEls[slotIndex];
    return slotEl ? slotEl.getBoundingClientRect() : null;
  }

  getSlotCanvasRect(slotIndex) {
    const canvas = this.canvasEls[slotIndex];
    if (canvas) {
      return canvas.getBoundingClientRect();
    }
    return this.getSlotRect(slotIndex);
  }

  getSlotMetric(slotIndex) {
    return this.slotMetrics[slotIndex] || null;
  }

  destroy() {
    this.trayEl.removeEventListener('pointerdown', this._handlePointerDown);
  }
}
