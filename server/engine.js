'use strict';

const {
  MONSTERS, ELITE_AFFIXES, SKILLS, CLASSES, MAX_LEVEL, MAX_PARAGON, RARITY,
  POTION, MERCENARIES, expNeed, paragonExpNeed
} = require('./data');
const { generateItem, generateGem, rollMapRarity, rand, pick, randInt, cap } = require('./items');

const WORLD_W = 360;
const WORLD_H = 640;
const HERO_Y = 470;
const HERO_RADIUS = 9;

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

class Run {
  constructor({ hero, stats, ranks, equipped, getStats, onEnd, map }) {
    this.hero = hero;
    this.stats = stats;
    this.ranks = ranks || {};
    this.equipped = equipped || [];
    this.getStats = getStats;
    this.onEnd = onEnd;
    this.map = map;

    this.id = 'run_' + Math.random().toString(36).slice(2, 10);
    this.room = 0;
    this.maxRooms = map.rooms || 10;
    this.status = 'fighting';
    this.ended = false;
    this.time = 0;
    this.nextMonsterId = 1;
    this.nextPickupId = 1;
    this.nextHazardId = 1;
    this.monsters = [];
    this.pickups = [];
    this.hazards = [];
    this.minions = [];
    this.nextMinionId = 1;
    this.events = [];
    this.runGold = 0;
    this.runKills = 0;
    this.runLoot = [];
    this.runGems = [];
    this.levelsGained = 0;
    this.paragonGained = 0;
    this.transitionTimer = 0;
    this.heroState = {
      x: WORLD_W / 2, y: HERO_Y,
      hp: stats.maxHp, maxHp: stats.maxHp,
      mana: stats.maxMana, maxMana: stats.maxMana,
      shield: 0, shieldUntil: 0,
      buffs: {}, cooldowns: {}, attackTimer: 0
    };
    for (const sk of SKILLS[hero.class] || []) {
      if (sk.type === 'active') this.heroState.cooldowns[sk.id] = 0;
    }
    // 药水自动使用
    this.potionCd = 0;
    this.potionsUsed = 0;
    // 佣兵
    const mercDef = hero.mercenary && MERCENARIES[hero.mercenary.type];
    this.merc = mercDef
      ? {
        type: mercDef.key,
        def: mercDef,
        level: Math.max(1, Number(hero.mercenary.level) || 1),
        x: WORLD_W / 2 + 44,
        y: HERO_Y + 18,
        attackTimer: 0
      }
      : null;
    this.spawnRoom(1);
  }

  activeSkills() {
    return (SKILLS[this.hero.class] || []).filter((s) => s.type === 'active' && (this.ranks[s.id] || 0) > 0);
  }

  skillRank(id) {
    return this.ranks[id] || 0;
  }

  spawnRoom(room) {
    this.room = room;
    this.status = 'fighting';
    this.monsters = [];
    this.pickups = [];
    this.hazards = [];
    const map = this.map;
    const isFinal = room >= this.maxRooms;
    const isBoss = room % 5 === 0 || isFinal;
    const count = isBoss ? 1 : 3 + Math.min(5, Math.floor(room / 2)) + randInt(0, 1);
    const baseHp = (map.baseHp + map.hpPerRoom * room) * (isFinal ? 1.12 : 1);
    const baseDmg = map.baseDmg + map.dmgPerRoom * room;
    const armor = map.armorPerRoom * room;
    const mlvl = Math.max(1, map.areaLevel + room);

    for (let i = 0; i < count; i++) {
      const typeKey = isBoss ? 'boss' : pick(map.pool);
      const type = MONSTERS[typeKey] || MONSTERS.imp;
      const elite = !isBoss && Math.random() < Math.min(0.3, 0.06 + room * 0.012);
      let hp = baseHp * type.hpMul;
      let dmg = baseDmg * type.dmgMul;
      let speed = type.speed;
      let eliteAffix = null;
      if (elite) {
        eliteAffix = pick(ELITE_AFFIXES);
        hp *= 1.6 * (eliteAffix.hpMul || 1);
        dmg *= 1.15 * (eliteAffix.dmgMul || 1);
        speed *= eliteAffix.speedMul || 1;
      }
      const angle = rand(-Math.PI * 0.82, -Math.PI * 0.18);
      const radius = isBoss ? 170 : rand(120, 260);
      const x = Math.max(30, Math.min(WORLD_W - 30, WORLD_W / 2 + Math.cos(angle) * radius));
      const y = Math.max(50, Math.min(320, HERO_Y - 160 + Math.sin(angle) * radius));
      const cast = type.cast
        ? {
          ...type.cast,
          element: type.element || 'phys',
          radius: type.cast.radius * (elite ? 1.12 : 1) * (isFinal ? 1.08 : 1),
          cd: type.cast.cd * (elite ? 0.85 : 1)
        }
        : null;
      this.monsters.push({
        id: this.nextMonsterId++,
        type: typeKey,
        name: isBoss ? (map.bossName || type.name) : (eliteAffix ? `${eliteAffix.name}${type.name}` : type.name),
        x, y, size: type.size * (elite ? 1.18 : 1) * (isFinal ? 1.1 : 1),
        hp: Math.round(hp), maxHp: Math.round(hp),
        dmg: Math.round(dmg * 10) / 10,
        armor, defense: armor, mlvl,
        ar: 30 + mlvl * 4 + map.tier * 10,
        res: type.res || {},
        element: type.element || 'phys',
        speed, elite: !!elite, boss: isBoss,
        eliteAffix: eliteAffix ? eliteAffix.key : null,
        atkCd: type.atkCd || 1.5,
        attackTimer: rand(0.4, 1.1), slow: 0,
        healPct: (eliteAffix && eliteAffix.healPct) || 0,
        cast,
        castTimer: cast ? rand(cast.cd * 0.45, cast.cd) : 0,
        castingUntil: 0
      });
    }
    this.events.push({ t: 'room', room, boss: isBoss, maxRooms: this.maxRooms });
  }

  buffValue(key) {
    const b = this.heroState.buffs[key];
    if (!b || b.until < this.time) return 0;
    return b.value;
  }

  effectiveStats() {
    const s = { ...this.stats, elementDamage: { ...(this.stats.elementDamage || {}) } };
    const mul = 1 + this.buffValue('attackPct');
    s.weaponDamage = (s.weaponDamage || 0) * mul;
    for (const k of Object.keys(s.elementDamage)) s.elementDamage[k] *= mul;
    s.dodge = Math.min(0.75, s.dodge + this.buffValue('dodge'));
    s.defense = (s.defense || 0) * (1 + this.buffValue('defensePct'));
    return s;
  }

  heroHitChance(s, target) {
    const ar = Math.max(1, s.attackRating || 1);
    const dr = Math.max(1, target.defense || target.armor || 1);
    const lv = this.hero.level || 1;
    const mlvl = target.mlvl || 1;
    const chance = (ar / (ar + dr + 50)) * ((2 * lv) / (lv + mlvl));
    return Math.max(0.2, Math.min(0.98, chance));
  }

  monsterHitChance(m, s) {
    const lv = this.hero.level || 1;
    const mlvl = m.mlvl || 1;
    return Math.max(0.4, Math.min(0.92, 0.75 + (mlvl - lv) * 0.01));
  }

  defenseMitigation(s) {
    const d = Math.max(0, s.defense || 0);
    return Math.min(0.65, d / (d + 3000));
  }

  heroAttack(target) {
    const s = this.effectiveStats();
    if (Math.random() > this.heroHitChance(s, target)) {
      this.events.push({ t: 'miss', x: target.x, y: target.y });
      return;
    }
    const crit = Math.random() < s.crit;
    const critMul = crit ? s.critDmg : 1;
    const res = target.res || {};
    let dmg = (s.weaponDamage || 0) * rand(0.9, 1.1) * critMul;
    dmg *= 1 - (res.phys || 0) / 100;
    const ed = s.elementDamage || {};
    for (const key of ['fire', 'cold', 'ltng', 'pois']) {
      if (!ed[key]) continue;
      dmg += ed[key] * rand(0.9, 1.1) * critMul * (1 - (res[key] || 0) / 100);
    }
    dmg = Math.max(1, dmg * this.curseMul(target));
    target.hp -= dmg;
    this.events.push({ t: 'hit', x: target.x, y: target.y, v: Math.round(dmg), crit, who: 'monster' });
    if (s.lifeSteal > 0) {
      this.healHero(dmg * s.lifeSteal);
    }
    if (target.hp <= 0) this.killMonster(target);
  }

  healHero(amount) {
    const h = this.heroState;
    h.hp = Math.min(h.maxHp, h.hp + amount);
  }

  // 诅咒增伤：目标在诅咒持续期间受到额外伤害
  curseMul(target) {
    return (target.curseUntil || 0) > this.time ? 1 + (target.curseAmp || 0) : 1;
  }

  // 命中附加效果：减速 / 眩晕 / 持续伤害
  hitEffects(m, sk, baseDmg) {
    if (sk.slow) m.slow = Math.max(m.slow || 0, sk.slow.duration);
    if (sk.stun) m.stunUntil = Math.max(m.stunUntil || 0, this.time + sk.stun);
    if (sk.dot) {
      const dps = baseDmg * (sk.dot.mult || 0.2);
      m.dots = m.dots || [];
      const cur = m.dots.find((d) => d.key === sk.id);
      if (cur) {
        cur.dps = Math.max(cur.dps, dps);
        cur.until = this.time + sk.dot.duration;
      } else {
        m.dots.push({
          key: sk.id, dps, until: this.time + sk.dot.duration,
          color: sk.dot.color || sk.icon, element: sk.dot.element || 'fire'
        });
      }
    }
  }

  applySelfBuff(sk) {
    if (!sk.selfBuff) return;
    const h = this.heroState;
    for (const [k, v] of Object.entries(sk.selfBuff)) {
      if (k === 'duration') continue;
      h.buffs[k] = { value: v, until: this.time + sk.selfBuff.duration };
    }
  }

  // 持续伤害结算（每秒弹一次飘字）
  applyDots(dt) {
    for (const m of this.monsters) {
      if (m.dead || !m.dots || !m.dots.length) continue;
      m.dots = m.dots.filter((d) => d.until > this.time);
      if (!m.dots.length) continue;
      const totalDps = m.dots.reduce((s, d) => s + d.dps, 0);
      m.hp -= totalDps * dt * this.curseMul(m);
      m.dotAcc = (m.dotAcc || 0) + dt;
      if (m.dotAcc >= 1) {
        m.dotAcc -= 1;
        this.events.push({
          t: 'hit', x: m.x, y: m.y, v: Math.round(totalDps),
          who: 'dot', color: m.dots[0].color
        });
      }
      if (m.hp <= 0) this.killMonster(m);
    }
  }

  killMonster(m) {
    if (m.dead) return;
    m.dead = true;
    this.monsters = this.monsters.filter((x) => x.id !== m.id);
    this.runKills++;
    this.hero.kills = (this.hero.kills || 0) + 1;

    const map = this.map;
    const s = this.stats;
    const goldMul = 1 + s.goldFind;
    const gold = Math.round((3 + this.room * 2.2) * map.goldMul * goldMul * (m.boss ? 9 : m.elite ? 2.5 : 1));
    this.runGold += gold;
    const xp = Math.round((12 + this.room * 9) * map.xpMul * (m.boss ? 8 : m.elite ? 2.2 : 1));
    this.gainExp(xp);
    this.events.push({ t: 'gold', x: m.x, y: m.y, v: gold });

    const dropChance = m.boss ? 1 : m.elite ? 1 : (map.dropChance || 0.38);
    const drops = m.boss ? (map.diff === 'hell' ? 6 : 5) : 1;
    if (Math.random() < dropChance) {
      for (let i = 0; i < drops; i++) {
        const ilvl = Math.max(1, Math.round(map.ilvlBase + this.room * map.ilvlPerRoom + rand(-1, 2)));
        const rarity = rollMapRarity(map, this.hero.level, s.magicFind || 0);
        const item = generateItem({
          ilvl, rarity, classKey: this.hero.class,
          slotPool: map.slots, uniquePool: map.uniquePool, setPool: map.setPool
        });
        this.runLoot.push(item);
        this.events.push({
          t: 'loot', x: m.x, y: m.y, name: item.name,
          color: RARITY[item.rarity].color,
          rarity: item.rarity
        });
      }
    }

    // 宝石 / 符文掉落
    const gemChance = m.boss ? 1 : m.elite ? 0.55 : map.gemChance;
    if (Math.random() < gemChance) {
      const gemCount = m.boss ? 2 : 1;
      for (let i = 0; i < gemCount; i++) {
        const tier = cap(randInt(map.gemMin || 1, map.gemMax || 2) + (m.boss ? 1 : 0), 1, 5);
        const gem = generateGem({ tier });
        this.runGems.push(gem);
        this.events.push({ t: 'gem', x: m.x, y: m.y, name: gem.name, color: gem.color, tier: gem.tier, kind: gem.kind });
      }
    }

    if (m.boss) {
      const bossGold = Math.round(30 * map.goldMul * goldMul * (1 + this.room * 0.15));
      this.runGold += bossGold;
    }
    if (Math.random() < 0.14) {
      this.pickups.push({ id: this.nextPickupId++, x: m.x, y: m.y, kind: 'potion', born: this.time });
      this.events.push({ t: 'potionDrop', x: m.x, y: m.y });
    }
  }

  gainParagon(amount) {
    const hero = this.hero;
    if ((hero.paragon_level || 0) >= MAX_PARAGON) return 0;
    hero.paragon_exp = (hero.paragon_exp || 0) + amount;
    let ups = 0;
    while (hero.paragon_level < MAX_PARAGON && hero.paragon_exp >= paragonExpNeed(hero.paragon_level)) {
      hero.paragon_exp -= paragonExpNeed(hero.paragon_level);
      hero.paragon_level++;
      ups++;
    }
    if (hero.paragon_level >= MAX_PARAGON) hero.paragon_exp = 0;
    return ups;
  }

  gainExp(amount) {
    const hero = this.hero;
    let ups = 0;
    let paragonUps = 0;

    if (hero.level < MAX_LEVEL) {
      hero.exp += amount;
      while (hero.level < MAX_LEVEL && hero.exp >= expNeed(hero.level)) {
        hero.exp -= expNeed(hero.level);
        hero.level++;
        hero.skill_points = (hero.skill_points || 0) + 1;
        hero.stat_points = (hero.stat_points || 0) + 5;
        ups++;
      }
      if (hero.level >= MAX_LEVEL) {
        const overflow = hero.exp;
        hero.exp = 0;
        if (overflow > 0) paragonUps += this.gainParagon(overflow);
      }
    } else {
      hero.exp = 0;
      paragonUps += this.gainParagon(amount);
    }

    if (ups > 0 || paragonUps > 0) {
      this.levelsGained += ups;
      this.paragonGained += paragonUps;
      this.stats = this.getStats();
      const h = this.heroState;
      h.maxHp = this.stats.maxHp;
      h.maxMana = this.stats.maxMana;
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.35);
      h.mana = Math.min(h.maxMana, h.mana + h.maxMana * 0.5);
      if (ups > 0) this.events.push({ t: 'levelup', level: hero.level, x: h.x, y: h.y });
      if (paragonUps > 0) this.events.push({ t: 'paragonup', level: hero.paragon_level, x: h.x, y: h.y });
    }
  }

  castSkill(sk) {
    const h = this.heroState;
    const cost = Number(sk.mana) || 0;
    if (cost > h.mana) return;
    const rank = this.skillRank(sk.id);
    const power = 1 + 0.1 * (rank - 1);
    const s = this.effectiveStats();
    const cd = sk.cd * (1 - s.cdReduction);
    h.cooldowns[sk.id] = cd;
    h.mana = Math.max(0, h.mana - cost);
    this.applySelfBuff(sk);
    const baseDmg = (s.weaponDamage + s.attack) * s.skillPower;

    const alive = this.monsters.filter((m) => !m.dead);
    if (!alive.length) return;

    if (sk.kind === 'summon') {
      const conf = sk.summon || {};
      const type = conf.type || sk.id;
      const cap = conf.cap || conf.count || 1;
      const current = this.minions.filter((mn) => mn.type === type && mn.until > this.time);
      const make = Math.max(0, Math.min(cap, (conf.count || 1) - current.length));
      for (const mn of current) mn.until = this.time + (conf.duration || 15);
      let baseX = h.x;
      let baseY = h.y;
      if (conf.static) {
        const near = alive.slice().sort((a, b) => dist(a, h) - dist(b, h))[0];
        if (near) {
          const nd = dist(near, h) || 1;
          const place = Math.min(Math.max(24, nd - 28), (conf.range || 100) * 0.8);
          baseX = h.x + ((near.x - h.x) / nd) * place;
          baseY = h.y + ((near.y - h.y) / nd) * place;
        }
      }
      for (let i = 0; i < make; i++) {
        const ang = (i / Math.max(1, make)) * Math.PI * 2 + rand(0, 0.5);
        this.minions.push({
          id: this.nextMinionId++,
          type,
          name: conf.name || sk.name,
          x: Math.max(24, Math.min(WORLD_W - 24, baseX + Math.cos(ang) * 30)),
          y: Math.max(80, Math.min(WORLD_H - 110, baseY + Math.sin(ang) * 30)),
          dmg: Math.max(1, baseDmg * (conf.dmg || 0.4) * power),
          range: conf.range || 90,
          atkCd: conf.atkCd || 1.2,
          attackTimer: rand(0.2, 0.9),
          until: this.time + (conf.duration || 15),
          color: conf.color || sk.icon,
          size: conf.size || 9,
          static: !!conf.static
        });
      }
      this.events.push({ t: 'skill', k: sk.id, x: h.x, y: h.y, r: 60, color: sk.icon, name: sk.name });
      return;
    }
    if (sk.kind === 'curse') {
      const targets = alive.filter((m) => dist(m, h) <= sk.radius);
      if (!targets.length) return;
      for (const m of targets) {
        m.curseAmp = Math.max(m.curseAmp || 0, sk.curseAmp || 0.2);
        m.curseUntil = this.time + (sk.duration || 6);
        this.hitEffects(m, sk, baseDmg * 0.6);
      }
      this.events.push({ t: 'skill', k: sk.id, x: h.x, y: h.y, r: sk.radius, color: sk.icon, name: sk.name });
      return;
    }
    if (sk.kind === 'pierce') {
      const first = alive.slice().sort((a, b) => dist(a, h) - dist(b, h))[0];
      if (!first) return;
      const dx = first.x - h.x;
      const dy = first.y - h.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = dx / len;
      const ny = dy / len;
      const targets = alive.filter((m) => {
        const rx = m.x - h.x;
        const ry = m.y - h.y;
        const proj = rx * nx + ry * ny;
        if (proj < 0) return false;
        const perp = Math.abs(rx * ny - ry * nx);
        return proj <= 460 && perp <= 34 + m.size;
      }).sort((a, b) => dist(a, h) - dist(b, h)).slice(0, sk.targets || 4);
      for (const m of targets) {
        const crit = Math.random() < s.crit;
        let dmg = baseDmg * sk.mult * power * rand(0.92, 1.08) * (crit ? s.critDmg : 1);
        const red = m.armor / (m.armor + 90 + this.room * 6);
        dmg *= (1 - red) * this.curseMul(m);
        m.hp -= dmg;
        this.hitEffects(m, sk, baseDmg);
        this.events.push({ t: 'hit', x: m.x, y: m.y, v: Math.round(dmg), crit, who: 'monster' });
        if (m.hp <= 0) this.killMonster(m);
      }
      this.events.push({ t: 'skill', k: sk.id, x: h.x, y: h.y, r: 220, color: sk.icon, name: sk.name });
      return;
    }
    if (sk.kind === 'leap') {
      const target = alive.slice().sort((a, b) => dist(a, h) - dist(b, h))[0];
      if (!target) return;
      const d = dist(target, h);
      const travel = Math.min(Math.max(0, d - (sk.stopDist || 46)), sk.distance || 150);
      if (d > 1) {
        h.x = Math.max(24, Math.min(WORLD_W - 24, h.x + ((target.x - h.x) / d) * travel));
        h.y = Math.max(80, Math.min(WORLD_H - 110, h.y + ((target.y - h.y) / d) * travel));
      }
      const targets = alive.filter((m) => dist(m, h) <= (sk.radius || 70));
      for (const m of targets) {
        const crit = Math.random() < s.crit;
        let dmg = baseDmg * sk.mult * power * rand(0.92, 1.08) * (crit ? s.critDmg : 1);
        const red = m.armor / (m.armor + 90 + this.room * 6);
        dmg *= (1 - red) * this.curseMul(m);
        m.hp -= dmg;
        this.hitEffects(m, sk, baseDmg);
        this.events.push({ t: 'hit', x: m.x, y: m.y, v: Math.round(dmg), crit, who: 'monster' });
        if (m.hp <= 0) this.killMonster(m);
      }
      this.events.push({ t: 'skill', k: sk.id, x: h.x, y: h.y, r: sk.radius || 70, color: sk.icon, name: sk.name });
      return;
    }
    if (sk.kind === 'percent') {
      const targets = alive.filter((m) => dist(m, h) <= sk.radius);
      if (!targets.length) return;
      for (const m of targets) {
        const factor = m.boss ? 0.5 : 1;
        const dmg = Math.max(1, m.hp * (sk.pct || 0.15) * power * factor * this.curseMul(m));
        m.hp -= dmg;
        this.hitEffects(m, sk, baseDmg * 0.5);
        this.events.push({ t: 'hit', x: m.x, y: m.y, v: Math.round(dmg), crit: false, who: 'monster' });
        if (m.hp <= 0) this.killMonster(m);
      }
      this.events.push({ t: 'skill', k: sk.id, x: h.x, y: h.y, r: sk.radius, color: sk.icon, name: sk.name });
      return;
    }

    if (sk.kind === 'buff') {
      for (const [k, v] of Object.entries(sk.buff)) {
        if (k === 'duration') continue;
        h.buffs[k] = { value: v, until: this.time + sk.buff.duration };
      }
      this.events.push({ t: 'skill', k: sk.id, x: h.x, y: h.y, r: 70, color: sk.icon, name: sk.name });
      return;
    }
    if (sk.kind === 'shield') {
      h.shield = Math.round(s.maxHp * sk.shieldPct * power);
      h.shieldUntil = this.time + sk.duration;
      this.events.push({ t: 'skill', k: sk.id, x: h.x, y: h.y, r: 58, color: sk.icon, name: sk.name });
      return;
    }
    if (sk.kind === 'aoe') {
      const center = { x: h.x, y: h.y };
      const targets = alive.filter((m) => dist(m, center) <= sk.radius);
      if (!targets.length) return;
      for (const m of targets) {
        const crit = Math.random() < s.crit;
        let dmg = baseDmg * sk.mult * power * rand(0.92, 1.08) * (crit ? s.critDmg : 1);
        const red = m.armor / (m.armor + 90 + this.room * 6);
        dmg *= (1 - red) * this.curseMul(m);
        m.hp -= dmg;
        this.hitEffects(m, sk, baseDmg);
        this.events.push({ t: 'hit', x: m.x, y: m.y, v: Math.round(dmg), crit, who: 'monster' });
        if (m.hp <= 0) this.killMonster(m);
      }
      this.events.push({ t: 'skill', k: sk.id, x: h.x, y: h.y, r: sk.radius, color: sk.icon, name: sk.name });
      return;
    }
    if (sk.kind === 'multi') {
      const targets = alive.slice().sort((a, b) => dist(a, h) - dist(b, h)).slice(0, sk.targets);
      for (const m of targets) {
        const crit = Math.random() < s.crit;
        let dmg = baseDmg * sk.mult * power * rand(0.92, 1.08) * (crit ? s.critDmg : 1);
        const red = m.armor / (m.armor + 90 + this.room * 6);
        dmg *= (1 - red) * this.curseMul(m);
        m.hp -= dmg;
        this.hitEffects(m, sk, baseDmg);
        this.events.push({ t: 'hit', x: m.x, y: m.y, v: Math.round(dmg), crit, who: 'monster' });
        if (m.hp <= 0) this.killMonster(m);
      }
      this.events.push({ t: 'skill', k: sk.id, x: h.x, y: h.y, r: 40, color: sk.icon, name: sk.name });
      return;
    }
    // single
    const target = alive.slice().sort((a, b) => dist(a, h) - dist(b, h))[0];
    if (!target) return;
    const crit = Math.random() < s.crit;
    let dmg = baseDmg * sk.mult * power * rand(0.92, 1.08) * (crit ? s.critDmg : 1);
    const red = target.armor / (target.armor + 90 + this.room * 6);
    dmg *= (1 - red) * this.curseMul(target);
    target.hp -= dmg;
    this.hitEffects(target, sk, baseDmg);
    this.events.push({ t: 'hit', x: target.x, y: target.y, v: Math.round(dmg), crit, who: 'monster' });
    if (sk.splash) {
      for (const m of alive) {
        if (m === target || m.dead) continue;
        if (dist(m, target) <= sk.splash) {
          const splashDmg = dmg * sk.splashMult * this.curseMul(m);
          m.hp -= splashDmg;
          this.hitEffects(m, sk, baseDmg);
          this.events.push({ t: 'hit', x: m.x, y: m.y, v: Math.round(splashDmg), crit: false, who: 'monster' });
          if (m.hp <= 0) this.killMonster(m);
        }
      }
    }
    if (target.hp <= 0) this.killMonster(target);
    this.events.push({ t: 'skill', k: sk.id, x: target.x, y: target.y, r: 26, color: sk.icon, name: sk.name });
  }

  chooseSkill() {
    const skills = this.activeSkills();
    const h = this.heroState;
    const alive = this.monsters.filter((m) => !m.dead);
    if (!alive.length) return null;
    const hasBoss = alive.some((m) => m.boss);
    let best = null;
    let bestScore = 0;
    for (const sk of skills) {
      if ((h.cooldowns[sk.id] || 0) > 0) continue;
      if ((Number(sk.mana) || 0) > h.mana) continue;
      let score = 1;
      if (sk.kind === 'shield') {
        if (h.hp / h.maxHp >= 0.75) continue;
        score = 100;
      } else if (sk.kind === 'buff') {
        const buffActive = sk.buff && Object.keys(sk.buff).some((k) => k !== 'duration' && h.buffs[k] && h.buffs[k].until > this.time);
        if (buffActive) continue;
        score = 40;
      } else if (sk.kind === 'summon') {
        const conf = sk.summon || {};
        const type = conf.type || sk.id;
        const cap = conf.cap || conf.count || 1;
        const count = this.minions.filter((mn) => mn.type === type && mn.until > this.time).length;
        if (count >= cap) continue;
        score = 80 + (cap - count) * 8;
      } else if (sk.kind === 'curse') {
        const targets = alive.filter((m) => dist(m, h) <= sk.radius && (m.curseUntil || 0) <= this.time);
        if (!targets.length) continue;
        if (targets.length < 2 && !hasBoss) continue;
        score = 60 + targets.length * 3;
      } else if (sk.kind === 'aoe') {
        const n = alive.filter((m) => dist(m, h) <= sk.radius).length;
        if (!n) continue;
        if (n < 2 && !hasBoss) continue;
        score = 50 + n * 4;
      } else if (sk.kind === 'percent') {
        const n = alive.filter((m) => dist(m, h) <= sk.radius).length;
        if (!n) continue;
        score = 55 + n * 4;
      } else if (sk.kind === 'pierce') {
        score = alive.length >= 2 ? 46 + Math.min(4, alive.length) * 2 : 18;
      } else if (sk.kind === 'leap') {
        score = alive.length >= 2 ? 34 + Math.min(4, alive.length) * 2 : 12;
      } else if (sk.kind === 'multi') {
        score = alive.length >= 2 ? 30 + Math.min(6, alive.length) * 3 : 1;
      }
      if (score > bestScore) { bestScore = score; best = sk; }
    }
    return best;
  }

  // ---------------- 敌方技能预警 / 自动躲避 ----------------
  dangerAt(x, y) {
    let score = 0;
    for (const hz of this.hazards) {
      if (hz.struck) continue;
      const d = Math.hypot(x - hz.x, y - hz.y);
      if (d < hz.r + HERO_RADIUS) score += hz.r + HERO_RADIUS + 4 - d;
    }
    return score;
  }

  dodgeMove(dt, effective) {
    const h = this.heroState;
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      for (const radius of [36, 68, 100, 140]) {
        const nx = Math.max(24, Math.min(WORLD_W - 24, h.x + Math.cos(a) * radius));
        const ny = Math.max(80, Math.min(WORLD_H - 110, h.y + Math.sin(a) * radius));
        let score = -this.dangerAt(nx, ny) * 9 - Math.hypot(nx - h.x, ny - h.y) * 0.06;
        for (const m of this.monsters) {
          if (m.dead) continue;
          const md = Math.hypot(nx - m.x, ny - m.y);
          if (md < 34 + m.size) score -= 26;
        }
        if (score > bestScore) { bestScore = score; best = { x: nx, y: ny }; }
      }
    }
    if (!best) return;
    const d = Math.hypot(best.x - h.x, best.y - h.y) || 1;
    const speed = 82 * (effective.moveSpeed || 1);
    h.x += ((best.x - h.x) / d) * Math.min(d, speed * dt);
    h.y += ((best.y - h.y) / d) * Math.min(d, speed * dt);
  }

  spawnHazard(m, x, y, radius, cast) {
    const dmg = m.dmg * cast.dmgMul * rand(0.95, 1.12);
    this.hazards.push({
      id: this.nextHazardId++,
      x, y, r: radius, warn: cast.warn,
      strikeAt: this.time + cast.warn,
      expireAt: this.time + cast.warn + 0.45,
      dmg, color: cast.color, el: cast.element || 'phys', struck: false
    });
  }

  resolveHazard(hz) {
    if (hz.struck) return;
    hz.struck = true;
    const h = this.heroState;
    this.events.push({ t: 'boom', x: hz.x, y: hz.y, r: hz.r, color: hz.color });
    if (dist(hz, h) > hz.r + HERO_RADIUS) return;
    const s = this.effectiveStats();
    if (Math.random() < s.dodge) {
      this.events.push({ t: 'dodge', x: h.x, y: h.y });
      return;
    }
    let dmg = hz.dmg * rand(0.9, 1.1);
    if (hz.el && hz.el !== 'phys') {
      dmg *= 1 - ((s.res && s.res[hz.el]) || 0) / 100;
    } else {
      dmg *= 1 - (s.damageReduction || 0);
    }
    dmg = Math.max(1, dmg);
    if (h.shield > 0) {
      const absorbed = Math.min(h.shield, dmg);
      h.shield -= absorbed;
      dmg -= absorbed;
    }
    if (dmg > 0) h.hp -= dmg;
    this.events.push({ t: 'hurt', x: h.x, y: h.y, v: Math.round(dmg), skill: true });
  }

  updateMerc(dt) {
    const merc = this.merc;
    if (!merc) return;
    const h = this.heroState;
    const alive = this.monsters.filter((m) => !m.dead);
    if (!alive.length) return;
    const target = alive.slice().sort((a, b) => dist(a, merc) - dist(b, merc))[0];
    const d = dist(merc, target);
    const range = merc.def.range;
    if (d > range) {
      const speed = merc.def.speed;
      merc.x += ((target.x - merc.x) / (d || 1)) * Math.min(d - range, speed * dt);
      merc.y += ((target.y - merc.y) / (d || 1)) * Math.min(d - range, speed * dt);
      return;
    }
    merc.attackTimer -= dt;
    if (merc.attackTimer > 0) return;
    merc.attackTimer = merc.def.atkCd;
    const s = this.effectiveStats();
    const lvlMul = 1 + (merc.level - 1) * 0.09 + (this.hero.level || 1) * 0.02;
    let dmg = (s.weaponDamage || 0) * merc.def.dmg * lvlMul * rand(0.9, 1.1);
    const red = target.armor / (target.armor + 90 + this.room * 6);
    dmg = Math.max(1, dmg * (1 - red) * this.curseMul(target));
    target.hp -= dmg;
    this.events.push({ t: 'hit', x: target.x, y: target.y, v: Math.round(dmg), who: 'merc', merc: merc.type });
    if (target.hp <= 0) this.killMonster(target);
    // 佣兵保持在角色附近
    if (dist(merc, h) > 260) {
      merc.x = h.x + 40;
      merc.y = h.y + 16;
    }
  }

  updateMinions(dt) {
    this.minions = this.minions.filter((mn) => mn.until > this.time);
    if (!this.minions.length) return;
    const h = this.heroState;
    for (const mn of this.minions) {
      const alive = this.monsters.filter((m) => !m.dead);
      if (!alive.length) break;
      const target = alive.slice().sort((a, b) => dist(a, mn) - dist(b, mn))[0];
      const d = dist(mn, target);
      if (!mn.static && d > mn.range) {
        const speed = 132;
        mn.x += ((target.x - mn.x) / (d || 1)) * Math.min(d - mn.range, speed * dt);
        mn.y += ((target.y - mn.y) / (d || 1)) * Math.min(d - mn.range, speed * dt);
        if (dist(mn, h) > 320) {
          mn.x = h.x + 34;
          mn.y = h.y + 18;
        }
        continue;
      }
      if (d > mn.range) continue;
      mn.attackTimer -= dt;
      if (mn.attackTimer > 0) continue;
      mn.attackTimer = mn.atkCd;
      const red = target.armor / (target.armor + 90 + this.room * 6);
      const dmg = Math.max(1, mn.dmg * rand(0.9, 1.1) * (1 - red) * this.curseMul(target));
      target.hp -= dmg;
      this.events.push({ t: 'minionHit', x1: mn.x, y1: mn.y, x2: target.x, y2: target.y, color: mn.color });
      this.events.push({ t: 'hit', x: target.x, y: target.y, v: Math.round(dmg), who: 'minion' });
      if (target.hp <= 0) this.killMonster(target);
    }
  }

  tick(dt) {
    if (this.ended) return;
    this.time += dt;
    const h = this.heroState;

    for (const k of Object.keys(h.cooldowns)) h.cooldowns[k] = Math.max(0, h.cooldowns[k] - dt);
    for (const k of Object.keys(h.buffs)) {
      if (h.buffs[k].until < this.time) delete h.buffs[k];
    }
    if (h.shieldUntil < this.time) h.shield = 0;

    // 生命 / 法力回复（含再生类增益）
    h.hp = Math.min(h.maxHp, h.hp + h.maxHp * (0.01 + this.buffValue('regenPct')) * dt);
    h.mana = Math.min(h.maxMana, h.mana + (h.maxMana * 0.02 + 1.2) * dt);

    // 药水自动使用（低于阈值时消耗库存）
    this.potionCd = Math.max(0, this.potionCd - dt);
    if (this.potionCd <= 0 && this.hero.potion_auto !== 0
      && (this.hero.potions || 0) > 0 && h.hp / h.maxHp < POTION.autoThreshold) {
      this.hero.potions = (this.hero.potions || 0) - 1;
      this.potionsUsed++;
      this.healHero(h.maxHp * POTION.healPct);
      this.potionCd = POTION.cooldown;
      this.events.push({ t: 'heal', x: h.x, y: h.y, v: Math.round(h.maxHp * POTION.healPct), potion: true });
    }

    // 拾取
    this.pickups = this.pickups.filter((p) => this.time - p.born < 25);
    for (const p of [...this.pickups]) {
      if (p.kind === 'potion' && dist(p, h) < 34) {
        this.healHero(h.maxHp * 0.3);
        this.pickups = this.pickups.filter((x) => x.id !== p.id);
        this.events.push({ t: 'heal', x: h.x, y: h.y, v: Math.round(h.maxHp * 0.3) });
      }
    }

    // 预警技能结算
    for (const hz of this.hazards) {
      if (!hz.struck && this.time >= hz.strikeAt) this.resolveHazard(hz);
    }
    this.hazards = this.hazards.filter((hz) => this.time < hz.expireAt);

    // 持续伤害结算
    this.applyDots(dt);

    if (this.status === 'transition') {
      this.transitionTimer -= dt;
      if (this.transitionTimer <= 0) {
        this.spawnRoom(this.room + 1);
      }
      return;
    }

    const alive = this.monsters.filter((m) => !m.dead);
    if (!alive.length) {
      if (this.room >= this.maxRooms) {
        this.finish('clear');
        return;
      }
      this.status = 'transition';
      this.transitionTimer = 1.8;
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.12);
      return;
    }

    // 技能自动释放
    const sk = this.chooseSkill();
    if (sk) this.castSkill(sk);

    // 普攻
    const effective = this.effectiveStats();
    const cls = CLASSES[this.hero.class] || CLASSES.barbarian;
    h.attackTimer = (h.attackTimer || 0) - dt;
    const range = cls.range || 100;
    const nearest = alive.slice().sort((a, b) => dist(a, h) - dist(b, h))[0];

    // 优先躲避预警技能
    if (this.dangerAt(h.x, h.y) > 0) {
      this.dodgeMove(dt, effective);
    } else {
      // 低血量时优先靠近药水
      let potion = null;
      if (h.hp / h.maxHp < 0.55 && this.pickups.length) {
        potion = this.pickups
          .filter((p) => p.kind === 'potion')
          .sort((a, b) => dist(a, h) - dist(b, h))[0] || null;
        if (potion && dist(potion, h) > 170) potion = null;
      }

      if (potion && dist(potion, h) > 26) {
        const dp = dist(potion, h) || 1;
        const speed = 62 * (effective.moveSpeed || 1);
        h.x = Math.max(24, Math.min(WORLD_W - 24, h.x + ((potion.x - h.x) / dp) * speed * dt));
        h.y = Math.max(80, Math.min(WORLD_H - 110, h.y + ((potion.y - h.y) / dp) * speed * dt));
      } else if (nearest) {
        const d = dist(nearest, h);
        if (d > range) {
          const speed = 46 * (cls.melee ? 1.1 : 0.85) * (effective.moveSpeed || 1);
          const dx = (nearest.x - h.x) / d;
          const dy = (nearest.y - h.y) / d;
          h.x = Math.max(24, Math.min(WORLD_W - 24, h.x + dx * speed * dt));
          h.y = Math.max(80, Math.min(WORLD_H - 110, h.y + dy * speed * dt));
        }
      }
    }

    if (nearest && dist(nearest, h) <= range && h.attackTimer <= 0) {
      h.attackTimer = effective.attackInterval;
      this.heroAttack(nearest);
    }

    this.updateMerc(dt);
    this.updateMinions(dt);

    // 怪物行动
    for (const m of this.monsters) {
      if (m.dead) continue;
      m.slow = Math.max(0, m.slow - dt);
      const slowMul = m.slow > 0 ? 0.6 : 1;
      const d = dist(m, h);

      // 眩晕 / 施法中：定身，不普攻
      if (m.stunUntil > this.time) continue;
      if (m.castingUntil > this.time) continue;

      if (m.cast) {
        m.castTimer -= dt;
        if (m.castTimer <= 0) {
          if (d <= m.cast.range) {
            this.spawnHazard(m, h.x, h.y, m.cast.radius, m.cast);
            if (m.boss) {
              this.spawnHazard(m, h.x + 72, h.y - 20, m.cast.radius * 0.62, m.cast);
              this.spawnHazard(m, h.x - 72, h.y - 20, m.cast.radius * 0.62, m.cast);
            }
            m.castingUntil = this.time + m.cast.warn;
            m.castTimer = m.cast.cd * rand(0.86, 1.18);
            this.events.push({ t: 'cast', x: m.x, y: m.y, color: m.cast.color });
            continue;
          }
          m.castTimer = 0.4;
        }
      }

      const attackRange = 20 + m.size;
      if (d > attackRange) {
        const speed = m.speed * slowMul;
        const dx = (h.x - m.x) / (d || 1);
        const dy = (h.y - m.y) / (d || 1);
        m.x += dx * speed * dt;
        m.y += dy * speed * dt;
      } else {
        m.attackTimer -= dt;
        if (m.attackTimer <= 0) {
          m.attackTimer = m.atkCd || 1.5;
          if (Math.random() < effective.dodge) {
            this.events.push({ t: 'dodge', x: h.x, y: h.y });
          } else if (Math.random() > this.monsterHitChance(m, effective)) {
            // 防御压制：攻击被闪避，无伤害
          } else if (Math.random() * 100 < effective.block) {
            this.events.push({ t: 'block', x: h.x, y: h.y });
          } else {
            let dmg = m.dmg * rand(0.85, 1.15)
              * (1 - this.defenseMitigation(effective))
              * (1 - (effective.damageReduction || 0));
            dmg = Math.max(1, dmg);
            if (h.shield > 0) {
              const absorbed = Math.min(h.shield, dmg);
              h.shield -= absorbed;
              dmg -= absorbed;
            }
            if (dmg > 0) h.hp -= dmg;
            if (m.healPct) m.hp = Math.min(m.maxHp, m.hp + m.dmg * m.healPct);
            this.events.push({ t: 'hurt', x: h.x, y: h.y, v: Math.round(dmg) });
          }
        }
      }
    }

    // 分离，避免圆点完全重叠
    const aliveNow = this.monsters.filter((m) => !m.dead);
    for (const m of aliveNow) {
      m.x = Math.max(20, Math.min(WORLD_W - 20, m.x));
      m.y = Math.max(26, Math.min(WORLD_H - 90, m.y));
      const dh = dist(m, h);
      const minH = 15 + m.size;
      if (dh < minH) {
        if (dh < 0.01) m.x += 8;
        else {
          const push = minH - dh;
          m.x += ((m.x - h.x) / dh) * push;
          m.y += ((m.y - h.y) / dh) * push;
        }
      }
    }
    for (let i = 0; i < aliveNow.length; i++) {
      for (let j = i + 1; j < aliveNow.length; j++) {
        const a = aliveNow[i];
        const b = aliveNow[j];
        const dd = dist(a, b);
        const minD = a.size + b.size + 4;
        if (dd > 0.01 && dd < minD) {
          const push = (minD - dd) / 2;
          const nx = (a.x - b.x) / dd;
          const ny = (a.y - b.y) / dd;
          a.x += nx * push; a.y += ny * push;
          b.x -= nx * push; b.y -= ny * push;
        }
      }
    }

    if (h.hp <= 0) {
      h.hp = 0;
      this.finish('death');
    }
  }

  snapshot() {
    const h = this.heroState;
    const skills = (SKILLS[this.hero.class] || []).filter((s) => s.type === 'active').map((s) => ({
      id: s.id, name: s.name, icon: s.icon,
      rank: this.ranks[s.id] || 0,
      cd: s.cd * (1 - this.stats.cdReduction),
      remain: Math.max(0, h.cooldowns[s.id] || 0)
    }));
    return {
      t: 'run',
      map: { key: this.map.key, name: this.map.name, color: this.map.color },
      room: this.room,
      maxRooms: this.maxRooms,
      status: this.status,
      time: Math.round(this.time * 10) / 10,
      hero: {
        x: Math.round(h.x), y: Math.round(h.y),
        hp: Math.max(0, Math.round(h.hp)), maxHp: Math.round(h.maxHp),
        mana: Math.max(0, Math.round(h.mana)), maxMana: Math.round(h.maxMana),
        shield: Math.round(h.shield), level: this.hero.level,
        paragon: this.hero.paragon_level || 0,
        exp: this.hero.exp || 0,
        expNeed: this.hero.level >= MAX_LEVEL ? 0 : expNeed(this.hero.level),
        paragonExp: this.hero.paragon_exp || 0,
        paragonNeed: (this.hero.paragon_level || 0) >= MAX_PARAGON ? 0 : paragonExpNeed(this.hero.paragon_level || 0)
      },
      monsters: this.monsters.filter((m) => !m.dead).map((m) => ({
        id: m.id, type: m.type, x: Math.round(m.x), y: Math.round(m.y),
        hp: Math.max(0, Math.round(m.hp)), maxHp: Math.round(m.maxHp),
        size: Math.round(m.size * 10) / 10, elite: m.elite, boss: m.boss, slow: m.slow > 0,
        curse: (m.curseUntil || 0) > this.time,
        stun: (m.stunUntil || 0) > this.time,
        dot: m.dots && m.dots.length ? m.dots[0].color : null,
        casting: m.castingUntil > this.time
      })),
      minions: this.minions
        .filter((mn) => mn.until > this.time)
        .map((mn) => ({
          id: mn.id, type: mn.type, name: mn.name,
          x: Math.round(mn.x), y: Math.round(mn.y),
          size: mn.size, color: mn.color, static: mn.static
        })),
      hazards: this.hazards.map((hz) => ({
        id: hz.id, x: Math.round(hz.x), y: Math.round(hz.y), r: Math.round(hz.r),
        color: hz.color, left: Math.max(0, Math.round((hz.strikeAt - this.time) * 100) / 100),
        warn: hz.warn, struck: hz.struck
      })),
      pickups: this.pickups.map((p) => ({ id: p.id, x: Math.round(p.x), y: Math.round(p.y), kind: p.kind })),
      merc: this.merc ? {
        x: Math.round(this.merc.x), y: Math.round(this.merc.y),
        type: this.merc.type, level: this.merc.level, color: this.merc.def.color
      } : null,
      potions: this.hero.potions || 0,
      skills,
      runGold: this.runGold,
      runKills: this.runKills,
      lootCount: this.runLoot.length,
      gemCount: this.runGems.length,
      events: this.events
    };
  }

  drainEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  finish(reason) {
    if (this.ended) return;
    this.ended = true;
    this.status = 'ended';
    const h = this.heroState;
    const goldPenalty = reason === 'death' ? 0.2 : 0;
    let clearBonus = 0;
    if (reason === 'clear') {
      clearBonus = Math.round((90 + this.maxRooms * 40) * this.map.goldMul);
      this.runGold += clearBonus;
    }
    const goldGained = Math.floor(this.runGold * (1 - goldPenalty));
    this.onEnd({
      reason,
      mapKey: this.map.key,
      mapName: this.map.name,
      room: this.room,
      maxRooms: this.maxRooms,
      kills: this.runKills,
      goldGained,
      goldRaw: this.runGold,
      clearBonus,
      loot: this.runLoot,
      gems: this.runGems,
      levelsGained: this.levelsGained,
      paragonGained: this.paragonGained,
      heroLevel: this.hero.level,
      heroParagon: this.hero.paragon_level || 0,
      heroExp: this.hero.exp,
      heroParagonExp: this.hero.paragon_exp || 0,
      seconds: Math.round(this.time),
      potions: this.hero.potions || 0,
      potionsUsed: this.potionsUsed,
      mercenary: this.merc ? { type: this.merc.type, level: this.merc.level } : null,
      x: h.x, y: h.y
    });
  }
}

module.exports = { Run, expNeed, paragonExpNeed, WORLD_W, WORLD_H };
