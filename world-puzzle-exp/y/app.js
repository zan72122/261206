(() => {
  'use strict';

  // =========================================================================
  // Constants & Configuration
  // =========================================================================
  const GEOJSON_URL = 'data/world_countries_simplified.geojson';
  const MAX_LAT = 80;
  const PATH_SCALE = 1000;
  const MIN_SHORT_EDGE_PX = 24;
  const WAVE_SIZE = 4;
  const TOTAL_TARGETS = 40;

  const COLORS = {
    ocean: '#dce9f2',
    landFill: '#cfd6de',
    landStroke: '#8d98a6',
    pieceFill: '#3fa34d',
    pieceStroke: '#236b2e',
    pieceShadow: 'rgba(15, 23, 42, 0.24)',
    trayPieceShadow: 'rgba(15, 23, 42, 0.14)',
  };

  // =========================================================================
  // Math & Mercator Projection (Atlantic-centered, ±80° clip, NO unwrap)
  // =========================================================================
  const DEG_TO_RAD = Math.PI / 180;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(t) {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  }

  function easeOutCubic(t) {
    const c = clamp(t, 0, 1);
    const inv = 1 - c;
    return 1 - inv * inv * inv;
  }

  function projectLon(lon) {
    return lon * DEG_TO_RAD;
  }

  function projectLat(lat) {
    const clamped = clamp(lat, -MAX_LAT, MAX_LAT);
    const rad = clamped * DEG_TO_RAD;
    return -Math.log(Math.tan(Math.PI / 4 + rad / 2));
  }

  const WORLD_MIN_X = -Math.PI;
  const WORLD_MAX_X = Math.PI;
  const WORLD_MIN_Y = projectLat(MAX_LAT);   // ~ -2.4362
  const WORLD_MAX_Y = projectLat(-MAX_LAT);  // ~ +2.4362
  const INITIAL_FIT_SOUTH_Y = projectLat(-60); // ~ +1.3170

  // =========================================================================
  // Geometry Helpers
  // =========================================================================
  function getFeaturePolygons(geometry) {
    if (!geometry) return [];
    if (geometry.type === 'MultiPolygon') return geometry.coordinates;
    if (geometry.type === 'Polygon') return [geometry.coordinates];
    return [];
  }

  function projectPolygon(rawPoly) {
    const rings = [];
    for (let r = 0; r < rawPoly.length; r++) {
      const rawRing = rawPoly[r];
      const pts = new Array(rawRing.length);
      for (let i = 0; i < rawRing.length; i++) {
        pts[i] = [projectLon(rawRing[i][0]), projectLat(rawRing[i][1])];
      }
      rings.push(pts);
    }
    return rings;
  }

  function computeRingMetrics(ring) {
    let signedArea2 = 0;
    let cx = 0;
    let cy = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % n];
      if (x1 < minX) minX = x1;
      if (x1 > maxX) maxX = x1;
      if (y1 < minY) minY = y1;
      if (y1 > maxY) maxY = y1;

      const cross = x1 * y2 - x2 * y1;
      signedArea2 += cross;
      cx += (x1 + x2) * cross;
      cy += (y1 + y2) * cross;
    }

    const area = Math.abs(signedArea2) * 0.5;
    if (Math.abs(signedArea2) > 1e-12) {
      cx /= 3 * signedArea2;
      cy /= 3 * signedArea2;
    } else {
      cx = (minX + maxX) * 0.5;
      cy = (minY + maxY) * 0.5;
    }

    return {
      area,
      cx,
      cy,
      minX,
      maxX,
      minY,
      maxY,
    };
  }

  function buildPath2D(projectedPolys, originX, originY) {
    const path = new Path2D();
    for (let p = 0; p < projectedPolys.length; p++) {
      const rings = projectedPolys[p];
      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        if (ring.length < 2) continue;
        path.moveTo(
          (ring[0][0] - originX) * PATH_SCALE,
          (ring[0][1] - originY) * PATH_SCALE
        );
        for (let i = 1; i < ring.length; i++) {
          path.lineTo(
            (ring[i][0] - originX) * PATH_SCALE,
            (ring[i][1] - originY) * PATH_SCALE
          );
        }
        path.closePath();
      }
    }
    return path;
  }

  function processBaseFeature(feature) {
    const rawPolys = getFeaturePolygons(feature.geometry);
    const projectedPolys = rawPolys.map(projectPolygon);
    return {
      iso: feature.properties.iso_a3 || '',
      isJapan: Boolean(feature.properties.is_japan),
      isTarget: Boolean(feature.properties.is_target),
      path: buildPath2D(projectedPolys, 0, 0),
    };
  }

  function processTargetPiece(feature) {
    const props = feature.properties;
    const rawPolys = getFeaturePolygons(feature.geometry);
    const projectedPolys = rawPolys.map(projectPolygon);

    // Compute area & centroid for every polygon (outer ring minus holes)
    const polyInfos = projectedPolys.map((rings) => {
      const outer = computeRingMetrics(rings[0]);
      let holeArea = 0;
      for (let h = 1; h < rings.length; h++) {
        holeArea += computeRingMetrics(rings[h]).area;
      }
      const netArea = Math.max(0, outer.area - holeArea);
      return {
        rings,
        area: netArea,
        cx: outer.cx,
        cy: outer.cy,
        bboxCenterX: (outer.minX + outer.maxX) * 0.5,
        bboxCenterY: (outer.minY + outer.maxY) * 0.5,
        minX: outer.minX,
        maxX: outer.maxX,
        minY: outer.minY,
        maxY: outer.maxY,
      };
    });

    // Spec (180° antimeridian): anchor & center are based on the largest-area polygon
    let mainPoly = polyInfos[0];
    for (let i = 1; i < polyInfos.length; i++) {
      if (polyInfos[i].area > mainPoly.area) {
        mainPoly = polyInfos[i];
      }
    }

    const anchorX = mainPoly.cx;
    const anchorY = mainPoly.cy;

    // Separate polygons on the main side vs antimeridian far-side slivers (|dx| > π)
    const nearPolys = [];
    const farPolys = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < polyInfos.length; i++) {
      const info = polyInfos[i];
      if (Math.abs(info.bboxCenterX - anchorX) > Math.PI) {
        farPolys.push(info.rings);
      } else {
        nearPolys.push(info.rings);
        if (info.minX < minX) minX = info.minX;
        if (info.maxX > maxX) maxX = info.maxX;
        if (info.minY < minY) minY = info.minY;
        if (info.maxY > maxY) maxY = info.maxY;
      }
    }

    const nearBbox = {
      minX,
      maxX,
      minY,
      maxY,
      w: Math.max(1e-6, maxX - minX),
      h: Math.max(1e-6, maxY - minY),
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5,
    };

    const nearPath = buildPath2D(nearPolys, anchorX, anchorY);
    const farPath = farPolys.length > 0 ? buildPath2D(farPolys, anchorX, anchorY) : null;

    return {
      order: props.order,
      iso: props.iso_a3,
      nameJa: props.name_ja,
      nameHiragana: props.name_hiragana,
      anchorX,
      anchorY,
      nearBbox,
      nearPath,
      farPath,
      hasFarPolys: farPolys.length > 0,
      mapBoost: 1, // Computed once initialScale is known (Spec 9)
      placed: false,
      inTray: false,
      slotIndex: -1,
    };
  }

  // =========================================================================
  // DOM Elements
  // =========================================================================
  const mapCanvas = document.getElementById('map-canvas');
  const mapCtx = mapCanvas.getContext('2d');
  const confettiCanvas = document.getElementById('confetti-canvas');
  const confettiCtx = confettiCanvas.getContext('2d');
  const nameBannerEl = document.getElementById('name-banner');
  const nameTextEl = document.getElementById('name-text');
  const nameToggleBtn = document.getElementById('name-toggle');
  const trayEl = document.getElementById('tray');
  const slotEls = Array.from(document.querySelectorAll('.tray-slot'));
  const slotCanvases = slotEls.map((el) => el.querySelector('.slot-canvas'));

  // Offscreen cache for static map (ocean + 225 base features + placed pieces)
  const staticMapCanvas = document.createElement('canvas');
  const staticMapCtx = staticMapCanvas.getContext('2d');

  // =========================================================================
  // Application State
  // =========================================================================
  const state = {
    loaded: false,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    width: window.innerWidth,
    height: window.innerHeight,
    baseFeatures: [],
    pieces: [], // sorted by order 1..40
    pieceByOrder: new Map(),

    // Camera (screen = world * scale + pan)
    initialScale: 200,
    minScale: 160,
    maxScale: 2400,
    camera: {
      scale: 200,
      panX: 0,
      panY: 0,
    },
    staticDirty: true,
    renderScheduled: false,

    // Wave / Tray
    currentWave: 0,
    traySlots: [null, null, null, null], // piece or null
    waveAdvancing: false,
    waveTimerId: null,
    completed: false,

    // Name banner (Spec 11)
    nameDisplayEnabled: true,
    currentHiraganaName: '',

    // Active drag
    dragging: null, // { piece, slotIndex, pointerId, startX, startY, pointerX, pointerY, grabOffsetX, grabOffsetY, trayScale, targetT, displayT, slotRect }
    // Active return / snap animations
    animations: [], // { type: 'return'|'snap', piece, slotIndex?, startTime, duration, fromX, fromY, toX, toY, fromScale, toScale, fromFarAlpha, toFarAlpha }

    // Map pan/pinch pointers
    mapPointers: new Map(),
    pinchPrevDist: 0,
    pinchPrevMidX: 0,
    pinchPrevMidY: 0,
    panPrevX: 0,
    panPrevY: 0,

    // Confetti
    confettiParticles: [],
    confettiRunning: false,
    confettiStartTime: 0,
  };

  // =========================================================================
  // Coordinate Transforms & Camera Management
  // =========================================================================
  function worldToScreenX(wx) {
    return wx * state.camera.scale + state.camera.panX;
  }

  function worldToScreenY(wy) {
    return wy * state.camera.scale + state.camera.panY;
  }

  function screenToWorldX(sx) {
    return (sx - state.camera.panX) / state.camera.scale;
  }

  function screenToWorldY(sy) {
    return (sy - state.camera.panY) / state.camera.scale;
  }

  function getTrayTopY() {
    if (state.completed) return state.height;
    const rect = trayEl.getBoundingClientRect();
    return rect.height > 0 ? rect.top : state.height - 168;
  }

  function computeInitialCamera() {
    const w = state.width;
    const h = state.height;
    const trayRect = trayEl.getBoundingClientRect();
    const trayH = trayRect.height > 0 ? trayRect.height : Math.min(178, Math.max(138, h * 0.17));
    const mapH = Math.max(200, h - trayH);

    const sidePad = Math.max(16, w * 0.025);
    const topPad = Math.max(58, h * 0.06);
    const bottomPad = Math.max(14, mapH * 0.025);

    const availW = Math.max(120, w - sidePad * 2);
    const availH = Math.max(120, mapH - topPad - bottomPad);

    const worldW = WORLD_MAX_X - WORLD_MIN_X; // 2π
    const fitWorldH = INITIAL_FIT_SOUTH_Y - WORLD_MIN_Y; // lat +80 to -60

    const scaleX = availW / worldW;
    const scaleY = availH / fitWorldH;
    const initialScale = Math.min(scaleX, scaleY);

    const panX = w * 0.5; // lon = 0 (Atlantic / Europe) centered horizontally
    const midWorldY = (WORLD_MIN_Y + INITIAL_FIT_SOUTH_Y) * 0.5;
    const midScreenY = topPad + availH * 0.5;
    const panY = midScreenY - midWorldY * initialScale;

    return { initialScale, panX, panY };
  }

  function clampCamera() {
    const cam = state.camera;
    cam.scale = clamp(cam.scale, state.minScale, state.maxScale);

    const trayTop = getTrayTopY();
    const mapCenterX = state.width * 0.5;
    const mapCenterY = trayTop * 0.5;

    // Keep the world box overlapping the center of the visible map area
    const marginX = state.width * 0.35;
    const marginY = trayTop * 0.35;

    const minPanX = marginX - WORLD_MAX_X * cam.scale;
    const maxPanX = state.width - marginX - WORLD_MIN_X * cam.scale;
    const minPanY = marginY - WORLD_MAX_Y * cam.scale;
    const maxPanY = trayTop - marginY - WORLD_MIN_Y * cam.scale;

    if (minPanX <= maxPanX) {
      cam.panX = clamp(cam.panX, minPanX, maxPanX);
    } else {
      cam.panX = mapCenterX;
    }

    if (minPanY <= maxPanY) {
      cam.panY = clamp(cam.panY, minPanY, maxPanY);
    } else {
      cam.panY = mapCenterY - ((WORLD_MIN_Y + WORLD_MAX_Y) * 0.5) * cam.scale;
    }
  }

  function computeSmallCountryBoosts() {
    // Spec 9: At initial full-world view, ensure short bounding-box edge is >= 24px
    // around each country's centroid. Boost is fixed per country and scales with zoom.
    for (let i = 0; i < state.pieces.length; i++) {
      const piece = state.pieces[i];
      const wInit = piece.nearBbox.w * state.initialScale;
      const hInit = piece.nearBbox.h * state.initialScale;
      const shortEdge = Math.min(wInit, hInit);
      if (shortEdge < MIN_SHORT_EDGE_PX) {
        piece.mapBoost = MIN_SHORT_EDGE_PX / shortEdge;
      } else {
        piece.mapBoost = 1;
      }
    }
  }

  // Target screen center of piece.nearBbox when placed on the map (accounting for mapBoost)
  function getPieceTargetVisualCenter(piece) {
    const ax = worldToScreenX(piece.anchorX);
    const ay = worldToScreenY(piece.anchorY);
    const s = state.camera.scale * piece.mapBoost;
    return {
      x: ax + (piece.nearBbox.cx - piece.anchorX) * s,
      y: ay + (piece.nearBbox.cy - piece.anchorY) * s,
    };
  }

  function getPieceSnapRadii(piece) {
    const s = state.camera.scale * piece.mapBoost;
    const w = piece.nearBbox.w * s;
    const h = piece.nearBbox.h * s;
    const zoomRatio = Math.max(1, state.camera.scale / state.initialScale);
    const maxR = Math.min(42 * zoomRatio, 84);
    const rx = clamp(w * 0.28, 13.5, maxR);
    const ry = clamp(h * 0.28, 13.5, maxR);
    return { rx, ry };
  }

  function isWithinSnapZone(piece, visualCenterX, visualCenterY) {
    const target = getPieceTargetVisualCenter(piece);
    const { rx, ry } = getPieceSnapRadii(piece);
    const dx = visualCenterX - target.x;
    const dy = visualCenterY - target.y;
    const normDistSq = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
    return normDistSq <= 1;
  }

  // =========================================================================
  // Tray Geometry & Rendering (Uniform Reference Size — Spec 8)
  // =========================================================================
  function getSlotTrayScale(piece, slotIndex) {
    const slotEl = slotEls[slotIndex];
    const rect = slotEl.getBoundingClientRect();
    const padX = Math.max(16, rect.width * 0.12);
    const padY = Math.max(14, rect.height * 0.14);
    const boxW = Math.max(40, rect.width - padX * 2);
    const boxH = Math.max(40, rect.height - padY * 2);
    return Math.min(boxW / piece.nearBbox.w, boxH / piece.nearBbox.h);
  }

  function getSlotCenter(slotIndex) {
    const rect = slotEls[slotIndex].getBoundingClientRect();
    return {
      x: rect.left + rect.width * 0.5,
      y: rect.top + rect.height * 0.5,
      rect,
    };
  }

  function renderTraySlot(slotIndex) {
    const slotEl = slotEls[slotIndex];
    const canvas = slotCanvases[slotIndex];
    const piece = state.traySlots[slotIndex];

    const isBeingDragged = Boolean(state.dragging && state.dragging.slotIndex === slotIndex);
    const isReturning = state.animations.some(
      (a) => a.type === 'return' && a.slotIndex === slotIndex
    );

    slotEl.classList.toggle('is-empty', !piece);
    slotEl.classList.toggle('is-dragging', isBeingDragged || isReturning);

    const rect = slotEl.getBoundingClientRect();
    const dpr = state.dpr;
    const cw = Math.max(1, Math.round(rect.width * dpr));
    const ch = Math.max(1, Math.round(rect.height * dpr));

    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    if (!piece || isBeingDragged || isReturning) {
      return;
    }

    const trayScale = getSlotTrayScale(piece, slotIndex);
    const cx = rect.width * 0.5;
    const cy = rect.height * 0.5;
    const drawAnchorX = cx + (piece.anchorX - piece.nearBbox.cx) * trayScale;
    const drawAnchorY = cy + (piece.anchorY - piece.nearBbox.cy) * trayScale;

    ctx.save();
    ctx.setTransform(
      dpr * (trayScale / PATH_SCALE),
      0,
      0,
      dpr * (trayScale / PATH_SCALE),
      dpr * drawAnchorX,
      dpr * drawAnchorY
    );

    ctx.shadowColor = COLORS.trayPieceShadow;
    ctx.shadowBlur = 5 * dpr;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2 * dpr;

    ctx.fillStyle = COLORS.pieceFill;
    ctx.fill(piece.nearPath, 'evenodd');

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = COLORS.pieceStroke;
    ctx.lineWidth = (1.35 * PATH_SCALE) / trayScale;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(piece.nearPath);
    ctx.restore();
  }

  function renderAllTraySlots() {
    for (let i = 0; i < WAVE_SIZE; i++) {
      renderTraySlot(i);
    }
  }

  function loadWave(waveIndex, animateEnter) {
    if (state.waveTimerId !== null) {
      clearTimeout(state.waveTimerId);
      state.waveTimerId = null;
    }
    state.currentWave = waveIndex;
    state.waveAdvancing = false;
    const startIdx = waveIndex * WAVE_SIZE;

    for (let i = 0; i < WAVE_SIZE; i++) {
      const piece = state.pieces[startIdx + i] || null;
      if (piece && !piece.placed) {
        piece.inTray = true;
        piece.slotIndex = i;
        state.traySlots[i] = piece;
      } else {
        state.traySlots[i] = null;
      }

      const slotEl = slotEls[i];
      slotEl.classList.remove('is-entering');
      if (animateEnter && state.traySlots[i]) {
        // Trigger reflow for entry animation
        void slotEl.offsetWidth;
        slotEl.classList.add('is-entering');
      }
    }

    renderAllTraySlots();
  }

  // =========================================================================
  // Name Banner (Spec 11)
  // =========================================================================
  function updateNameBannerUI() {
    nameToggleBtn.setAttribute('aria-pressed', String(state.nameDisplayEnabled));
    nameTextEl.textContent = state.currentHiraganaName;

    const isEmpty = !state.currentHiraganaName;
    nameBannerEl.classList.toggle('is-empty', isEmpty);
    nameBannerEl.classList.toggle('is-hidden', !state.nameDisplayEnabled);
  }

  function setDisplayedCountryName(hiraganaName) {
    state.currentHiraganaName = hiraganaName;
    updateNameBannerUI();
  }

  nameToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.nameDisplayEnabled = !state.nameDisplayEnabled;
    updateNameBannerUI();
  });

  // =========================================================================
  // Map Rendering (Static Offscreen Cache + Live Drag/Anim Layer)
  // =========================================================================
  function drawPiecePath(ctx, piece, visualCenterX, visualCenterY, scale, farAlpha, withShadow) {
    const dpr = state.dpr;
    const drawAnchorX = visualCenterX + (piece.anchorX - piece.nearBbox.cx) * scale;
    const drawAnchorY = visualCenterY + (piece.anchorY - piece.nearBbox.cy) * scale;
    const txScale = scale / PATH_SCALE;
    const lineW = (1.2 * PATH_SCALE) / scale;

    ctx.save();
    ctx.setTransform(
      dpr * txScale,
      0,
      0,
      dpr * txScale,
      dpr * drawAnchorX,
      dpr * drawAnchorY
    );

    if (withShadow) {
      ctx.shadowColor = COLORS.pieceShadow;
      ctx.shadowBlur = 12 * dpr;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 5 * dpr;
    }

    ctx.fillStyle = COLORS.pieceFill;
    ctx.fill(piece.nearPath, 'evenodd');

    if (withShadow) {
      ctx.shadowColor = 'transparent';
    }

    ctx.strokeStyle = COLORS.pieceStroke;
    ctx.lineWidth = lineW;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(piece.nearPath);

    // Antimeridian far-side polygons (e.g., RUS Chukotka, USA Aleutians, NZL Chatham)
    if (piece.farPath && farAlpha > 0.01) {
      ctx.globalAlpha = farAlpha;
      ctx.fillStyle = COLORS.pieceFill;
      ctx.fill(piece.farPath, 'evenodd');
      ctx.strokeStyle = COLORS.pieceStroke;
      ctx.lineWidth = lineW;
      ctx.stroke(piece.farPath);
    }

    ctx.restore();
  }

  function rebuildStaticMapCache() {
    const dpr = state.dpr;
    const cw = Math.max(1, Math.round(state.width * dpr));
    const ch = Math.max(1, Math.round(state.height * dpr));

    if (staticMapCanvas.width !== cw || staticMapCanvas.height !== ch) {
      staticMapCanvas.width = cw;
      staticMapCanvas.height = ch;
    }

    const ctx = staticMapCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.ocean;
    ctx.fillRect(0, 0, cw, ch);

    // Draw all 225 base features (including Japan and unplaced targets) in gray
    const cam = state.camera;
    const txScale = cam.scale / PATH_SCALE;
    ctx.save();
    ctx.setTransform(
      dpr * txScale,
      0,
      0,
      dpr * txScale,
      dpr * cam.panX,
      dpr * cam.panY
    );

    ctx.fillStyle = COLORS.landFill;
    ctx.strokeStyle = COLORS.landStroke;
    ctx.lineWidth = (0.9 * PATH_SCALE) / cam.scale;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (let i = 0; i < state.baseFeatures.length; i++) {
      const feat = state.baseFeatures[i];
      ctx.fill(feat.path, 'evenodd');
      ctx.stroke(feat.path);
    }
    ctx.restore();

    // Draw placed target pieces on top of the base map (unboosted first, then small boosted countries on top)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < state.pieces.length; i++) {
        const piece = state.pieces[i];
        if (!piece.placed) continue;
        const isBoosted = piece.mapBoost > 1.001;
        if ((pass === 0 && isBoosted) || (pass === 1 && !isBoosted)) continue;

        const targetCenter = getPieceTargetVisualCenter(piece);
        const pieceScale = cam.scale * piece.mapBoost;
        drawPiecePath(ctx, piece, targetCenter.x, targetCenter.y, pieceScale, 1, false);
      }
    }

    state.staticDirty = false;
  }

  function getDragTransitionTargetT(drag) {
    const trayTop = getTrayTopY();
    const startY = Math.max(drag.startY, trayTop + 20);
    const fullMapY = trayTop - 16;
    const span = Math.max(60, startY - fullMapY);
    const rawT = clamp((startY - drag.pointerY) / span, 0, 1);
    return smoothstep(rawT);
  }

  function renderFrame(now) {
    state.renderScheduled = false;

    const dpr = state.dpr;
    const cw = Math.max(1, Math.round(state.width * dpr));
    const ch = Math.max(1, Math.round(state.height * dpr));
    if (mapCanvas.width !== cw || mapCanvas.height !== ch) {
      mapCanvas.width = cw;
      mapCanvas.height = ch;
      state.staticDirty = true;
    }

    if (state.staticDirty) {
      rebuildStaticMapCache();
    }

    // 1. Blit static map cache
    mapCtx.setTransform(1, 0, 0, 1, 0, 0);
    mapCtx.drawImage(staticMapCanvas, 0, 0);

    let needsMoreFrames = false;

    // 2. Process active return / snap animations
    if (state.animations.length > 0) {
      const remaining = [];
      const finished = [];
      for (let i = 0; i < state.animations.length; i++) {
        const anim = state.animations[i];
        const elapsed = now - anim.startTime;
        const rawP = clamp(elapsed / anim.duration, 0, 1);
        const eased = easeOutCubic(rawP);

        const curX = lerp(anim.fromX, anim.toX, eased);
        const curY = lerp(anim.fromY, anim.toY, eased);
        const curScale = anim.fromScale * Math.pow(anim.toScale / anim.fromScale, eased);
        const curFarAlpha = lerp(anim.fromFarAlpha, anim.toFarAlpha, eased);

        drawPiecePath(
          mapCtx,
          anim.piece,
          curX,
          curY,
          curScale,
          curFarAlpha,
          anim.type === 'return'
        );

        if (rawP < 1) {
          remaining.push(anim);
          needsMoreFrames = true;
        } else {
          finished.push(anim);
        }
      }
      // Update state.animations BEFORE finalizing so wave advancement sees accurate pending snaps
      state.animations = remaining;

      for (let i = 0; i < finished.length; i++) {
        const anim = finished[i];
        if (anim.type === 'snap') {
          finalizePiecePlacement(anim.piece);
        } else if (anim.type === 'return') {
          anim.piece.inTray = true;
          renderTraySlot(anim.slotIndex);
        }
      }

      if (state.staticDirty) {
        // Re-blit immediately if a snap just finalized on this frame
        rebuildStaticMapCache();
        mapCtx.setTransform(1, 0, 0, 1, 0, 0);
        mapCtx.drawImage(staticMapCanvas, 0, 0);
        for (let i = 0; i < state.animations.length; i++) {
          const anim = state.animations[i];
          const rawP = clamp((now - anim.startTime) / anim.duration, 0, 1);
          const eased = easeOutCubic(rawP);
          drawPiecePath(
            mapCtx,
            anim.piece,
            lerp(anim.fromX, anim.toX, eased),
            lerp(anim.fromY, anim.toY, eased),
            anim.fromScale * Math.pow(anim.toScale / anim.fromScale, eased),
            lerp(anim.fromFarAlpha, anim.toFarAlpha, eased),
            anim.type === 'return'
          );
        }
      }
    }

    // 3. Draw actively dragged piece with smooth log-space scale transition (Spec 8)
    if (state.dragging) {
      const drag = state.dragging;
      drag.targetT = getDragTransitionTargetT(drag);
      const diff = drag.targetT - drag.displayT;
      if (Math.abs(diff) > 0.004) {
        drag.displayT += diff * 0.34;
        needsMoreFrames = true;
      } else {
        drag.displayT = drag.targetT;
      }

      const t = drag.displayT;
      const mapTargetScale = state.camera.scale * drag.piece.mapBoost;
      const curScale = drag.trayScale * Math.pow(mapTargetScale / drag.trayScale, t);
      const visualX = drag.pointerX - drag.grabOffsetX * (1 - t);
      const visualY = drag.pointerY - drag.grabOffsetY * (1 - t);
      const farAlpha = clamp((t - 0.5) * 2, 0, 1);

      drawPiecePath(mapCtx, drag.piece, visualX, visualY, curScale, farAlpha, true);
    }

    if (needsMoreFrames) {
      requestRender();
    }
  }

  function requestRender() {
    if (!state.renderScheduled) {
      state.renderScheduled = true;
      requestAnimationFrame(renderFrame);
    }
  }

  // =========================================================================
  // Piece Placement, Wave Progression & Celebration
  // =========================================================================
  function finalizePiecePlacement(piece) {
    if (piece.placed) return;
    piece.placed = true;
    piece.inTray = false;
    if (piece.slotIndex >= 0 && state.traySlots[piece.slotIndex] === piece) {
      state.traySlots[piece.slotIndex] = null;
      renderTraySlot(piece.slotIndex);
    }
    piece.slotIndex = -1;
    state.staticDirty = true;
    requestRender();

    // Check if all 4 pieces in current tray wave are placed
    const remainingInTray = state.traySlots.some((p) => p !== null);
    const hasPendingSnap = state.animations.some((a) => a.type === 'snap');
    if (!remainingInTray && !hasPendingSnap && !state.waveAdvancing) {
      const placedCount = state.pieces.filter((p) => p.placed).length;
      if (placedCount >= state.pieces.length) {
        triggerCompletion();
      } else {
        state.waveAdvancing = true;
        const nextWave = state.currentWave + 1;
        state.waveTimerId = setTimeout(() => {
          state.waveTimerId = null;
          if (!state.completed) {
            loadWave(nextWave, true);
          }
        }, 240);
      }
    }
  }

  function triggerCompletion() {
    if (state.completed) return;
    state.completed = true;
    trayEl.classList.add('is-completed');
    startConfetti();
  }

  // =========================================================================
  // Text-Free, Sound-Free Confetti Celebration (Spec 14 & 15)
  // =========================================================================
  const CONFETTI_COLORS = [
    '#3fa34d',
    '#f59e0b',
    '#3b82f6',
    '#ef4444',
    '#ec4899',
    '#8b5cf6',
    '#14b8a6',
    '#facc15',
  ];

  function startConfetti() {
    const dpr = state.dpr;
    confettiCanvas.width = Math.max(1, Math.round(state.width * dpr));
    confettiCanvas.height = Math.max(1, Math.round(state.height * dpr));

    const particles = [];
    const count = 170;
    for (let i = 0; i < count; i++) {
      const fromLeft = i % 3 === 0;
      const fromRight = i % 3 === 1;
      let x;
      let vx;
      let y;
      let vy;
      if (fromLeft) {
        x = state.width * (0.05 + Math.random() * 0.25);
        y = -20 - Math.random() * 260;
        vx = 1.2 + Math.random() * 2.5;
        vy = 2.2 + Math.random() * 3.2;
      } else if (fromRight) {
        x = state.width * (0.7 + Math.random() * 0.25);
        y = -20 - Math.random() * 260;
        vx = -(1.2 + Math.random() * 2.5);
        vy = 2.2 + Math.random() * 3.2;
      } else {
        x = Math.random() * state.width;
        y = -20 - Math.random() * 340;
        vx = (Math.random() - 0.5) * 2.4;
        vy = 2.0 + Math.random() * 3.5;
      }

      particles.push({
        x,
        y,
        vx,
        vy,
        w: 8 + Math.random() * 8,
        h: 5 + Math.random() * 6,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        shape: i % 4 === 0 ? 'circle' : 'rect',
        angle: Math.random() * Math.PI * 2,
        vAngle: (Math.random() - 0.5) * 0.16,
        tilt: Math.random() * Math.PI * 2,
        vTilt: 0.06 + Math.random() * 0.1,
        swayAmp: 0.4 + Math.random() * 1.1,
        swayFreq: 0.02 + Math.random() * 0.03,
        phase: Math.random() * Math.PI * 2,
      });
    }

    state.confettiParticles = particles;
    state.confettiRunning = true;
    state.confettiStartTime = performance.now();
    requestAnimationFrame(stepConfetti);
  }

  function stepConfetti(now) {
    if (!state.confettiRunning) return;

    const elapsed = now - state.confettiStartTime;
    const dpr = state.dpr;
    const ctx = confettiCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, state.width, state.height);

    const fadeAlpha = elapsed > 5200 ? clamp(1 - (elapsed - 5200) / 1400, 0, 1) : 1;
    let alive = 0;

    for (let i = 0; i < state.confettiParticles.length; i++) {
      const p = state.confettiParticles[i];
      p.phase += p.swayFreq;
      p.x += p.vx + Math.sin(p.phase) * p.swayAmp;
      p.y += p.vy;
      p.vy = Math.min(p.vy + 0.035, 5.2);
      p.vx *= 0.992;
      p.angle += p.vAngle;
      p.tilt += p.vTilt;

      if (p.y < state.height + 40 && fadeAlpha > 0) {
        alive++;
        ctx.save();
        ctx.globalAlpha = fadeAlpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.scale(1, Math.max(0.2, Math.abs(Math.cos(p.tilt))));
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.w * 0.4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
        }
        ctx.restore();
      }
    }

    if (alive > 0 && elapsed < 7000) {
      requestAnimationFrame(stepConfetti);
    } else {
      state.confettiRunning = false;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }
  }

  // =========================================================================
  // Piece Dragging Interaction (Spec 5, 8, 11, 12, 13)
  // =========================================================================
  function startPieceDrag(slotIndex, e) {
    if (!state.loaded || state.dragging || state.waveAdvancing) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const piece = state.traySlots[slotIndex];
    if (!piece || piece.placed) return;

    // Ignore if this slot is currently animating a return
    if (state.animations.some((a) => a.type === 'return' && a.slotIndex === slotIndex)) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    // Clear any in-progress map pan/pinch pointers so map stays locked (Spec 12)
    state.mapPointers.clear();
    mapCanvas.classList.remove('is-panning');
    mapCanvas.classList.add('is-dragging-piece');

    // Spec 11: Show hiragana country name immediately on grab
    setDisplayedCountryName(piece.nameHiragana);

    const slotInfo = getSlotCenter(slotIndex);
    const trayScale = getSlotTrayScale(piece, slotIndex);

    state.dragging = {
      piece,
      slotIndex,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      pointerX: e.clientX,
      pointerY: e.clientY,
      grabOffsetX: e.clientX - slotInfo.x,
      grabOffsetY: e.clientY - slotInfo.y,
      trayScale,
      targetT: 0,
      displayT: 0,
    };

    renderTraySlot(slotIndex);
    requestRender();
  }

  function movePieceDrag(e) {
    if (!state.dragging || e.pointerId !== state.dragging.pointerId) return;
    e.preventDefault();
    state.dragging.pointerX = e.clientX;
    state.dragging.pointerY = e.clientY;
    requestRender();
  }

  function endPieceDrag(e) {
    if (!state.dragging || e.pointerId !== state.dragging.pointerId) return;
    e.preventDefault();

    const drag = state.dragging;
    drag.pointerX = e.clientX;
    drag.pointerY = e.clientY;

    const piece = drag.piece;
    const slotIndex = drag.slotIndex;
    const trayTop = getTrayTopY();
    const targetT = getDragTransitionTargetT(drag);
    const tForDraw = drag.displayT;
    const mapTargetScale = state.camera.scale * piece.mapBoost;
    const curScale = drag.trayScale * Math.pow(mapTargetScale / drag.trayScale, tForDraw);
    const curVisualX = drag.pointerX - drag.grabOffsetX * (1 - tForDraw);
    const curVisualY = drag.pointerY - drag.grabOffsetY * (1 - tForDraw);
    const curFarAlpha = clamp((tForDraw - 0.5) * 2, 0, 1);

    // Evaluate snap using targetT (handles fast flicks / synthetic single-move drags cleanly)
    const evalVisualX = drag.pointerX - drag.grabOffsetX * (1 - targetT);
    const evalVisualY = drag.pointerY - drag.grabOffsetY * (1 - targetT);

    state.dragging = null;
    mapCanvas.classList.remove('is-dragging-piece');

    // Never auto-place on tap or drop inside the tray (Spec 5 & 13)
    const releasedOnMap = drag.pointerY < trayTop;
    const snapped = releasedOnMap && isWithinSnapZone(piece, evalVisualX, evalVisualY);

    if (snapped) {
      const targetCenter = getPieceTargetVisualCenter(piece);
      state.traySlots[slotIndex] = null;
      piece.inTray = false;
      renderTraySlot(slotIndex);

      state.animations.push({
        type: 'snap',
        piece,
        slotIndex,
        startTime: performance.now(),
        duration: 110,
        fromX: curVisualX,
        fromY: curVisualY,
        toX: targetCenter.x,
        toY: targetCenter.y,
        fromScale: curScale,
        toScale: mapTargetScale,
        fromFarAlpha: curFarAlpha,
        toFarAlpha: 1,
      });
      requestRender();
    } else {
      const slotInfo = getSlotCenter(slotIndex);
      const dist = Math.hypot(curVisualX - slotInfo.x, curVisualY - slotInfo.y);
      if (dist < 4 && Math.abs(curScale - drag.trayScale) < 1) {
        // Immediate settle on tap in tray
        renderTraySlot(slotIndex);
        requestRender();
      } else {
        state.animations.push({
          type: 'return',
          piece,
          slotIndex,
          startTime: performance.now(),
          duration: 210,
          fromX: curVisualX,
          fromY: curVisualY,
          toX: slotInfo.x,
          toY: slotInfo.y,
          fromScale: curScale,
          toScale: drag.trayScale,
          fromFarAlpha: curFarAlpha,
          toFarAlpha: 0,
        });
        requestRender();
      }
    }
  }

  slotEls.forEach((slotEl, index) => {
    slotEl.addEventListener('pointerdown', (e) => startPieceDrag(index, e));
  });

  window.addEventListener('pointermove', movePieceDrag, { passive: false });
  window.addEventListener('pointerup', endPieceDrag, { passive: false });
  window.addEventListener('pointercancel', endPieceDrag, { passive: false });

  // =========================================================================
  // Map Pan & Zoom Interaction (Spec 12)
  // =========================================================================
  function getActivePointersArray() {
    return Array.from(state.mapPointers.values());
  }

  function resetPanOrPinchBaseline() {
    const pts = getActivePointersArray();
    if (pts.length === 1) {
      state.panPrevX = pts[0].x;
      state.panPrevY = pts[0].y;
    } else if (pts.length >= 2) {
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      state.pinchPrevDist = Math.hypot(dx, dy);
      state.pinchPrevMidX = (pts[0].x + pts[1].x) * 0.5;
      state.pinchPrevMidY = (pts[0].y + pts[1].y) * 0.5;
    }
  }

  function zoomAroundPoint(screenX, screenY, zoomFactor) {
    const worldX = screenToWorldX(screenX);
    const worldY = screenToWorldY(screenY);

    state.camera.scale = clamp(
      state.camera.scale * zoomFactor,
      state.minScale,
      state.maxScale
    );
    state.camera.panX = screenX - worldX * state.camera.scale;
    state.camera.panY = screenY - worldY * state.camera.scale;
    clampCamera();
    state.staticDirty = true;
    requestRender();
  }

  mapCanvas.addEventListener('pointerdown', (e) => {
    // Spec 12: Map does not move while dragging a piece
    if (state.dragging) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.preventDefault();
    state.mapPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    resetPanOrPinchBaseline();
    mapCanvas.classList.add('is-panning');
  });

  window.addEventListener(
    'pointermove',
    (e) => {
      if (state.dragging) return;
      if (!state.mapPointers.has(e.pointerId)) return;

      e.preventDefault();
      state.mapPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pts = getActivePointersArray();

      if (pts.length === 1) {
        const dx = pts[0].x - state.panPrevX;
        const dy = pts[0].y - state.panPrevY;
        state.panPrevX = pts[0].x;
        state.panPrevY = pts[0].y;

        state.camera.panX += dx;
        state.camera.panY += dy;
        clampCamera();
        state.staticDirty = true;
        requestRender();
      } else if (pts.length >= 2) {
        const dx = pts[1].x - pts[0].x;
        const dy = pts[1].y - pts[0].y;
        const dist = Math.hypot(dx, dy);
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;

        if (state.pinchPrevDist > 10 && dist > 10) {
          const factor = dist / state.pinchPrevDist;
          const worldMidX = screenToWorldX(state.pinchPrevMidX);
          const worldMidY = screenToWorldY(state.pinchPrevMidY);

          state.camera.scale = clamp(
            state.camera.scale * factor,
            state.minScale,
            state.maxScale
          );
          state.camera.panX = midX - worldMidX * state.camera.scale;
          state.camera.panY = midY - worldMidY * state.camera.scale;
          clampCamera();
          state.staticDirty = true;
          requestRender();
        }

        state.pinchPrevDist = dist;
        state.pinchPrevMidX = midX;
        state.pinchPrevMidY = midY;
      }
    },
    { passive: false }
  );

  function releaseMapPointer(e) {
    if (!state.mapPointers.has(e.pointerId)) return;
    state.mapPointers.delete(e.pointerId);
    if (state.mapPointers.size === 0) {
      mapCanvas.classList.remove('is-panning');
    } else {
      resetPanOrPinchBaseline();
    }
  }

  window.addEventListener('pointerup', releaseMapPointer);
  window.addEventListener('pointercancel', releaseMapPointer);

  mapCanvas.addEventListener(
    'wheel',
    (e) => {
      if (state.dragging) return;
      e.preventDefault();
      const delta = clamp(-e.deltaY, -180, 180);
      const zoomFactor = Math.exp(delta * 0.0024);
      zoomAroundPoint(e.clientX, e.clientY, zoomFactor);
    },
    { passive: false }
  );

  // Prevent Safari gesturezoom / contextmenu interference
  window.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  // =========================================================================
  // Resize Handling
  // =========================================================================
  function handleResize(resetView) {
    const prevInitialScale = state.initialScale;
    const prevWidth = state.width;
    const prevHeight = state.height;

    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.width = window.innerWidth;
    state.height = window.innerHeight;

    const initCam = computeInitialCamera();
    state.initialScale = initCam.initialScale;
    state.minScale = initCam.initialScale * 0.85;
    state.maxScale = initCam.initialScale * 12;

    if (resetView) {
      state.camera.scale = initCam.initialScale;
      state.camera.panX = initCam.panX;
      state.camera.panY = initCam.panY;
      computeSmallCountryBoosts();
    } else if (prevInitialScale > 0) {
      // Preserve relative center and zoom ratio on viewport resize
      const centerWorldX = (prevWidth * 0.5 - state.camera.panX) / state.camera.scale;
      const centerWorldY = (prevHeight * 0.5 - state.camera.panY) / state.camera.scale;
      const zoomRatio = state.camera.scale / prevInitialScale;
      state.camera.scale = state.initialScale * zoomRatio;
      state.camera.panX = state.width * 0.5 - centerWorldX * state.camera.scale;
      state.camera.panY = state.height * 0.5 - centerWorldY * state.camera.scale;
      clampCamera();
    }

    state.staticDirty = true;
    renderAllTraySlots();
    requestRender();
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => handleResize(false), 60);
  });

  // =========================================================================
  // Reset & Console Verification API (window.__WORLD_PUZZLE__)
  // =========================================================================
  function resetGame() {
    if (state.waveTimerId !== null) {
      clearTimeout(state.waveTimerId);
      state.waveTimerId = null;
    }
    state.dragging = null;
    state.animations = [];
    state.completed = false;
    state.waveAdvancing = false;
    state.confettiRunning = false;
    state.confettiParticles = [];
    confettiCtx.setTransform(1, 0, 0, 1, 0, 0);
    confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);

    trayEl.classList.remove('is-completed');
    state.currentHiraganaName = '';
    state.nameDisplayEnabled = true;
    updateNameBannerUI();

    for (let i = 0; i < state.pieces.length; i++) {
      state.pieces[i].placed = false;
      state.pieces[i].inTray = false;
      state.pieces[i].slotIndex = -1;
    }

    handleResize(true);
    loadWave(0, false);
  }

  function getPieceDebugInfo(order) {
    const piece = state.pieceByOrder.get(order);
    if (!piece) return null;
    const targetCenter = getPieceTargetVisualCenter(piece);
    const snapRadii = getPieceSnapRadii(piece);
    const trayCenter = piece.slotIndex >= 0 ? getSlotCenter(piece.slotIndex) : null;
    const trayScale = piece.slotIndex >= 0 ? getSlotTrayScale(piece, piece.slotIndex) : null;
    const boostedShortPxAtInitial =
      Math.min(piece.nearBbox.w, piece.nearBbox.h) * piece.mapBoost * state.initialScale;

    return {
      order: piece.order,
      iso: piece.iso,
      nameJa: piece.nameJa,
      nameHiragana: piece.nameHiragana,
      placed: piece.placed,
      inTray: piece.inTray,
      slotIndex: piece.slotIndex,
      hasFarPolys: piece.hasFarPolys,
      mapBoost: piece.mapBoost,
      boostedShortPxAtInitial,
      trayScreenCenter: trayCenter ? { x: trayCenter.x, y: trayCenter.y } : null,
      targetScreenCenter: targetCenter,
      snapRadiiPx: snapRadii,
      trayScale,
      mapTargetScale: state.camera.scale * piece.mapBoost,
    };
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function dispatchSyntheticDrag(slotIndex, targetX, targetY, steps = 6, stepDelayMs = 16) {
    const slotEl = slotEls[slotIndex];
    const start = getSlotCenter(slotIndex);
    const pid = 900 + slotIndex;

    slotEl.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: pid,
        pointerType: 'touch',
        isPrimary: true,
        button: 0,
        clientX: start.x,
        clientY: start.y,
      })
    );

    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          pointerId: pid,
          pointerType: 'touch',
          isPrimary: true,
          button: 0,
          clientX: lerp(start.x, targetX, f),
          clientY: lerp(start.y, targetY, f),
        })
      );
      if (stepDelayMs > 0) await sleep(stepDelayMs);
    }

    window.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        pointerId: pid,
        pointerType: 'touch',
        isPrimary: true,
        button: 0,
        clientX: targetX,
        clientY: targetY,
      })
    );
  }

  async function testDropPiece(order, offsetX = 0, offsetY = 0) {
    const piece = state.pieceByOrder.get(order);
    if (!piece || piece.slotIndex < 0) {
      return { ok: false, reason: 'piece not currently in tray' };
    }
    const target = getPieceTargetVisualCenter(piece);
    await dispatchSyntheticDrag(piece.slotIndex, target.x + offsetX, target.y + offsetY, 5, 10);
    await sleep(260);
    return {
      ok: true,
      order,
      iso: piece.iso,
      placed: piece.placed,
      inTray: piece.inTray,
      displayedName: state.currentHiraganaName,
    };
  }

  async function testPlaceAll(options = {}) {
    const stepDelayMs = options.stepDelayMs ?? 4;
    const settleDelayMs = options.settleDelayMs ?? 150;
    const waveDelayMs = options.waveDelayMs ?? 290;

    if (options.reset !== false) {
      resetGame();
      await sleep(50);
    }

    const results = [];
    const failures = [];

    for (let wave = 0; wave < Math.ceil(state.pieces.length / WAVE_SIZE); wave++) {
      // Wait for wave to populate
      for (let wait = 0; wait < 20; wait++) {
        if (state.currentWave === wave && state.traySlots.some((p) => p !== null)) break;
        await sleep(30);
      }

      for (let slot = 0; slot < WAVE_SIZE; slot++) {
        const piece = state.traySlots[slot];
        if (!piece) continue;

        const expectedName = piece.nameHiragana;
        const target = getPieceTargetVisualCenter(piece);

        await dispatchSyntheticDrag(slot, target.x, target.y, 4, stepDelayMs);
        const nameAfterGrab = state.currentHiraganaName;

        // Wait for snap animation (110ms) to finish
        await sleep(settleDelayMs);

        const ok = piece.placed && nameAfterGrab === expectedName;
        const entry = {
          order: piece.order,
          iso: piece.iso,
          nameJa: piece.nameJa,
          nameHiragana: expectedName,
          nameDisplayed: nameAfterGrab,
          placed: piece.placed,
          mapBoost: Number(piece.mapBoost.toFixed(3)),
          ok,
        };
        results.push(entry);
        if (!ok) failures.push(entry);
      }

      await sleep(waveDelayMs);
    }

    return {
      passed: failures.length === 0 && state.completed && results.length === TOTAL_TARGETS,
      total: results.length,
      placed: state.pieces.filter((p) => p.placed).length,
      completed: state.completed,
      confettiRunning: state.confettiRunning,
      failures,
      results,
    };
  }

  window.__WORLD_PUZZLE__ = {
    getState() {
      return {
        loaded: state.loaded,
        baseFeatureCount: state.baseFeatures.length,
        hasJapanBase: state.baseFeatures.some((f) => f.isJapan && !f.isTarget),
        totalTargets: state.pieces.length,
        placedCount: state.pieces.filter((p) => p.placed).length,
        currentWave: state.currentWave,
        trayOrders: state.traySlots.map((p) => (p ? p.order : null)),
        placedOrders: state.pieces.filter((p) => p.placed).map((p) => p.order),
        completed: state.completed,
        confettiRunning: state.confettiRunning,
        nameDisplayEnabled: state.nameDisplayEnabled,
        currentHiraganaName: state.currentHiraganaName,
        camera: { ...state.camera },
        initialScale: state.initialScale,
        dragging: state.dragging
          ? {
              order: state.dragging.piece.order,
              displayT: state.dragging.displayT,
              targetT: state.dragging.targetT,
              trayScale: state.dragging.trayScale,
              mapTargetScale: state.camera.scale * state.dragging.piece.mapBoost,
            }
          : null,
      };
    },
    getPieceInfo: getPieceDebugInfo,
    getAllPiecesInfo() {
      return state.pieces.map((p) => getPieceDebugInfo(p.order));
    },
    setCamera(scale, panX, panY) {
      state.camera.scale = scale;
      state.camera.panX = panX;
      state.camera.panY = panY;
      clampCamera();
      state.staticDirty = true;
      requestRender();
    },
    testDropPiece,
    testPlaceAll,
    reset: resetGame,
  };

  // =========================================================================
  // Initialization
  // =========================================================================
  async function init() {
    try {
      const res = await fetch(GEOJSON_URL);
      if (!res.ok) {
        throw new Error(`Failed to load ${GEOJSON_URL}: HTTP ${res.status}`);
      }
      const geojson = await res.json();

      const baseFeatures = [];
      const targetPieces = [];

      for (let i = 0; i < geojson.features.length; i++) {
        const feat = geojson.features[i];
        baseFeatures.push(processBaseFeature(feat));
        if (feat.properties && feat.properties.is_target) {
          targetPieces.push(processTargetPiece(feat));
        }
      }

      targetPieces.sort((a, b) => a.order - b.order);

      state.baseFeatures = baseFeatures;
      state.pieces = targetPieces;
      state.pieceByOrder.clear();
      for (let i = 0; i < targetPieces.length; i++) {
        state.pieceByOrder.set(targetPieces[i].order, targetPieces[i]);
      }

      state.loaded = true;
      updateNameBannerUI();
      handleResize(true);
      loadWave(0, false);
    } catch (err) {
      console.error('World puzzle initialization error:', err);
    }
  }

  init();
})();
