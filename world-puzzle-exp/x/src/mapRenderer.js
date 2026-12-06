import { getWorldBounds, worldToScreen } from './projection.js';

export const COLORS = {
  ocean: '#edf3f7',
  landBase: '#d6dbe0',
  landBorder: '#9aa3ad',
  pieceFill: '#48a85c',
  pieceStroke: '#2f7d3f',
  pieceDragFill: '#52b864',
  pieceDragStroke: '#246630',
};

const HAS_PATH2D = typeof Path2D !== 'undefined';
const polygonsPathCache = new WeakMap();

function tracePolygons(target, polygons) {
  for (let i = 0; i < polygons.length; i++) {
    const poly = polygons[i];
    for (let j = 0; j < poly.length; j++) {
      const ring = poly[j];
      if (!ring || ring.length < 2) continue;
      target.moveTo(ring[0].x, ring[0].y);
      for (let k = 1; k < ring.length; k++) {
        target.lineTo(ring[k].x, ring[k].y);
      }
      target.closePath();
    }
  }
}

function getPolygonsPath(polygons) {
  if (!HAS_PATH2D || !polygons) {
    return null;
  }
  let path = polygonsPathCache.get(polygons);
  if (!path) {
    path = new Path2D();
    tracePolygons(path, polygons);
    polygonsPathCache.set(polygons, path);
  }
  return path;
}

function fillAndStrokePolygons(ctx, polygons, path, options) {
  const { fill, stroke, lineWidth, shadow } = options;

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = lineWidth;

  if (shadow) {
    ctx.shadowColor = 'rgba(20, 48, 28, 0.28)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 6;
  }

  if (path) {
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(path, 'evenodd');
    }
    if (shadow) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.stroke(path);
    }
    return;
  }

  ctx.beginPath();
  tracePolygons(ctx, polygons);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill('evenodd');
  }
  if (shadow) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

export class MapRenderer {
  /**
   * @param {{ baseFeatures?: Array<{ polygons: Array }>, japanFeature?: { polygons: Array } | null }} params
   */
  constructor({ baseFeatures = [], japanFeature = null } = {}) {
    this._worldBounds = getWorldBounds();
    this._baseEntries = baseFeatures.map((feature) => {
      const polygons = feature.polygons || [];
      return {
        polygons,
        path: getPolygonsPath(polygons),
      };
    });

    this._japanEntry = japanFeature && japanFeature.polygons
      ? {
          polygons: japanFeature.polygons,
          path: getPolygonsPath(japanFeature.polygons),
        }
      : null;

    this._cacheCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this._cacheKey = '';
  }

  /**
   * Renders the static ocean + all 225 base countries + pre-placed Japan.
   * Uses an offscreen canvas cache keyed by viewport & view transform so drag
   * frames blit the base layer in a single drawImage call.
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {{ scale: number, offsetX: number, offsetY: number }} view
   * @param {number} width CSS pixel width
   * @param {number} height CSS pixel height
   * @param {number} [dpr=1]
   */
  renderBase(ctx, view, width, height, dpr = 1) {
    const safeDpr = dpr > 0 ? dpr : 1;
    if (!this._cacheCanvas) {
      this._drawBaseScene(ctx, view, width, height);
      return;
    }

    const cacheKey = `${width}|${height}|${safeDpr}|${view.scale}|${view.offsetX}|${view.offsetY}`;
    if (cacheKey !== this._cacheKey) {
      const pixelW = Math.max(1, Math.round(width * safeDpr));
      const pixelH = Math.max(1, Math.round(height * safeDpr));
      if (this._cacheCanvas.width !== pixelW) this._cacheCanvas.width = pixelW;
      if (this._cacheCanvas.height !== pixelH) this._cacheCanvas.height = pixelH;

      const cacheCtx = this._cacheCanvas.getContext('2d');
      if (cacheCtx) {
        cacheCtx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
        this._drawBaseScene(cacheCtx, view, width, height);
        this._cacheKey = cacheKey;
      } else {
        this._drawBaseScene(ctx, view, width, height);
        return;
      }
    }

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.drawImage(this._cacheCanvas, 0, 0, width, height);
    ctx.restore();
  }

  _drawBaseScene(ctx, view, width, height) {
    ctx.save();
    ctx.fillStyle = COLORS.ocean;
    ctx.fillRect(0, 0, width, height);

    if (!view || !(view.scale > 0)) {
      ctx.restore();
      return;
    }

    const bounds = this._worldBounds;
    const minScreen = worldToScreen(bounds.minX, bounds.minY, view);
    const maxScreen = worldToScreen(bounds.maxX, bounds.maxY, view);
    if (
      maxScreen.x < -2 ||
      minScreen.x > width + 2 ||
      maxScreen.y < -2 ||
      minScreen.y > height + 2
    ) {
      ctx.restore();
      return;
    }

    ctx.translate(view.offsetX, view.offsetY);
    ctx.scale(view.scale, view.scale);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const borderWidth = 1 / view.scale;
    ctx.fillStyle = COLORS.landBase;
    ctx.strokeStyle = COLORS.landBorder;
    ctx.lineWidth = borderWidth;

    for (let i = 0; i < this._baseEntries.length; i++) {
      const entry = this._baseEntries[i];
      if (!entry.polygons.length) continue;
      if (entry.path) {
        ctx.fill(entry.path, 'evenodd');
        ctx.stroke(entry.path);
      } else {
        ctx.beginPath();
        tracePolygons(ctx, entry.polygons);
        ctx.fill('evenodd');
        ctx.stroke();
      }
    }

    if (this._japanEntry && this._japanEntry.polygons.length) {
      fillAndStrokePolygons(ctx, this._japanEntry.polygons, this._japanEntry.path, {
        fill: COLORS.pieceFill,
        stroke: COLORS.pieceStroke,
        lineWidth: 1.2 / view.scale,
        shadow: false,
      });
    }

    ctx.restore();
  }

  /**
   * Renders all placed pieces on top of the base map, applying each piece's
   * minSizeScale around piece.anchor for all polygons of the piece.
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {Array<object>} placedPieces
   * @param {{ scale: number, offsetX: number, offsetY: number }} view
   */
  renderPlacedPieces(ctx, placedPieces, view) {
    if (!placedPieces || !placedPieces.length || !view || !(view.scale > 0)) {
      return;
    }

    for (let i = 0; i < placedPieces.length; i++) {
      const piece = placedPieces[i];
      if (!piece || !piece.anchor) continue;
      const anchorScreen = worldToScreen(piece.anchor.x, piece.anchor.y, view);
      const minScale = piece.minSizeScale > 0 ? piece.minSizeScale : 1;
      const effectiveScale = view.scale * minScale;

      this.renderPieceAt(ctx, piece, anchorScreen.x, anchorScreen.y, effectiveScale, {
        refWorldX: piece.anchor.x,
        refWorldY: piece.anchor.y,
        shadow: false,
        alpha: 1,
        clipAntimeridian: false,
        fill: COLORS.pieceFill,
        stroke: COLORS.pieceStroke,
      });
    }
  }

  /**
   * Renders a piece so that world point (refWorldX, refWorldY) maps to screen
   * point (refScreenX, refScreenY) at the given scale.
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {object} piece
   * @param {number} refScreenX
   * @param {number} refScreenY
   * @param {number} scale
   * @param {object} [options]
   */
  renderPieceAt(ctx, piece, refScreenX, refScreenY, scale, options = {}) {
    if (!piece || !(scale > 0)) {
      return;
    }

    const {
      shadow = false,
      alpha = 1,
      clipAntimeridian = false,
      fill = COLORS.pieceDragFill,
      stroke = COLORS.pieceDragStroke,
    } = options;
    const refWorldX = options.refWorldX ?? piece.anchor?.x ?? 0;
    const refWorldY = options.refWorldY ?? piece.anchor?.y ?? 0;

    const polygons =
      clipAntimeridian && piece.mainPolygons && piece.mainPolygons.length
        ? piece.mainPolygons
        : piece.polygons;

    if (!polygons || !polygons.length) {
      return;
    }

    const path = getPolygonsPath(polygons);
    const strokeWidthPx = shadow ? 1.5 : 1.2;

    ctx.save();
    if (alpha !== 1) {
      ctx.globalAlpha *= alpha;
    }
    ctx.translate(refScreenX, refScreenY);
    ctx.scale(scale, scale);
    ctx.translate(-refWorldX, -refWorldY);

    fillAndStrokePolygons(ctx, polygons, path, {
      fill,
      stroke,
      lineWidth: strokeWidthPx / scale,
      shadow,
    });

    ctx.restore();
  }
}

/**
 * Renders a piece uniformly fitted inside a tray slot canvas using piece.mainBBox
 * and piece.mainPolygons.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} piece
 * @param {object} [options]
 * @returns {{ trayScale: number, refWorldX: number, refWorldY: number, centerX: number, centerY: number }}
 */
export function renderTrayPieceCanvas(canvas, piece, options = {}) {
  const w = Math.max(1, options.width || canvas.clientWidth || 160);
  const h = Math.max(1, options.height || canvas.clientHeight || 120);
  const dpr =
    options.dpr ??
    (typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1);
  const pad = options.padding ?? 14;

  const pixelW = Math.max(1, Math.round(w * dpr));
  const pixelH = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== pixelW) canvas.width = pixelW;
  if (canvas.height !== pixelH) canvas.height = pixelH;

  const ctx = canvas.getContext('2d');
  const centerX = w / 2;
  const centerY = h / 2;

  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
  }

  if (!piece || !piece.mainBBox) {
    return {
      trayScale: 0,
      refWorldX: 0,
      refWorldY: 0,
      centerX,
      centerY,
    };
  }

  const bbox = piece.mainBBox;
  const availW = Math.max(1, w - pad * 2);
  const availH = Math.max(1, h - pad * 2);
  const bboxW = Math.max(1e-6, bbox.width);
  const bboxH = Math.max(1e-6, bbox.height);
  const trayScale = Math.min(availW / bboxW, availH / bboxH);
  const refWorldX = bbox.cx;
  const refWorldY = bbox.cy;

  if (ctx) {
    const polygons =
      piece.mainPolygons && piece.mainPolygons.length ? piece.mainPolygons : piece.polygons;
    if (polygons && polygons.length) {
      const path = getPolygonsPath(polygons);
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.scale(trayScale, trayScale);
      ctx.translate(-refWorldX, -refWorldY);
      fillAndStrokePolygons(ctx, polygons, path, {
        fill: options.fill ?? COLORS.pieceFill,
        stroke: options.stroke ?? COLORS.pieceStroke,
        lineWidth: 1.5 / trayScale,
        shadow: false,
      });
      ctx.restore();
    }
  }

  return {
    trayScale,
    refWorldX,
    refWorldY,
    centerX,
    centerY,
  };
}
