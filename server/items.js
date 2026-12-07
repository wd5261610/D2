'use strict';

const {
  RARITY, BASES, AFFIX_POOL, AFFIX_INFO, SETS, SETS_BY_CLASS, UNIQUES,
  SLOT_NAME, CLASSES, SKILLS, GEM_TYPES, RUNE_TYPES, GEM_TIER_NAME,
  PARAGON_PER_LEVEL, MERCENARIES, canonicalStat
} = require('./data');

const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const round1 = (n) => Math.round(n * 10) / 10;
const cap = (n, min, max) => Math.max(min, Math.min(max, n));

function affixCategory(slot) {
  if (slot === 'weapon') return 'weapon';
  if (slot === 'offhand') return 'offhand';
  if (slot === 'amulet') return 'jewelry';
  if (slot === 'ring1' || slot === 'ring2') return 'ring';
  return 'armor';
}

function rollAffixValue(stat, ilvl) {
  const lv = Math.max(1, ilvl);
  switch (stat) {
    case 'dmgFlat': return round1((2 + lv * 1.0) * rand(0.8, 1.2));
    case 'dmgFire':
    case 'dmgCold':
    case 'dmgLtng':
    case 'dmgPois': return Math.round((2 + lv * 0.8) * rand(0.8, 1.2));
    case 'life': return Math.round((10 + lv * 5) * rand(0.8, 1.2));
    case 'mana': return Math.round((8 + lv * 3) * rand(0.8, 1.2));
    case 'defense': return Math.round((4 + lv * 2.2) * rand(0.8, 1.2));
    case 'attackRating': return Math.round((10 + lv * 4) * rand(0.8, 1.2));
    case 'thorns': return Math.round((3 + lv * 1.5) * rand(0.8, 1.2));
    case 'str':
    case 'dex':
    case 'vit':
    case 'enr': return Math.max(1, Math.round((1 + lv * 0.15) * rand(0.8, 1.2)));
    case 'allStats': return Math.max(1, Math.round((1 + lv * 0.08) * rand(0.8, 1.2)));
    case 'lifePct': return round1(cap(0.02 + lv * 0.0025, 0.02, 0.1) * rand(0.8, 1.2) * 1000) / 1000;
    case 'manaPct': return round1(cap(0.02 + lv * 0.0022, 0.02, 0.09) * rand(0.8, 1.2) * 1000) / 1000;
    case 'defensePct': return round1(cap(0.03 + lv * 0.003, 0.03, 0.15) * rand(0.8, 1.2) * 1000) / 1000;
    case 'attackRatingPct': return round1(cap(0.04 + lv * 0.004, 0.04, 0.2) * rand(0.8, 1.2) * 1000) / 1000;
    case 'dmgPct': return round1(cap(0.04 + lv * 0.006, 0.04, 0.3) * rand(0.8, 1.2) * 1000) / 1000;
    case 'resAll': return round1(cap(0.03 + lv * 0.0025, 0.03, 0.3) * rand(0.8, 1.2) * 1000) / 1000;
    case 'resFire':
    case 'resCold':
    case 'resLtng':
    case 'resPois': return round1(cap(0.04 + lv * 0.004, 0.04, 0.45) * rand(0.8, 1.2) * 1000) / 1000;
    case 'blockPct': return round1(cap(0.02 + lv * 0.0015, 0.02, 0.2) * rand(0.8, 1.2) * 1000) / 1000;
    case 'damageReduction': return round1(cap(0.01 + lv * 0.0015, 0.01, 0.08) * rand(0.8, 1.2) * 1000) / 1000;
    case 'critPct': return round1(cap(0.005 + lv * 0.0008, 0.005, 0.03) * rand(0.8, 1.2) * 1000) / 1000;
    case 'critDmg': return round1(cap(0.06 + lv * 0.008, 0.06, 0.25) * rand(0.8, 1.2) * 1000) / 1000;
    case 'ias':
    case 'fcr':
    case 'fhr':
    case 'frw': return round1(cap(0.02 + lv * 0.002, 0.02, 0.1) * rand(0.8, 1.2) * 1000) / 1000;
    case 'lifeSteal': return round1(cap(0.01 + lv * 0.0008, 0.01, 0.04) * rand(0.8, 1.2) * 1000) / 1000;
    case 'manaSteal': return round1(cap(0.005 + lv * 0.0004, 0.005, 0.02) * rand(0.8, 1.2) * 1000) / 1000;
    case 'skillPowerPct': return round1(cap(0.04 + lv * 0.004, 0.04, 0.15) * rand(0.8, 1.2) * 1000) / 1000;
    case 'goldFind': return round1(cap(0.06 + lv * 0.006, 0.06, 0.25) * rand(0.8, 1.2) * 1000) / 1000;
    case 'magicFind': return round1(cap(0.05 + lv * 0.005, 0.05, 0.2) * rand(0.8, 1.2) * 1000) / 1000;
    case 'cdReduction': return round1(cap(0.02 + lv * 0.002, 0.02, 0.08) * rand(0.8, 1.2) * 1000) / 1000;
    default: return 0;
  }
}

function makeAffixes(slot, count, ilvl) {
  const pool = [...AFFIX_POOL[affixCategory(slot)]];
  const used = new Set();
  const out = [];
  for (let i = 0; i < count && pool.length; i++) {
    let stat;
    do { stat = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]; }
    while (stat && used.has(stat));
    if (!stat) break;
    used.add(stat);
    out.push({ stat, value: rollAffixValue(stat, ilvl) });
  }
  return out;
}

function pickWeighted(weights) {
  const entries = Object.entries(weights).filter(([, w]) => Number(w) > 0);
  if (!entries.length) return 'common';
  let total = entries.reduce((s, [, w]) => s + Number(w), 0);
  let r = Math.random() * total;
  for (const [key, w] of entries) {
    r -= Number(w);
    if (r <= 0) return key;
  }
  return entries[entries.length - 1][0];
}

// 按地图独立掉落表掷品质；60 级前完全屏蔽套装 / 暗金 / 太古
function rollRarity(table, level = 60, opts = {}) {
  const src = table && typeof table === 'object' ? table : {};
  const lv = Number(level) || 1;
  const mf = Math.max(0, Number(opts.magicFind) || 0);
  const weights = {};
  for (const [key, w] of Object.entries(src)) {
    if (!(Number(w) > 0)) continue;
    if (lv < 60 && (key === 'set' || key === 'unique' || key.startsWith('ancient'))) continue;
    weights[key] = key === 'common' ? Number(w) : Number(w) * (1 + mf * 1.2);
  }
  if (!Object.keys(weights).length) weights.common = 1;
  return pickWeighted(weights);
}

function rollMapRarity(map, level, magicFind) {
  return rollRarity(map && map.rarity, level, { magicFind });
}

function rollSockets(rarityKey) {
  switch (rarityKey) {
    case 'magic': return 1;
    case 'rare': return randInt(1, 2);
    case 'set': return randInt(2, 3);
    case 'unique': return randInt(2, 3);
    case 'legendary': return 3;
    case 'ancientLegendary': return 4;
    case 'ancientUnique': return 4;
    case 'ancientSet': return 4;
    default: return 0;
  }
}

// 基础属性完全随机：同品质同等级也会出现明显数值差异
function baseItem(slot, ilvl, rarityKey) {
  const rar = RARITY[rarityKey];
  const v = rand(0.82, 1.22);
  const base = {};
  if (slot === 'weapon') {
    const avg = Math.max(3, Math.round((7 + ilvl * 1.8) * rar.mult * v));
    base.damage = avg;
    base.dmgMin = Math.max(2, Math.round(avg * 0.85));
    base.dmgMax = Math.max(base.dmgMin + 1, Math.round(avg * 1.15));
  } else if (slot === 'offhand') {
    base.defense = Math.max(1, Math.round((4 + ilvl * 1.5) * rar.mult * v));
    base.block = Math.max(1, Math.round((3 + ilvl * 0.4) * rand(0.8, 1.25)));
  } else if (slot === 'amulet' || slot === 'ring1' || slot === 'ring2') {
    base.defense = Math.max(1, Math.round((1 + ilvl * 0.4) * rar.mult * v));
  } else {
    const mul = slot === 'chest' ? 1.45 : slot === 'helm' ? 1.15 : 1;
    base.defense = Math.max(1, Math.round((3 + ilvl * 1.7) * rar.mult * mul * v));
  }
  // D2 式装备需求：等级之外还要求力量 / 敏捷
  if (slot === 'weapon') {
    base.reqStr = Math.round(4 + ilvl * 0.4);
    base.reqDex = Math.round(3 + ilvl * 0.2);
  } else if (slot === 'offhand') {
    base.reqStr = Math.round(4 + ilvl * 0.3);
    base.reqDex = Math.round(3 + ilvl * 0.12);
  } else if (slot === 'chest') {
    base.reqStr = Math.round(6 + ilvl * 0.45);
  } else if (slot === 'helm') {
    base.reqStr = Math.round(4 + ilvl * 0.35);
  } else if (slot === 'gloves' || slot === 'belt' || slot === 'boots') {
    base.reqStr = Math.round(3 + ilvl * 0.25);
  } else {
    base.reqStr = 0;
  }
  base.reqDex = base.reqDex || 0;
  return base;
}

function buildName(slot, rarityKey, setKey, uniqueKey) {
  if (setKey) return `${SETS[setKey].name} · ${SLOT_NAME[slot]}`;
  if (uniqueKey) return UNIQUES.find((u) => u.key === uniqueKey).name;
  const base = pick(BASES[slot] || ['遗物']);
  if (rarityKey === 'common') return base;
  if (rarityKey === 'magic') return pick(['锋利的', '幽光的', '古老的', '沉重的']) + base;
  if (rarityKey === 'legendary') return '传世·' + pick(['燃烧', '不朽', '咆哮', '星陨']) + base;
  if (rarityKey === 'ancientLegendary') return '太古传奇·' + base;
  if (rarityKey === 'ancientUnique') return '太古暗金·' + base;
  return pick(['血染的', '风蚀的', '沉默的', '灼热的']) + base + pick(['之怒', '之息', '之誓', '之影', '之痕']);
}

function generateItem({ ilvl, slot, rarity, classKey, slotPool, uniquePool, setPool }) {
  let rarKey = rarity || rollRarity({ common: 50, magic: 35, rare: 15 }, ilvl);
  let rar = RARITY[rarKey] || RARITY.common;
  let setKey = null;
  let uniqueKey = null;
  let affixes = [];
  const defaultSlots = ['weapon', 'helm', 'chest', 'gloves', 'belt', 'boots', 'amulet', 'ring1', 'offhand'];
  const slots = Array.isArray(slotPool) && slotPool.length ? slotPool : defaultSlots;
  let finalSlot = slot || pick(slots);

  if (rarKey === 'set' || rarKey === 'ancientSet') {
    const classSets = SETS_BY_CLASS[classKey] || SETS_BY_CLASS.barbarian || [];
    const allowed = Array.isArray(setPool) && setPool.length
      ? classSets.filter((s) => setPool.includes(s.key))
      : classSets;
    if (!allowed.length) {
      rarKey = 'legendary';
      rar = RARITY.legendary;
    } else {
      const set = pick(allowed);
      const pieceSlot = slot && set.pieces.includes(slot) ? slot : pick(set.pieces);
      finalSlot = pieceSlot === 'ring1' && Math.random() > 0.5 ? 'ring2' : pieceSlot;
      setKey = set.key;
      affixes = makeAffixes(finalSlot, rarKey === 'ancientSet' ? 6 : 3, ilvl);
    }
  }
  if (!setKey && (rarKey === 'unique' || rarKey === 'ancientUnique')) {
    let pool = UNIQUES;
    if (Array.isArray(uniquePool) && uniquePool.length) {
      pool = UNIQUES.filter((u) => uniquePool.includes(u.key));
    }
    let candidates = pool.filter((u) => u.slots.includes(finalSlot) || (finalSlot === 'ring2' && u.slots.includes('ring1')));
    if (!candidates.length) candidates = pool;
    if (!candidates.length) {
      rarKey = 'legendary';
      rar = RARITY.legendary;
    } else {
      const u = pick(candidates);
      uniqueKey = u.key;
      if (!u.slots.includes(finalSlot)) finalSlot = u.slots[0];
      const scale = rarKey === 'ancientUnique' ? 1.25 : 1;
      affixes = Object.entries(u.affixes).map(([stat, value]) => ({
        stat, value: Math.round(Number(value) * scale * 1000) / 1000
      }));
    }
  }
  if (!setKey && !uniqueKey) {
    affixes = makeAffixes(finalSlot, rar.affixes, ilvl);
  }

  const base = baseItem(finalSlot, ilvl, rarKey);
  let name = buildName(finalSlot, rarKey, setKey, uniqueKey);
  if (rarKey === 'ancientSet') name = '太古·' + name;
  if (rarKey === 'ancientUnique' && uniqueKey) name = '太古·' + name;
  const reqLevel = Math.max(1, Math.min(60, Math.floor(ilvl * 0.55)));
  const affixValue = affixes.reduce((s, a) => s + Math.abs(a.value), 0);
  const sockets = rollSockets(rarKey);
  const sellPrice = Math.round(rar.sell + ilvl * 2 + affixValue * 0.6 + sockets * 12);

  return {
    slot: finalSlot, name, rarity: rarKey, ilvl, reqLevel, base, affixes,
    setKey, uniqueKey, sockets, gems: new Array(sockets).fill(null), sellPrice
  };
}

// ---------------- 宝石 / 符文 ----------------
function gemValue(def, tier) {
  const raw = def.base + def.per * tier;
  if (def.fmt === 'pct') return Math.round(raw * 1000) / 1000;
  return Math.round(raw);
}

function generateGem({ tier, kind } = {}) {
  const t = cap(Math.round(tier || 1), 1, 5);
  const useRune = kind === 'rune' || (kind !== 'gem' && Math.random() < 0.28);
  const def = useRune ? pick(Object.values(RUNE_TYPES)) : pick(Object.values(GEM_TYPES));
  return {
    kind: def.kind,
    type: def.key,
    tier: t,
    name: `${def.name} ${GEM_TIER_NAME[t - 1]}`,
    stat: def.stat,
    value: gemValue(def, t),
    fmt: def.fmt,
    color: def.color
  };
}

function gemSellPrice(gem) {
  const tier = Math.max(1, Math.min(5, Number(gem && gem.tier) || 1));
  const base = Math.round(20 * Math.pow(1.9, tier - 1));
  return Math.round(base * (gem && gem.kind === 'rune' ? 1.6 : 1));
}

function gemView(gem) {
  if (!gem) return null;
  const stat = canonicalStat(gem.stat);
  const info = AFFIX_INFO[stat] || { name: stat, fmt: gem.fmt || 'flat' };
  const value = gem.stat === 'resist' ? Number(gem.value) / 100 : gem.value;
  return {
    id: gem.id || null,
    kind: gem.kind, type: gem.type, tier: gem.tier, name: gem.name,
    stat, statName: info.name, value,
    fmt: gem.fmt || info.fmt || 'flat', color: gem.color,
    sellPrice: gemSellPrice(gem)
  };
}

// ---------------- 属性聚合 ----------------
function passiveBonus(classKey, ranks) {
  const out = {};
  const list = SKILLS[classKey] || [];
  for (const sk of list) {
    if (sk.type !== 'passive') continue;
    const r = ranks[sk.id] || 0;
    if (!r) continue;
    out[sk.stat] = (out[sk.stat] || 0) + sk.per * r;
  }
  return out;
}

function applyStat(out, stat, value) {
  const key = canonicalStat(stat);
  if (typeof out[key] !== 'number') return;
  const n = Number(value);
  if (!Number.isFinite(n)) return;
  // 旧版“全抗”是点数，新版统一为 0-1 比例
  out[key] += stat === 'resist' ? n / 100 : n;
}

// D2 式抗性：下限 -100，软上限 75
function clampRes(pct) {
  return Math.max(-100, Math.min(75, Math.round(pct)));
}

function computeStats(hero, equipped, ranks) {
  const cls = CLASSES[hero.class] || CLASSES.barbarian;
  const lv = Math.max(1, hero.level || 1);
  const out = {
    str: 0, dex: 0, vit: 0, enr: 0,
    life: 0, lifePct: 0, mana: 0, manaPct: 0,
    defense: 0, defensePct: 0,
    attackRating: 0, attackRatingPct: 0,
    dmgPct: 0, dmgFlat: 0, dmgFire: 0, dmgCold: 0, dmgLtng: 0, dmgPois: 0,
    resAll: 0, resFire: 0, resCold: 0, resLtng: 0, resPois: 0,
    blockPct: 0, critPct: cls.base.crit, critDmg: cls.base.critDmg,
    ias: 0, fcr: 0, fhr: 0, frw: 0,
    lifeSteal: cls.base.lifeSteal, manaSteal: 0, thorns: 0,
    goldFind: 0, magicFind: 0,
    cdReduction: cls.base.cdReduction, skillPowerPct: cls.base.skillPower - 1, dodge: cls.base.dodge,
    damageReduction: 0
  };

  // 武器伤害（未装备武器时用空手基础值）
  let wMin = 2;
  let wMax = 4;
  for (const item of equipped) {
    if (!item) continue;
    const b = item.base || {};
    if (item.slot === 'weapon') {
      if (b.dmgMin && b.dmgMax) {
        wMin = Number(b.dmgMin);
        wMax = Number(b.dmgMax);
      } else if (b.damage) {
        const d = Number(b.damage);
        wMin = Math.max(2, Math.round(d * 0.85));
        wMax = Math.max(wMin + 1, Math.round(d * 1.15));
      }
    }
    out.defense += Number(b.defense || b.armor || 0);
    for (const a of item.affixes || []) applyStat(out, a.stat, a.value);
    for (const gem of item.gems || []) {
      if (!gem || !gem.stat) continue;
      applyStat(out, gem.stat, gem.value);
    }
  }
  const passives = passiveBonus(hero.class, ranks || {});
  for (const [stat, value] of Object.entries(passives)) applyStat(out, stat, value);

  // 佣兵常驻加成
  const merc = hero.mercenary;
  if (merc && MERCENARIES[merc.type]) {
    for (const [stat, value] of Object.entries(MERCENARIES[merc.type].bonus || {})) {
      applyStat(out, stat, value);
    }
  }

  // 巅峰等级加成
  const paragon = Math.max(0, Math.min(300, Number(hero.paragon_level) || 0));
  out.dmgPct += PARAGON_PER_LEVEL.dmgPct * paragon;
  out.lifePct += PARAGON_PER_LEVEL.lifePct * paragon;
  out.defensePct += PARAGON_PER_LEVEL.defensePct * paragon;
  out.critDmg += PARAGON_PER_LEVEL.critDmg * paragon;

  // 套装
  const setCount = {};
  for (const item of equipped) {
    if (item && item.setKey) setCount[item.setKey] = (setCount[item.setKey] || 0) + 1;
  }
  const activeSets = [];
  for (const [key, count] of Object.entries(setCount)) {
    const set = SETS[key];
    if (!set) continue;
    const active = [];
    for (const [need, bonus] of Object.entries(set.bonuses)) {
      if (count >= Number(need)) {
        for (const [stat, value] of Object.entries(bonus)) applyStat(out, stat, value);
        active.push(Number(need));
      }
    }
    activeSets.push({ key, name: set.name, count, active, desc: set.desc });
  }

  // 四维：职业基础 + 加点 + 装备
  const attrs = {
    base: { ...cls.attrs },
    alloc: {
      str: Number(hero.str) || 0,
      dex: Number(hero.dex) || 0,
      vit: Number(hero.vit) || 0,
      enr: Number(hero.enr) || 0
    },
    gear: { str: out.str, dex: out.dex, vit: out.vit, enr: out.enr }
  };
  attrs.str = cls.attrs.str + attrs.alloc.str + out.str;
  attrs.dex = cls.attrs.dex + attrs.alloc.dex + out.dex;
  attrs.vit = cls.attrs.vit + attrs.alloc.vit + out.vit;
  attrs.enr = cls.attrs.enr + attrs.alloc.enr + out.enr;

  const maxHp = Math.round((cls.hpAdd + attrs.vit * cls.lifePerVit + (lv - 1) * cls.lifePerLevel + out.life) * (1 + out.lifePct));
  const maxMana = Math.round((10 + attrs.enr * cls.manaPerEnr + (lv - 1) * cls.manaPerLevel + out.mana) * (1 + out.manaPct));

  // D2 式主属性：野蛮人/圣骑士/德鲁伊吃力量，亚马逊/刺客吃敏捷，法系吃精力
  const dmgAttr = cls.dmgAttr || 'str';
  const attrValue = attrs[dmgAttr] || attrs.str;
  const attrMul = 1 + attrValue * (cls.dmgPerPoint || 0.01);
  const minDmg = Math.max(1, Math.round(wMin * (1 + out.dmgPct) * attrMul + out.dmgFlat));
  const maxDmg = Math.max(minDmg + 1, Math.round(wMax * (1 + out.dmgPct) * attrMul + out.dmgFlat));
  const weaponDamage = Math.round(((minDmg + maxDmg) / 2) * 10) / 10;
  const elementDamage = {
    fire: Math.round(out.dmgFire),
    cold: Math.round(out.dmgCold),
    ltng: Math.round(out.dmgLtng),
    pois: Math.round(out.dmgPois)
  };

  const defense = Math.round((out.defense + 20 + lv * 5) * (1 + out.defensePct));
  const attackRating = Math.round((30 + lv * 4 + attrs.dex * 5 + out.attackRating) * (1 + out.attackRatingPct));

  const hasShield = equipped.some((i) => i && i.slot === 'offhand');
  const blockRaw = hasShield
    ? Math.min(60, (cls.blockBase + out.blockPct * 100) * attrs.dex / Math.max(1, lv * 1.5))
    : 0;
  const block = Math.round(blockRaw * 10) / 10;

  const res = {
    fire: clampRes((out.resAll + out.resFire) * 100),
    cold: clampRes((out.resAll + out.resCold) * 100),
    ltng: clampRes((out.resAll + out.resLtng) * 100),
    pois: clampRes((out.resAll + out.resPois) * 100)
  };

  const ias = Math.min(1.2, out.ias);
  const attackInterval = Math.max(0.2, 1 / (1.15 * (1 + ias)));
  const dr = Math.min(0.98, out.damageReduction);
  const critChance = Math.min(0.75, out.critPct);
  const avgElement = (elementDamage.fire + elementDamage.cold + elementDamage.ltng + elementDamage.pois) / 4;
  const avgDamage = (minDmg + maxDmg) / 2 + avgElement;
  const critFactor = 1 + critChance * (out.critDmg - 1);
  const dps = Math.round((avgDamage * critFactor * (1 + out.skillPowerPct)) / attackInterval * 10) / 10;
  const hitChance = Math.max(0.2, Math.min(0.98, attackRating / (attackRating + 20 + lv * 8 + 50)));
  const armorReduction = Math.min(0.65, defense / (defense + 3000));
  const magicReduction = (res.fire + res.cold + res.ltng + res.pois) / 400;
  const stamina = Math.round(10 + attrs.vit * 1.2 + lv * 0.8);
  const classSkills = SKILLS[hero.class] || [];
  const learnedActive = classSkills.filter((s) => s.type === 'active' && (ranks[s.id] || 0) > 0).length;
  const totalActive = classSkills.filter((s) => s.type === 'active').length;

  return {
    level: lv, classKey: hero.class,
    attrs,
    maxHp, maxMana,
    attack: 0, weaponDamage,
    damageMin: minDmg, damageMax: maxDmg, elementDamage,
    armor: defense, defense,
    attackRating,
    block, blockChance: Math.min(0.6, blockRaw / 100),
    resist: 0,
    res,
    dr, damageReduction: dr,
    crit: critChance, critDmg: out.critDmg,
    dps, hitChance,
    armorReduction, magicReduction, stamina,
    elementalDodge: Math.min(0.6, out.dodge),
    learnedActive, totalActive,
    atkSpeedPct: Math.round(ias * 1000) / 1000,
    ias: Math.round(ias * 1000) / 1000,
    attackInterval: Math.round(attackInterval * 1000) / 1000,
    fcr: out.fcr, fhr: out.fhr, frw: out.frw,
    skillPower: 1 + out.skillPowerPct,
    lifeSteal: out.lifeSteal, manaSteal: out.manaSteal, thorns: out.thorns,
    goldFind: out.goldFind, magicFind: out.magicFind,
    cdReduction: Math.min(0.5, out.cdReduction),
    dodge: Math.min(0.6, out.dodge),
    moveSpeed: 1 + Math.min(0.6, out.frw),
    paragonLevel: paragon,
    activeSets
  };
}

function itemView(item) {
  const sockets = Number(item.sockets) || 0;
  const gems = [];
  for (let i = 0; i < sockets; i++) gems.push(gemView((item.gems || [])[i]));
  const base = item.base || {};
  return {
    id: item.id, slot: item.slot, slotName: SLOT_NAME[item.slot] || item.slot,
    name: item.name, rarity: item.rarity, rarityName: RARITY[item.rarity].name,
    color: RARITY[item.rarity].color, ilvl: item.ilvl, reqLevel: item.reqLevel,
    reqStr: Number(base.reqStr) || 0, reqDex: Number(base.reqDex) || 0,
    base,
    affixes: (item.affixes || []).map((a) => {
      const stat = canonicalStat(a.stat);
      const info = AFFIX_INFO[stat] || { name: stat, fmt: 'flat' };
      const value = a.stat === 'resist' ? Number(a.value) / 100 : a.value;
      return { stat, name: info.name, value, fmt: info.fmt };
    }),
    sockets, gems,
    freeSockets: gems.filter((g) => !g).length,
    setKey: item.setKey || null, setId: item.setKey ? SETS[item.setKey].name : null,
    uniqueKey: item.uniqueKey || null, sellPrice: item.sellPrice,
    equipped: !!item.equipped
  };
}

function setInfoOf(item) {
  if (!item.setKey) return null;
  const s = SETS[item.setKey];
  return { key: s.key, name: s.name, desc: s.desc, bonuses: s.bonuses };
}

module.exports = {
  rand, randInt, pick, round1, cap,
  rollRarity, rollMapRarity, generateItem, generateGem, gemSellPrice, gemView, computeStats, itemView, setInfoOf
};
