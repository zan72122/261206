import { projectGeometry } from './projection.js';

export const TRAY_SIZE = 4;
export const MIN_SHORT_SIDE_PX = 24;

const EXPECTED_PIECE_COUNT = 40;
const ANTIMERIDIAN_SPLIT_THRESHOLD = Math.PI;
const DEGENERATE_AREA_EPS = 1e-12;

/**
 * Compute absolute area and area-weighted centroid of a polygon's outer ring
 * in Mercator world coordinates using the shoelace formula.
 * Falls back to vertex average if the ring is degenerate (near-zero area).
 *
 * @param {Array<{ x: number, y: number }>} ring
 * @returns {{ area: number, centroid: { x: number, y: number } }}
 */
function computeRingStats(ring) {
  if (!Array.isArray(ring) || ring.length === 0) {
    return { area: 0, centroid: { x: 0, y: 0 } };
  }

  const n = ring.length;
  const ox = ring[0].x;
  const oy = ring[0].y;
  let twiceArea = 0;
  let cxSum = 0;
  let cySum = 0;

  for (let i = 0; i < n; i++) {
    const p0 = ring[i];
    const p1 = ring[(i + 1) % n];
    const x0 = p0.x - ox;
    const y0 = p0.y - oy;
    const x1 = p1.x - ox;
    const y1 = p1.y - oy;
    const cross = x0 * y1 - x1 * y0;
    twiceArea += cross;
    cxSum += (x0 + x1) * cross;
    cySum += (y0 + y1) * cross;
  }

  const absArea = Math.abs(twiceArea) * 0.5;
  if (Math.abs(twiceArea) > DEGENERATE_AREA_EPS) {
    return {
      area: absArea,
      centroid: {
        x: ox + cxSum / (3 * twiceArea),
        y: oy + cySum / (3 * twiceArea),
      },
    };
  }

  // Fallback for degenerate 0-area ring: average vertices (skip closing duplicate).
  const isClosed =
    n > 1 && ring[0].x === ring[n - 1].x && ring[0].y === ring[n - 1].y;
  const count = isClosed ? n - 1 : n;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < count; i++) {
    sumX += ring[i].x;
    sumY += ring[i].y;
  }
  return {
    area: 0,
    centroid: {
      x: sumX / count,
      y: sumY / count,
    },
  };
}

/**
 * Compute axis-aligned bounding box across all rings of the given polygons.
 *
 * @param {Array<Array<Array<{ x: number, y: number }>>>} polygons
 * @returns {{ minX: number, maxX: number, minY: number, maxY: number, width: number, height: number, cx: number, cy: number }}
 */
function computePolygonsBBox(polygons) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const poly of polygons) {
    for (const ring of poly) {
      for (const pt of ring) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
    }
  }

  if (!Number.isFinite(minX)) {
    return {
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      width: 0,
      height: 0,
      cx: 0,
      cy: 0,
    };
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5,
  };
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Build base map features, Japan base feature, and the 40 target puzzle pieces
 * from the simplified world countries GeoJSON.
 *
 * @param {object} geojson
 * @param {number} [initialMapScale]
 * @returns {{ baseFeatures: Array<object>, japanFeature: object, pieces: Array<object> }}
 */
export function buildGameData(geojson, initialMapScale) {
  if (!geojson || !Array.isArray(geojson.features)) {
    throw new Error('Invalid GeoJSON: missing features array');
  }

  const baseFeatures = [];
  let japanFeature = null;
  const pieces = [];

  for (const feature of geojson.features) {
    const props = feature && feature.properties ? feature.properties : {};
    const polygons = projectGeometry(feature.geometry);
    const isTarget = props.is_target === true;
    const isJapan = props.is_japan === true;

    baseFeatures.push({
      iso_a3: props.iso_a3,
      name_en: props.name_en,
      is_target: isTarget,
      is_japan: isJapan,
      polygons,
    });

    if (isJapan) {
      if (japanFeature !== null) {
        throw new Error('Duplicate Japan feature found in GeoJSON');
      }
      japanFeature = {
        iso_a3: props.iso_a3,
        name_en: props.name_en,
        name_ja: props.name_ja,
        name_hiragana: props.name_hiragana,
        polygons,
      };
    }

    if (isTarget) {
      if (!isNonEmptyString(props.iso_a3)) {
        throw new Error(`Target feature missing iso_a3: ${JSON.stringify(props)}`);
      }
      if (!isNonEmptyString(props.name_en) || !isNonEmptyString(props.name_ja)) {
        throw new Error(`Target feature ${props.iso_a3} missing name_en or name_ja`);
      }
      if (!isNonEmptyString(props.name_hiragana)) {
        throw new Error(`Target feature ${props.iso_a3} missing name_hiragana`);
      }
      if (!Number.isInteger(props.order)) {
        throw new Error(`Target feature ${props.iso_a3} has invalid order: ${props.order}`);
      }
      if (!Array.isArray(polygons) || polygons.length === 0) {
        throw new Error(`Target feature ${props.iso_a3} has no polygons`);
      }

      const polyStats = polygons.map((poly) => computeRingStats(poly[0]));
      let largestPolygonIndex = 0;
      for (let i = 1; i < polyStats.length; i++) {
        if (polyStats[i].area > polyStats[largestPolygonIndex].area) {
          largestPolygonIndex = i;
        }
      }

      const anchor = polyStats[largestPolygonIndex].centroid;
      const largestPolyCenterX = anchor.x;

      // Keep all polygons on the same side of the antimeridian as the largest polygon
      // for bounding box / tray framing, while preserving all polygons intact in `polygons`.
      const mainPolygons = [];
      for (let i = 0; i < polygons.length; i++) {
        if (
          i === largestPolygonIndex ||
          Math.abs(polyStats[i].centroid.x - largestPolyCenterX) <
            ANTIMERIDIAN_SPLIT_THRESHOLD
        ) {
          mainPolygons.push(polygons[i]);
        }
      }

      const mainBBox = computePolygonsBBox(mainPolygons);
      const order = props.order;

      pieces.push({
        id: props.iso_a3,
        iso_a3: props.iso_a3,
        order,
        trayIndex: Math.floor((order - 1) / TRAY_SIZE),
        slotIndex: (order - 1) % TRAY_SIZE,
        name_en: props.name_en,
        name_ja: props.name_ja,
        name_hiragana: props.name_hiragana,
        polygons,
        largestPolygonIndex,
        anchor,
        mainPolygons,
        mainBBox,
        minSizeScale: 1,
      });
    }
  }

  if (japanFeature === null) {
    throw new Error('Japan feature (properties.is_japan === true) not found in GeoJSON');
  }

  // Strictly sort by fixed order 1..40 (never randomize).
  pieces.sort((a, b) => a.order - b.order);

  if (pieces.length !== EXPECTED_PIECE_COUNT) {
    throw new Error(
      `Expected ${EXPECTED_PIECE_COUNT} target pieces, got ${pieces.length}`
    );
  }

  const seenIds = new Set();
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const expectedOrder = i + 1;
    if (piece.order !== expectedOrder) {
      throw new Error(
        `Invalid target order sequence: expected ${expectedOrder} at index ${i}, got ${piece.order} (${piece.iso_a3})`
      );
    }
    if (seenIds.has(piece.id)) {
      throw new Error(`Duplicate target piece id: ${piece.id}`);
    }
    seenIds.add(piece.id);
  }

  if (
    typeof initialMapScale === 'number' &&
    Number.isFinite(initialMapScale) &&
    initialMapScale > 0
  ) {
    applyMinSizeScales(pieces, initialMapScale);
  }

  return { baseFeatures, japanFeature, pieces };
}

/**
 * Compute and assign `minSizeScale` (>= 1) for each piece so that at
 * `initialMapScale` the short side of `mainBBox` is at least `minShortSidePx`.
 *
 * @param {Array<object>} pieces
 * @param {number} initialMapScale
 * @param {number} [minShortSidePx=MIN_SHORT_SIDE_PX]
 * @returns {Array<object>}
 */
export function applyMinSizeScales(
  pieces,
  initialMapScale,
  minShortSidePx = MIN_SHORT_SIDE_PX
) {
  const validScale =
    typeof initialMapScale === 'number' &&
    Number.isFinite(initialMapScale) &&
    initialMapScale > 0;
  const validMinPx =
    typeof minShortSidePx === 'number' &&
    Number.isFinite(minShortSidePx) &&
    minShortSidePx > 0;

  for (const piece of pieces) {
    if (!validScale || !validMinPx) {
      piece.minSizeScale = 1;
      continue;
    }
    const shortSide = Math.min(piece.mainBBox.width, piece.mainBBox.height);
    const shortSidePx = shortSide * initialMapScale;
    if (shortSidePx > 0 && shortSidePx < minShortSidePx) {
      piece.minSizeScale = minShortSidePx / shortSidePx;
    } else {
      piece.minSizeScale = 1;
    }
  }

  return pieces;
}

/**
 * Return the pieces belonging to a given tray (0..9), sorted by slotIndex (0..3).
 *
 * @param {Array<object>} pieces
 * @param {number} trayIndex
 * @returns {Array<object>}
 */
export function getTrayPieces(pieces, trayIndex) {
  return pieces
    .filter((piece) => piece.trayIndex === trayIndex)
    .sort((a, b) => a.slotIndex - b.slotIndex);
}

/**
 * Scale a world-space point around `piece.anchor` by `piece.minSizeScale`.
 *
 * @param {number} wx
 * @param {number} wy
 * @param {object} piece
 * @returns {{ x: number, y: number }}
 */
export function scalePointForPiece(wx, wy, piece) {
  const scale = piece.minSizeScale;
  if (scale === 1) {
    return { x: wx, y: wy };
  }
  return {
    x: piece.anchor.x + (wx - piece.anchor.x) * scale,
    y: piece.anchor.y + (wy - piece.anchor.y) * scale,
  };
}
