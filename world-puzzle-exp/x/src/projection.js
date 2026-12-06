export const MAX_LAT = 80;
export const MIN_LAT = -80;

const DEG_TO_RAD = Math.PI / 180;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/**
 * Atlantic-centered Web Mercator projection.
 * Keeps longitude strictly in [-180, 180] (no antimeridian unwrapping)
 * and clamps latitude to [MIN_LAT, MAX_LAT] ([-80, 80]).
 * North is negative y so north points up on Canvas 2D.
 *
 * @param {number} lon Longitude in degrees
 * @param {number} lat Latitude in degrees
 * @returns {{ x: number, y: number }}
 */
export function projectPoint(lon, lat) {
  const clampedLon = clamp(lon, -180, 180);
  const clampedLat = clamp(lat, MIN_LAT, MAX_LAT);
  const x = clampedLon * DEG_TO_RAD;
  const latRad = clampedLat * DEG_TO_RAD;
  const y = clampedLat === 0 ? 0 : -Math.log(Math.tan(Math.PI / 4 + latRad / 2));
  return { x, y };
}

const WORLD_MIN_X = -Math.PI;
const WORLD_MAX_X = Math.PI;
const WORLD_MIN_Y = projectPoint(0, MAX_LAT).y;
const WORLD_MAX_Y = projectPoint(0, MIN_LAT).y;
const WORLD_WIDTH = WORLD_MAX_X - WORLD_MIN_X;
const WORLD_HEIGHT = WORLD_MAX_Y - WORLD_MIN_Y;

/**
 * Full projected world bounding box in Mercator world coordinates.
 *
 * @returns {{ minX: number, maxX: number, minY: number, maxY: number, width: number, height: number }}
 */
export function getWorldBounds() {
  return {
    minX: WORLD_MIN_X,
    maxX: WORLD_MAX_X,
    minY: WORLD_MIN_Y,
    maxY: WORLD_MAX_Y,
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
  };
}

function projectRing(ring) {
  const projected = new Array(ring.length);
  for (let i = 0; i < ring.length; i++) {
    const coord = ring[i];
    projected[i] = projectPoint(coord[0], coord[1]);
  }
  return projected;
}

function projectPolygonCoords(polygonCoords) {
  const rings = new Array(polygonCoords.length);
  for (let i = 0; i < polygonCoords.length; i++) {
    rings[i] = projectRing(polygonCoords[i]);
  }
  return rings;
}

/**
 * Projects a GeoJSON Polygon or MultiPolygon geometry into
 * polygons -> rings -> points ({ x, y }) without connecting across ±180°.
 *
 * @param {object} geometry GeoJSON geometry object
 * @returns {Array<Array<Array<{ x: number, y: number }>>>}
 */
export function projectGeometry(geometry) {
  if (!geometry || !geometry.coordinates) {
    return [];
  }
  if (geometry.type === 'Polygon') {
    return [projectPolygonCoords(geometry.coordinates)];
  }
  if (geometry.type === 'MultiPolygon') {
    const polygons = new Array(geometry.coordinates.length);
    for (let i = 0; i < geometry.coordinates.length; i++) {
      polygons[i] = projectPolygonCoords(geometry.coordinates[i]);
    }
    return polygons;
  }
  return [];
}

/**
 * Computes the initial Atlantic-centered view fitting the full projected world
 * inside viewportWidth x (viewportHeight - trayHeight) with clean padding.
 *
 * @param {number} viewportWidth
 * @param {number} viewportHeight
 * @param {number} [trayHeight=0]
 * @returns {{ scale: number, offsetX: number, offsetY: number }}
 */
export function computeInitialView(viewportWidth, viewportHeight, trayHeight = 0) {
  const bounds = getWorldBounds();
  const padX = 20;
  const padTop = 20;
  const padBottom = 14;

  const mapHeight = Math.max(1, viewportHeight - trayHeight);
  const availWidth = Math.max(1, viewportWidth - padX * 2);
  const availHeight = Math.max(1, mapHeight - padTop - padBottom);

  const scale = Math.min(availWidth / bounds.width, availHeight / bounds.height);
  const offsetX = padX + (availWidth - bounds.width * scale) / 2 - bounds.minX * scale;
  const offsetY = padTop + (availHeight - bounds.height * scale) / 2 - bounds.minY * scale;

  return { scale, offsetX, offsetY };
}

/**
 * Converts Mercator world coordinates to screen (CSS pixel) coordinates.
 *
 * @param {number} wx
 * @param {number} wy
 * @param {{ scale: number, offsetX: number, offsetY: number }} view
 * @returns {{ x: number, y: number }}
 */
export function worldToScreen(wx, wy, view) {
  return {
    x: wx * view.scale + view.offsetX,
    y: wy * view.scale + view.offsetY,
  };
}

/**
 * Converts screen (CSS pixel) coordinates to Mercator world coordinates.
 *
 * @param {number} sx
 * @param {number} sy
 * @param {{ scale: number, offsetX: number, offsetY: number }} view
 * @returns {{ x: number, y: number }}
 */
export function screenToWorld(sx, sy, view) {
  return {
    x: (sx - view.offsetX) / view.scale,
    y: (sy - view.offsetY) / view.scale,
  };
}
