// Wordless completion celebration (BRIEF #14 & #15): zero text, zero audio, pointer-events: none.

const PALETTE = [
  '#ffd166',
  '#ff6b6b',
  '#4ecdc4',
  '#52b864',
  '#a78bfa',
  '#ff9f68',
  '#ffe066',
  '#60a5fa',
];

const TOTAL_DURATION_MS = 6000;
const FADE_START_MS = 4500;

export class Celebration {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.particles = [];
    this.running = false;
    this.startTime = 0;
    this.lastTime = 0;
    this.secondWaveSpawned = false;
    this._rafId = null;

    this._tick = this._tick.bind(this);
  }

  resize(width, height, dpr) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.dpr = dpr || 1;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    if (this.running) {
      this._draw(performance.now());
    }
  }

  _spawnBurst(count, spreadAcrossViewport = false) {
    const w = this.width || window.innerWidth || 1366;
    const h = this.height || window.innerHeight || 1024;
    const origins = [
      { x: w * 0.2, y: h * 0.25 },
      { x: w * 0.5, y: h * 0.18 },
      { x: w * 0.8, y: h * 0.25 },
    ];

    for (let i = 0; i < count; i += 1) {
      const origin = origins[i % origins.length];
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      const speed = 150 + Math.random() * 340;
      const shapeRoll = Math.random();
      const shape = shapeRoll < 0.62 ? 'ribbon' : shapeRoll < 0.85 ? 'circle' : 'star';

      const x = spreadAcrossViewport
        ? Math.random() * w
        : origin.x + (Math.random() - 0.5) * (w * 0.22);
      const y = spreadAcrossViewport
        ? Math.random() * (h * 0.55)
        : origin.y + (Math.random() - 0.5) * 80;

      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed * (0.7 + Math.random() * 0.6),
        vy: spreadAcrossViewport
          ? -40 + Math.random() * 140
          : Math.sin(angle) * speed - 40,
        size: shape === 'star' ? 9 + Math.random() * 8 : 7 + Math.random() * 9,
        aspect: 0.45 + Math.random() * 0.4,
        color: PALETTE[i % PALETTE.length],
        shape,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 8,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleSpeed: 3 + Math.random() * 4,
        gravity: 220 + Math.random() * 150,
        drag: 0.985 + Math.random() * 0.01,
      });
    }
  }

  start() {
    this.stop();
    this.running = true;
    this.particles = [];
    this.secondWaveSpawned = false;
    this.startTime = performance.now();
    this.lastTime = this.startTime;

    // Immediate visible particles so the first frame already renders celebratory confetti
    this._spawnBurst(90, true);
    this._spawnBurst(70, false);

    this._draw(this.startTime);
    this._rafId = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    this.particles = [];
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this.ctx) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  _tick(now) {
    if (!this.running) {
      return;
    }

    const elapsed = now - this.startTime;
    if (elapsed >= TOTAL_DURATION_MS) {
      this.stop();
      return;
    }

    if (!this.secondWaveSpawned && elapsed >= 1100) {
      this.secondWaveSpawned = true;
      this._spawnBurst(75, false);
    }

    const dt = Math.min(0.05, Math.max(0.004, (now - this.lastTime) / 1000));
    this.lastTime = now;

    for (const p of this.particles) {
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy = p.vy * Math.pow(p.drag, dt * 60) + p.gravity * dt;
      p.wobblePhase += p.wobbleSpeed * dt;
      p.x += (p.vx + Math.sin(p.wobblePhase) * 32) * dt;
      p.y += p.vy * dt;
      p.rotation += p.rotationSpeed * dt;
    }

    this._draw(now);
    this._rafId = requestAnimationFrame(this._tick);
  }

  _drawStar(ctx, radius) {
    const inner = radius * 0.42;
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const r = i % 2 === 0 ? radius : inner;
      const angle = (i * Math.PI) / 4;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (i === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.closePath();
    ctx.fill();
  }

  _draw(now) {
    if (!this.ctx) {
      return;
    }
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const elapsed = now - this.startTime;
    const globalAlpha =
      elapsed > FADE_START_MS
        ? Math.max(0, 1 - (elapsed - FADE_START_MS) / (TOTAL_DURATION_MS - FADE_START_MS))
        : 1;

    ctx.save();
    ctx.globalAlpha = globalAlpha;

    for (const p of this.particles) {
      if (p.y > this.height + 40 || p.x < -60 || p.x > this.width + 60) {
        continue;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;

      if (p.shape === 'ribbon') {
        const flip = Math.cos(p.wobblePhase);
        const w = p.size;
        const h = Math.max(2, p.size * p.aspect * (0.35 + 0.65 * Math.abs(flip)));
        ctx.fillRect(-w / 2, -h / 2, w, h);
      } else if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else {
        this._drawStar(ctx, p.size * 0.65);
      }

      ctx.restore();
    }

    ctx.restore();
  }
}
