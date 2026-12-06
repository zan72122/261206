import { computeInitialView, screenToWorld, worldToScreen } from './projection.js';
import { MIN_SHORT_SIDE_PX, applyMinSizeScales, buildGameData } from './pieces.js';
import { MapRenderer } from './mapRenderer.js';
import { GameState } from './gameState.js';
import { TrayView } from './tray.js';
import { InteractionController } from './interaction.js';
import { Celebration } from './celebration.js';

const GEOJSON_URL = './data/world_countries_simplified.geojson';

let ready = false;
let gameState = null;
let mapRenderer = null;
let trayView = null;
let interaction = null;
let celebration = null;

let viewportWidth = window.innerWidth || 1366;
let viewportHeight = window.innerHeight || 1024;
let trayHeight = 164;
let dpr = Math.min(window.devicePixelRatio || 1, 2);

let initialView = { scale: 1, offsetX: 0, offsetY: 0 };
let view = { scale: 1, offsetX: 0, offsetY: 0 };

let renderRafId = null;

const mapCanvas = document.getElementById('map-canvas');
const mapCtx = mapCanvas.getContext('2d');
const celebrationCanvas = document.getElementById('celebration-canvas');
const nameBannerEl = document.getElementById('name-banner');
const nameToggleBtn = document.getElementById('name-toggle-btn');
const trayEl = document.getElementById('piece-tray');

function measureViewport() {
  viewportWidth = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1366);
  viewportHeight = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1024);
  trayHeight = trayView
    ? trayView.getTrayHeight()
    : trayEl.offsetHeight || Math.round(trayEl.getBoundingClientRect().height) || 164;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
}

function sizeCanvases() {
  mapCanvas.width = Math.round(viewportWidth * dpr);
  mapCanvas.height = Math.round(viewportHeight * dpr);
  if (celebration) {
    celebration.resize(viewportWidth, viewportHeight, dpr);
  }
}

function updateNameUI() {
  if (!gameState) {
    return;
  }
  const { text, visible, toggleOn } = gameState.getNameBannerState();
  nameBannerEl.textContent = text;
  nameBannerEl.hidden = !visible;
  nameToggleBtn.setAttribute('aria-pressed', String(toggleOn));
  nameToggleBtn.classList.toggle('is-off', !toggleOn);
}

function renderNow() {
  if (renderRafId !== null) {
    cancelAnimationFrame(renderRafId);
    renderRafId = null;
  }
  if (!ready || !mapRenderer || !gameState || !interaction) {
    return;
  }

  mapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  mapCtx.clearRect(0, 0, viewportWidth, viewportHeight);

  mapRenderer.renderBase(mapCtx, view, viewportWidth, viewportHeight, dpr);

  mapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  mapRenderer.renderPlacedPieces(mapCtx, gameState.getPlacedPieces(), view);
  interaction.renderOverlay(mapCtx, mapRenderer);
}

function requestRender() {
  if (renderRafId === null) {
    renderRafId = requestAnimationFrame(renderNow);
  }
}

function isAtInitialView() {
  return (
    Math.abs(view.scale - initialView.scale) < 1e-4 &&
    Math.abs(view.offsetX - initialView.offsetX) < 1 &&
    Math.abs(view.offsetY - initialView.offsetY) < 1
  );
}

function handleResize() {
  if (!ready || !gameState) {
    return;
  }

  const prevWidth = viewportWidth;
  const prevHeight = viewportHeight;
  const prevTrayHeight = trayHeight;
  const prevInitialView = { ...initialView };
  const wasInitial = isAtInitialView();

  const prevCenterX = prevWidth / 2;
  const prevCenterY = (prevHeight - (gameState.completed ? 0 : prevTrayHeight)) / 2;
  const prevWorldCenter = screenToWorld(prevCenterX, prevCenterY, view);

  measureViewport();
  sizeCanvases();

  const newInitialView = computeInitialView(viewportWidth, viewportHeight, trayHeight);
  initialView = newInitialView;

  // Keep minSizeScale synced to initial full-world fit on viewport resize, never during zoom
  applyMinSizeScales(gameState.pieces, initialView.scale, MIN_SHORT_SIDE_PX);

  if (wasInitial) {
    view = { ...newInitialView };
  } else {
    const zoomRatio = prevInitialView.scale > 0 ? view.scale / prevInitialView.scale : 1;
    const nextScale = newInitialView.scale * zoomRatio;
    const nextCenterX = viewportWidth / 2;
    const nextCenterY = (viewportHeight - (gameState.completed ? 0 : trayHeight)) / 2;
    view = interaction.clampView({
      scale: nextScale,
      offsetX: nextCenterX - prevWorldCenter.x * nextScale,
      offsetY: nextCenterY - prevWorldCenter.y * nextScale,
    });
  }

  trayView.render();
  requestRender();
}

function handlePieceSnapped(pieceId) {
  const result = gameState.placePiece(pieceId);
  if (!result.placed) {
    return;
  }

  trayView.clearAllLifted();
  trayView.render();
  updateNameUI();

  if (result.completed) {
    celebration.start();
  }

  renderNow();
}

function buildStateSnapshot() {
  if (!ready || !gameState) {
    return null;
  }
  const banner = gameState.getNameBannerState();
  return {
    trayIndex: gameState.trayIndex,
    placedIds: Array.from(gameState.placedIds),
    remainingCount: gameState.pieces.length - gameState.placedIds.size,
    currentTrayIds: gameState.getAvailableTrayPieces().map((p) => p.id),
    heldPieceId: gameState.heldPieceId,
    lastNamedPieceId: gameState.lastNamedPieceId,
    nameBannerText: banner.text,
    nameBannerVisible: banner.visible,
    nameToggleOn: banner.toggleOn,
    completed: gameState.completed,
    view: { ...view },
    initialView: { ...initialView },
    viewport: {
      width: viewportWidth,
      height: viewportHeight,
      trayHeight,
      dpr,
    },
    dragState: interaction ? interaction.getDragStateSnapshot() : null,
  };
}

// Expose verification / console hook early so callers can poll isReady()
window.__WORLD_PUZZLE__ = {
  isReady() {
    return ready;
  },

  getState() {
    return buildStateSnapshot();
  },

  getPieces() {
    if (!ready || !gameState) {
      return [];
    }
    return gameState.pieces.map((p) => ({
      id: p.id,
      iso_a3: p.iso_a3,
      order: p.order,
      trayIndex: p.trayIndex,
      slotIndex: p.slotIndex,
      name_ja: p.name_ja,
      name_hiragana: p.name_hiragana,
      anchor: { x: p.anchor.x, y: p.anchor.y },
      mainBBox: { ...p.mainBBox },
      minSizeScale: p.minSizeScale,
      polygonCount: p.polygons.length,
    }));
  },

  getPieceTargetScreenPos(iso) {
    if (!ready || !gameState) {
      return null;
    }
    const piece =
      gameState.getPieceById(iso) ||
      gameState.pieces.find((p) => p.iso_a3 === iso) ||
      null;
    if (!piece) {
      return null;
    }
    const rect = mapCanvas.getBoundingClientRect();
    const pt = worldToScreen(piece.anchor.x, piece.anchor.y, view);
    return {
      x: rect.left + pt.x,
      y: rect.top + pt.y,
    };
  },

  getTraySlotRect(slotIndex) {
    if (!ready || !trayView) {
      return null;
    }
    return trayView.getSlotRect(slotIndex);
  },

  resetView() {
    if (!ready) {
      return null;
    }
    view = { ...initialView };
    renderNow();
    return { ...view };
  },

  placeAllForTest() {
    if (!ready || !gameState) {
      return null;
    }
    interaction.cancelAll();
    gameState.placeAllInOrder();
    trayView.clearAllLifted();
    trayView.render();
    updateNameUI();
    celebration.start();
    renderNow();
    return buildStateSnapshot();
  },

  reset() {
    if (!ready || !gameState) {
      return null;
    }
    interaction.cancelAll();
    celebration.stop();
    gameState.reset();
    view = { ...initialView };
    trayView.clearAllLifted();
    trayView.render();
    updateNameUI();
    renderNow();
    return buildStateSnapshot();
  },
};

async function init() {
  measureViewport();
  celebration = new Celebration(celebrationCanvas);
  sizeCanvases();

  const response = await fetch(GEOJSON_URL);
  if (!response.ok) {
    throw new Error(`Failed to load map data: ${response.status} ${response.statusText}`);
  }
  const geojson = await response.json();

  measureViewport();
  initialView = computeInitialView(viewportWidth, viewportHeight, trayHeight);
  view = { ...initialView };

  const { baseFeatures, japanFeature, pieces } = buildGameData(geojson, initialView.scale);

  mapRenderer = new MapRenderer({ baseFeatures, japanFeature });
  gameState = new GameState(pieces);

  gameState.subscribe(() => {
    updateNameUI();
  });

  trayView = new TrayView({
    trayEl,
    gameState,
    onSlotPointerDown(e, slotIndex, metric) {
      interaction.startTrayDrag(e, slotIndex, metric);
    },
  });

  interaction = new InteractionController({
    mapCanvas,
    gameState,
    trayView,
    getView: () => view,
    getInitialView: () => initialView,
    getViewport: () => ({
      width: viewportWidth,
      height: viewportHeight,
      trayHeight,
      dpr,
    }),
    setView: (nextView) => {
      view = nextView;
    },
    onPieceSnapped: handlePieceSnapped,
    requestRender,
  });

  nameToggleBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });
  nameToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    gameState.toggleNameDisplay();
  });

  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', handleResize);

  // Prevent browser pinch-zoom/context-menu interference on touch devices
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  ready = true;
  updateNameUI();
  trayView.render();
  renderNow();
}

init().catch((err) => {
  console.error('World puzzle initialization failed:', err);
});
