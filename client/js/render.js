'use strict';

const WORLD_W = 360;
const WORLD_H = 640;
const MONSTER_FOLLOW_MS = 52;
const HERO_FOLLOW_MS = 30;
const MAX_PARTICLES = 220;
const MAX_FLOATERS = 80;
const MAX_EFFECTS = 80;

const RARITY_COLOR = {
  common: '#c9c9d1', magic: '#6fa8ff', rare: '#ffd166', set: '#63e08a', unique: '#ff9a3d',
  legendary: '#ff5c3d', ancientLegendary: '#ff3d9a', ancientUnique: '#e8b923', ancientSet: '#b06cff'
};

const MONSTER_COLORS = {
  imp: '#e06060', brute: '#c98b3d', shade: '#8d6bd6', boss: '#ff3d6e'
};

function lerp(a, b, t) { return a + (b - a) * t; }

export class ArenaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cur = null;
    this.pos = new Map();
    this.minionRender = new Map();
    this.heroRender = null;
    this.mercRender = null;
    this.time = 0;
    this.effects = [];
    this.floaters = [];
    this.particles = [];
    this.hazards = [];
    this.shake = 0;
    this.last = 0;
    this.running = false;
    this.bgCanvas = null;
    this.bgMapColor = null;
    this.vignetteCanvas = null;
    this.dust = Array.from({ length: 24 }, () => ({
      x: Math.random() * WORLD_W,
      y: Math.random() * WORLD_H,
      r: Math.random() * 1.2 + 0.3,
      a: Math.random() * 0.5 + 0.1,
      p: Math.random() * Math.PI * 2
    }));
    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  resize() {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.dpr = dpr;
    this.cw = w;
    this.ch = h;
    this.vignetteCanvas = null;
  }

  buildVignette() {
    const w = Math.max(1, Math.round(this.cw));
    const h = Math.max(1, Math.round(this.ch));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.72)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
    this.vignetteCanvas = c;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(50, now - this.last);
      this.last = now;
      this.step(dt);
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this.resize);
  }

  push(snapshot) {
    this.events = snapshot.events || [];
    this.hazards = (snapshot.hazards || []).map((hz) => ({ ...hz, left: Number(hz.left) || 0 }));
    if (snapshot.map && snapshot.map.color) this.mapColor = snapshot.map.color;
    const roomChanged = this.cur && (this.cur.room !== snapshot.room || this.cur.map.key !== snapshot.map.key);
    if (roomChanged) {
      this.pos.clear();
      this.minionRender.clear();
      this.heroRender = null;
      this.mercRender = null;
    }
    this.cur = snapshot;
    for (const m of snapshot.monsters) {
      if (!this.pos.has(m.id)) this.pos.set(m.id, { x: m.x, y: m.y });
    }
    for (const mn of snapshot.minions || []) {
      if (!this.minionRender.has(mn.id)) this.minionRender.set(mn.id, { x: mn.x, y: mn.y });
    }
    if (!this.heroRender) this.heroRender = { x: snapshot.hero.x, y: snapshot.hero.y };
    if (snapshot.merc && !this.mercRender) this.mercRender = { x: snapshot.merc.x, y: snapshot.merc.y };
    this.processEvents(this.events);
    if (this.particles.length > MAX_PARTICLES) this.particles.splice(0, this.particles.length - MAX_PARTICLES);
    if (this.floaters.length > MAX_FLOATERS) this.floaters.splice(0, this.floaters.length - MAX_FLOATERS);
    if (this.effects.length > MAX_EFFECTS) this.effects.splice(0, this.effects.length - MAX_EFFECTS);
    return this.events;
  }

  processEvents(events) {
    const hero = this.cur ? this.cur.hero : { x: WORLD_W / 2, y: 470 };
    for (const ev of events) {
      switch (ev.t) {
        case 'hit':
          this.floaters.push({
            x: ev.x + (Math.random() * 12 - 6), y: ev.y - 6,
            text: String(ev.v), color: ev.color || (ev.crit ? '#ffd166' : '#f2efe6'),
            life: 0.9, max: 0.9, size: ev.crit ? 14 : 11, crit: ev.crit
          });
          this.burst(ev.x, ev.y, ev.crit ? '#ffd166' : '#e06060', ev.crit ? 7 : 3, 60);
          if (ev.crit) this.shake = Math.max(this.shake, 2.5);
          break;
        case 'hurt':
          this.floaters.push({ x: hero.x, y: hero.y - 26, text: '-' + ev.v, color: '#ff6b6b', life: 1, max: 1, size: 13 });
          this.shake = Math.max(this.shake, 4);
          this.burst(hero.x, hero.y, '#ff5a5a', 4, 50);
          break;
        case 'heal':
          this.floaters.push({ x: hero.x, y: hero.y - 24, text: '+' + ev.v, color: '#63e08a', life: 1.1, max: 1.1, size: 12 });
          break;
        case 'dodge':
          this.floaters.push({ x: hero.x, y: hero.y - 30, text: '闪避', color: '#9fd2ff', life: 0.8, max: 0.8, size: 11 });
          break;
        case 'miss':
          this.floaters.push({ x: ev.x, y: ev.y - 12, text: '未命中', color: '#9fb1c7', life: 0.7, max: 0.7, size: 10 });
          break;
        case 'block':
          this.floaters.push({ x: hero.x, y: hero.y - 30, text: '格挡', color: '#d8e6ff', life: 0.8, max: 0.8, size: 11 });
          break;
        case 'gold':
          this.floaters.push({ x: ev.x, y: ev.y - 10, text: '+' + ev.v, color: '#ffd166', life: 0.8, max: 0.8, size: 10 });
          this.burst(ev.x, ev.y, '#ffd166', 3, 45);
          break;
        case 'loot':
          this.floaters.push({ x: ev.x, y: ev.y - 18, text: ev.name, color: ev.color || RARITY_COLOR[ev.rarity] || '#fff', life: 1.6, max: 1.6, size: 11 });
          this.ring(ev.x, ev.y, 6, 46, ev.color || '#fff', 0.5);
          this.burst(ev.x, ev.y, ev.color || '#fff', 9, 70);
          break;
        case 'skill':
          this.ring(ev.x, ev.y, 8, ev.r || 80, ev.color || '#fff', 0.45);
          if (ev.x !== hero.x || ev.y !== hero.y) {
            this.effects.push({ type: 'line', x1: hero.x, y1: hero.y, x2: ev.x, y2: ev.y, color: ev.color || '#fff', life: 0.18, max: 0.18 });
          }
          break;
        case 'cast':
          this.ring(ev.x, ev.y, 6, 30, ev.color || '#ff5c8a', 0.3);
          break;
        case 'minionHit':
          this.effects.push({
            type: 'line', x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2,
            color: ev.color || '#e6e1d2', life: 0.16, max: 0.16
          });
          break;
        case 'boom':
          this.ring(ev.x, ev.y, (ev.r || 60) * 0.35, ev.r || 60, ev.color || '#ff5c8a', 0.4, 2.6);
          this.burst(ev.x, ev.y, ev.color || '#ff5c8a', 10, 90);
          this.shake = Math.max(this.shake, 3);
          break;
        case 'gem':
          this.floaters.push({ x: ev.x, y: ev.y - 20, text: ev.name, color: ev.color || '#5aa9ff', life: 1.5, max: 1.5, size: 11 });
          this.ring(ev.x, ev.y, 5, 34, ev.color || '#5aa9ff', 0.45);
          this.burst(ev.x, ev.y, ev.color || '#5aa9ff', 8, 60);
          break;
        case 'paragonup':
          this.ring(hero.x, hero.y, 8, 76, '#a98bff', 0.8, 2.5);
          this.floaters.push({ x: hero.x, y: hero.y - 46, text: `巅峰 ${ev.level}`, color: '#a98bff', life: 1.5, max: 1.5, size: 14 });
          this.burst(hero.x, hero.y, '#a98bff', 14, 100);
          break;
        case 'levelup':
          this.ring(hero.x, hero.y, 10, 90, '#ffd166', 0.8, 3);
          this.floaters.push({ x: hero.x, y: hero.y - 46, text: '等级提升', color: '#ffd166', life: 1.4, max: 1.4, size: 14 });
          this.burst(hero.x, hero.y, '#ffd166', 16, 110);
          break;
        case 'room':
          this.ring(hero.x, hero.y, 4, 70, '#d8b45a', 0.7);
          break;
        default:
          break;
      }
    }
  }

  ring(x, y, r0, r1, color, life, width) {
    this.effects.push({ type: 'ring', x, y, r0, r1, color, life, max: life, width: width || 1.6 });
  }

  burst(x, y, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        color, life: 0.3 + Math.random() * 0.3, max: 0.6, r: 1 + Math.random() * 1.4
      });
    }
  }

  step(dt) {
    const s = dt / 1000;
    this.time += s;
    if (this.cur) {
      const mk = 1 - Math.exp(-dt / MONSTER_FOLLOW_MS);
      const hk = 1 - Math.exp(-dt / HERO_FOLLOW_MS);
      const alive = new Set();
      for (const m of this.cur.monsters) {
        alive.add(m.id);
        let p = this.pos.get(m.id);
        if (!p) { p = { x: m.x, y: m.y }; this.pos.set(m.id, p); }
        p.x += (m.x - p.x) * mk;
        p.y += (m.y - p.y) * mk;
      }
      for (const id of this.pos.keys()) {
        if (!alive.has(id)) this.pos.delete(id);
      }
      const aliveMinions = new Set();
      for (const mn of this.cur.minions || []) {
        aliveMinions.add(mn.id);
        let p = this.minionRender.get(mn.id);
        if (!p) { p = { x: mn.x, y: mn.y }; this.minionRender.set(mn.id, p); }
        p.x += (mn.x - p.x) * mk;
        p.y += (mn.y - p.y) * mk;
      }
      for (const id of this.minionRender.keys()) {
        if (!aliveMinions.has(id)) this.minionRender.delete(id);
      }
      if (!this.heroRender) this.heroRender = { x: this.cur.hero.x, y: this.cur.hero.y };
      this.heroRender.x += (this.cur.hero.x - this.heroRender.x) * hk;
      this.heroRender.y += (this.cur.hero.y - this.heroRender.y) * hk;
      if (this.cur.merc) {
        if (!this.mercRender) this.mercRender = { x: this.cur.merc.x, y: this.cur.merc.y };
        this.mercRender.x += (this.cur.merc.x - this.mercRender.x) * mk;
        this.mercRender.y += (this.cur.merc.y - this.mercRender.y) * mk;
      } else {
        this.mercRender = null;
      }
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 0.02);
    for (const hz of this.hazards) {
      if (!hz.struck && hz.left > 0) hz.left = Math.max(0, hz.left - s);
    }

    for (const e of this.effects) e.life -= s;
    this.effects = this.effects.filter((e) => e.life > 0);
    for (const f of this.floaters) {
      f.life -= s;
      f.y -= 18 * s;
    }
    this.floaters = this.floaters.filter((f) => f.life > 0);
    for (const p of this.particles) {
      p.life -= s;
      p.x += p.vx * s;
      p.y += p.vy * s;
      p.vx *= 0.96;
      p.vy *= 0.96;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  heroPos() {
    return this.heroRender || (this.cur ? this.cur.hero : { x: WORLD_W / 2, y: 470 });
  }

  draw() {
    const ctx = this.ctx;
    const dpr = this.dpr || 1;
    const cw = this.cw || this.canvas.clientWidth;
    const ch = this.ch || this.canvas.clientHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#04050a';
    ctx.fillRect(0, 0, cw, ch);

    const scale = Math.min(cw / WORLD_W, ch / WORLD_H);
    const ox = (cw - WORLD_W * scale) / 2;
    const oy = (ch - WORLD_H * scale) / 2;
    const shakeX = (Math.random() - 0.5) * this.shake;
    const shakeY = (Math.random() - 0.5) * this.shake;

    ctx.save();
    ctx.translate(ox + shakeX, oy + shakeY);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_W, WORLD_H);
    ctx.clip();

    this.drawBg(ctx);
    if (this.cur) {
      this.drawHazards(ctx);
      this.drawEffects(ctx, 'under');
      this.drawPickups(ctx);
      this.drawEntities(ctx);
      this.drawEffects(ctx, 'over');
      this.drawFloaters(ctx);
    }
    ctx.restore();

    // 暗角（缓存，避免每帧重建渐变）
    if (!this.vignetteCanvas) this.buildVignette();
    if (this.vignetteCanvas) ctx.drawImage(this.vignetteCanvas, 0, 0, cw, ch);
  }

  buildBg() {
    const mc = this.mapColor || '#8d6bd6';
    const c = document.createElement('canvas');
    c.width = WORLD_W * 2;
    c.height = WORLD_H * 2;
    const g = c.getContext('2d');
    g.scale(2, 2);
    const rg = g.createRadialGradient(WORLD_W / 2, 300, 20, WORLD_W / 2, 320, 420);
    rg.addColorStop(0, this.alpha(mc, 0.26));
    rg.addColorStop(0.5, 'rgba(18, 16, 28, 0.5)');
    rg.addColorStop(1, 'rgba(4, 5, 10, 0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, WORLD_W, WORLD_H);

    g.strokeStyle = 'rgba(140, 130, 170, 0.055)';
    g.lineWidth = 0.6;
    for (let x = 0; x <= WORLD_W; x += 40) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, WORLD_H); g.stroke();
    }
    for (let y = 0; y <= WORLD_H; y += 40) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(WORLD_W, y); g.stroke();
    }

    g.save();
    g.translate(WORLD_W / 2, 330);
    g.strokeStyle = 'rgba(216, 180, 90, 0.07)';
    g.lineWidth = 1;
    g.beginPath(); g.arc(0, 0, 150, 0, Math.PI * 2); g.stroke();
    g.setLineDash([6, 14]);
    g.beginPath(); g.arc(0, 0, 128, 0, Math.PI * 2); g.stroke();
    g.restore();

    this.bgCanvas = c;
    this.bgMapColor = mc;
  }

  drawBg(ctx) {
    const mc = this.mapColor || '#8d6bd6';
    if (!this.bgCanvas || this.bgMapColor !== mc) this.buildBg();
    ctx.drawImage(this.bgCanvas, 0, 0, WORLD_W, WORLD_H);
    const t = this.time;
    ctx.fillStyle = 'rgba(220, 200, 150, 0.18)';
    for (const d of this.dust) {
      const y = (d.y + t * 6 * (0.3 + d.r)) % WORLD_H;
      const x = d.x + Math.sin(t * 0.5 + d.p) * 8;
      ctx.beginPath(); ctx.arc(x, y, d.r, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawHazards(ctx) {
    const t = this.time;
    for (const hz of this.hazards) {
      const color = hz.color || '#ff5c8a';
      const warn = hz.warn || 1;
      const progress = hz.struck ? 1 : Math.max(0, Math.min(1, 1 - (Number(hz.left) || 0) / warn));
      ctx.save();
      ctx.fillStyle = this.alpha(color, hz.struck ? 0.26 : 0.1 + progress * 0.09);
      ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.r, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = this.alpha(color, hz.struck ? 0.35 : 0.8);
      ctx.lineWidth = hz.struck ? 1 : 1.5;
      ctx.setLineDash([5, 6]);
      ctx.lineDashOffset = -t * 22;
      ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);

      // 蓄力进度环
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hz.x, hz.y, hz.r - 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();

      if (!hz.struck && Number(hz.left) <= 0.28) {
        ctx.fillStyle = this.alpha(color, 0.22 + Math.sin(t * 30) * 0.08);
        ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  alpha(hex, a) {
    if (typeof hex !== 'string' || hex[0] !== '#') return hex;
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r},${g},${b},${a})`;
  }

  drawEntities(ctx) {
    const hero = this.heroPos();
    const list = [];
    for (const m of this.cur.monsters) {
      const p = this.pos.get(m.id) || m;
      list.push({ kind: 'm', m, x: p.x, y: p.y });
    }
    if (this.cur.merc) {
      const mp = this.mercRender || this.cur.merc;
      list.push({ kind: 'merc', merc: this.cur.merc, x: mp.x, y: mp.y });
    }
    for (const mn of this.cur.minions || []) {
      const mp = this.minionRender.get(mn.id) || mn;
      list.push({ kind: 'minion', mn, x: mp.x, y: mp.y });
    }
    list.push({ kind: 'h', x: hero.x, y: hero.y });
    list.sort((a, b) => a.y - b.y);

    for (const e of list) {
      if (e.kind === 'm') this.drawMonster(ctx, e.m, e.x, e.y);
      else if (e.kind === 'merc') this.drawMerc(ctx, e.merc, e.x, e.y);
      else if (e.kind === 'minion') this.drawMinion(ctx, e.mn, e.x, e.y);
      else this.drawHero(ctx, e.x, e.y);
    }
  }

  drawMinion(ctx, mn, x, y) {
    const t = this.time;
    const color = mn.color || '#b06cff';
    const r = mn.size || 9;
    ctx.save();
    ctx.fillStyle = this.alpha(color, 0.14);
    ctx.beginPath(); ctx.arc(x, y, r + 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    if (mn.static) {
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, r + 4 + Math.sin(t * 3 + mn.id) * 1.2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.font = '8px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(mn.name || '', x, y - r - 6);
    ctx.restore();
  }

  drawMerc(ctx, merc, x, y) {
    const t = this.time;
    const color = merc.color || '#ff9a6b';
    ctx.save();
    ctx.fillStyle = this.alpha(color, 0.18);
    ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x + 6, y);
    ctx.lineTo(x, y + 7);
    ctx.lineTo(x - 6, y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, 10 + Math.sin(t * 3) * 1.2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '9px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('佣 Lv.' + merc.level, x, y - 15);
    ctx.restore();
  }

  drawHero(ctx, x, y) {
    const t = this.time;
    const snap = this.cur.hero;
    ctx.save();
    ctx.fillStyle = 'rgba(216, 180, 90, 0.14)';
    ctx.beginPath(); ctx.arc(x, y, 34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255, 244, 210, 0.16)';
    ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = 'rgba(255, 246, 218, 0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.stroke();

    ctx.fillStyle = '#fff8e2';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();

    const a = t * 1.6;
    ctx.fillStyle = 'rgba(255, 232, 168, 0.9)';
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * 16, y + Math.sin(a) * 16, 2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + Math.cos(a + Math.PI) * 16, y + Math.sin(a + Math.PI) * 16, 1.4, 0, Math.PI * 2); ctx.fill();

    if (snap && snap.shield > 0) {
      ctx.strokeStyle = 'rgba(120, 190, 255, 0.75)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath(); ctx.arc(x, y, 20 + Math.sin(t * 4) * 1.5, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  drawMonster(ctx, m, x, y) {
    const color = MONSTER_COLORS[m.type] || '#e06060';
    const r = m.size;
    const t = this.time;
    ctx.save();
    ctx.fillStyle = this.alpha(color, 0.16);
    ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.35, r * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = this.darken(color);
    ctx.beginPath(); ctx.arc(x, y + r * 0.42, r * 0.5, 0, Math.PI * 2); ctx.fill();

    if (m.elite) {
      ctx.strokeStyle = 'rgba(255, 211, 110, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.lineDashOffset = -t * 20;
      ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (m.boss) {
      ctx.strokeStyle = 'rgba(255, 61, 110, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = t * 26;
      ctx.beginPath(); ctx.arc(x, y, r + 8, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255, 120, 150, 0.9)';
      ctx.font = 'bold 8px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('深渊领主', x, y - r - 13);
    }
    if (m.slow) {
      ctx.strokeStyle = 'rgba(120, 200, 255, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, r + 2, 0, Math.PI * 2); ctx.stroke();
    }
    if (m.curse) {
      ctx.strokeStyle = 'rgba(176, 108, 255, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.lineDashOffset = -t * 18;
      ctx.beginPath(); ctx.arc(x, y, r + 5, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (m.stun) {
      ctx.strokeStyle = 'rgba(255, 233, 168, 0.9)';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(x, y, r + 6, 0, Math.PI * 2); ctx.stroke();
    }
    if (m.dot) {
      ctx.fillStyle = this.alpha(m.dot, 0.9);
      for (let i = 0; i < 3; i++) {
        const a = t * 2 + (i / 3) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * (r + 6), y + Math.sin(a) * (r + 6), 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (m.casting) {
      ctx.strokeStyle = 'rgba(255, 120, 160, 0.9)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = t * 30;
      ctx.beginPath(); ctx.arc(x, y, r + 9, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    if (m.hp < m.maxHp) {
      const w = Math.max(14, r * 2);
      const bx = x - w / 2;
      const by = y - r - 7;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(bx, by, w, 2.6);
      ctx.fillStyle = m.boss ? '#ff3d6e' : m.elite ? '#ffd166' : '#e06060';
      ctx.fillRect(bx, by, w * Math.max(0, m.hp / m.maxHp), 2.6);
    }
    ctx.restore();
  }

  drawPickups(ctx) {
    const t = this.time;
    for (const p of this.cur.pickups) {
      const pulse = 1 + Math.sin(t * 5 + p.id) * 0.18;
      ctx.save();
      ctx.fillStyle = 'rgba(99, 224, 138, 0.16)';
      ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#63e08a';
      ctx.beginPath(); ctx.arc(p.x, p.y, 4 * pulse, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(220, 255, 230, 0.9)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(p.x - 2.4, p.y); ctx.lineTo(p.x + 2.4, p.y); ctx.moveTo(p.x, p.y - 2.4); ctx.lineTo(p.x, p.y + 2.4); ctx.stroke();
      ctx.restore();
    }
  }

  drawEffects(ctx, layer) {
    for (const e of this.effects) {
      const p = e.life / e.max;
      if (layer === 'under' && e.type !== 'ring') continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p);
      if (e.type === 'ring') {
        const r = lerp(e.r1, e.r0, p);
        ctx.strokeStyle = e.color;
        ctx.lineWidth = e.width;
        ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(0.1, r), 0, Math.PI * 2); ctx.stroke();
      } else if (e.type === 'line' && layer !== 'under') {
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(e.x1, e.y1); ctx.lineTo(e.x2, e.y2); ctx.stroke();
      }
      ctx.restore();
    }
    for (const p of this.particles) {
      if (layer === 'under') continue;
      const alpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * alpha, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  drawFloaters(ctx) {
    ctx.textAlign = 'center';
    for (const f of this.floaters) {
      const alpha = Math.min(1, f.life / f.max * 1.6);
      ctx.globalAlpha = alpha;
      ctx.font = `${f.crit ? 'bold ' : ''}${f.size}px "PingFang SC", sans-serif`;
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
  }

  darken(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, ((n >> 16) & 255) * 0.35);
    const g = Math.max(0, ((n >> 8) & 255) * 0.35);
    const b = Math.max(0, (n & 255) * 0.35);
    return `rgb(${r | 0},${g | 0},${b | 0})`;
  }
}
