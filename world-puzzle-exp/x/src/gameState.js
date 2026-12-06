import { TRAY_SIZE, getTrayPieces } from './pieces.js';

export class GameState {
  constructor(pieces) {
    this.pieces = Array.isArray(pieces) ? pieces : [];
    this.piecesById = new Map(this.pieces.map((p) => [p.id, p]));
    this.totalTrays = Math.max(1, Math.ceil(this.pieces.length / TRAY_SIZE));

    this.placedIds = new Set();
    this.trayIndex = 0;
    this.heldPieceId = null;
    this.lastNamedPieceId = null;
    this.nameToggleOn = true;
    this.completed = false;

    this._listeners = new Set();
  }

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  _notify(eventType, detail = {}) {
    for (const listener of this._listeners) {
      listener(eventType, detail);
    }
  }

  getPieceById(pieceId) {
    return this.piecesById.get(pieceId) || null;
  }

  isPlaced(pieceId) {
    return this.placedIds.has(pieceId);
  }

  getPlacedPieces() {
    const result = [];
    for (const id of this.placedIds) {
      const piece = this.piecesById.get(id);
      if (piece) {
        result.push(piece);
      }
    }
    return result;
  }

  getCurrentTrayPieces() {
    return getTrayPieces(this.pieces, this.trayIndex);
  }

  getAvailableTrayPieces() {
    return this.getCurrentTrayPieces().filter((p) => !this.placedIds.has(p.id));
  }

  getTraySlotPiece(slotIndex) {
    const trayPieces = this.getCurrentTrayPieces();
    const piece = trayPieces.find((p) => p.slotIndex === slotIndex) || null;
    if (!piece || this.placedIds.has(piece.id)) {
      return null;
    }
    return piece;
  }

  beginHold(pieceId) {
    const piece = this.piecesById.get(pieceId);
    if (!piece || this.placedIds.has(pieceId) || piece.trayIndex !== this.trayIndex) {
      return false;
    }
    this.heldPieceId = pieceId;
    this.lastNamedPieceId = pieceId;
    this._notify('hold-start', { pieceId });
    return true;
  }

  endHold() {
    if (this.heldPieceId === null) {
      return;
    }
    const prevId = this.heldPieceId;
    this.heldPieceId = null;
    this._notify('hold-end', { pieceId: prevId });
  }

  placePiece(pieceId) {
    const piece = this.piecesById.get(pieceId);
    if (!piece || this.placedIds.has(pieceId)) {
      return { placed: false, trayAdvanced: false, completed: this.completed };
    }

    this.placedIds.add(pieceId);
    if (this.heldPieceId === pieceId) {
      this.heldPieceId = null;
    }
    this.lastNamedPieceId = pieceId;

    let trayAdvanced = false;
    const allPlaced = this.placedIds.size >= this.pieces.length;

    if (allPlaced) {
      this.completed = true;
    } else {
      const remainingInCurrent = this.getAvailableTrayPieces();
      if (remainingInCurrent.length === 0 && this.trayIndex < this.totalTrays - 1) {
        let nextTray = this.trayIndex + 1;
        while (
          nextTray < this.totalTrays - 1 &&
          getTrayPieces(this.pieces, nextTray).every((p) => this.placedIds.has(p.id))
        ) {
          nextTray += 1;
        }
        this.trayIndex = nextTray;
        trayAdvanced = true;
      }
    }

    const result = {
      placed: true,
      pieceId,
      trayAdvanced,
      completed: this.completed,
    };
    this._notify('piece-placed', result);
    return result;
  }

  toggleNameDisplay(forceValue) {
    const next = typeof forceValue === 'boolean' ? forceValue : !this.nameToggleOn;
    if (next === this.nameToggleOn) {
      return this.nameToggleOn;
    }
    this.nameToggleOn = next;
    this._notify('name-toggle', { nameToggleOn: this.nameToggleOn });
    return this.nameToggleOn;
  }

  getNameBannerState() {
    const piece = this.lastNamedPieceId ? this.piecesById.get(this.lastNamedPieceId) : null;
    const text = piece ? piece.name_hiragana : '';
    const visible = Boolean(this.nameToggleOn && piece);
    return {
      text,
      visible,
      toggleOn: this.nameToggleOn,
      pieceId: this.lastNamedPieceId,
    };
  }

  placeAllInOrder() {
    this.heldPieceId = null;
    for (const piece of this.pieces) {
      if (!this.placedIds.has(piece.id)) {
        this.placedIds.add(piece.id);
        this.lastNamedPieceId = piece.id;
      }
    }
    this.trayIndex = Math.max(0, this.totalTrays - 1);
    this.completed = this.pieces.length > 0;
    this._notify('place-all', { completed: this.completed });
  }

  reset() {
    this.placedIds.clear();
    this.trayIndex = 0;
    this.heldPieceId = null;
    this.lastNamedPieceId = null;
    this.nameToggleOn = true;
    this.completed = false;
    this._notify('reset', {});
  }
}
