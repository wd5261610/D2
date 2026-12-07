'use strict';

const db = require('./db');
const { generateItem, generateGem, gemView, computeStats, itemView, rollMapRarity, pick, randInt, cap } = require('./items');
const {
  CLASSES, SKILLS, SETS, SETS_BY_CLASS, SLOTS, RARITY, MAPS,
  DIFFICULTIES, ACTS, canEnterMap, pocketCapacity, POCKET_MAX_LEVEL, POCKET_UPGRADE_COST,
  MAX_LEVEL, MAX_PARAGON, POTION, MERCENARIES, mercUpgradeCost,
  expNeed, paragonExpNeed
} = require('./data');

const BAG_LIMIT = db.BAG_LIMIT;
const SHOP_MS = 30 * 60 * 1000;
const SHOP_SIZE = 6;

function sanitizeName(name) {
  const s = String(name || '').replace(/[\s<>"'`\\]/g, '').slice(0, 10);
  return s || '无名者';
}

function addLoot(counts, rarity, n = 1) {
  if (!rarity) return;
  counts[rarity] = (counts[rarity] || 0) + n;
}

function lootRecordList(counts) {
  const src = counts || {};
  return Object.keys(RARITY)
    .filter((key) => src[key] > 0)
    .map((key) => ({
      key,
      name: RARITY[key].name,
      color: RARITY[key].color,
      count: src[key]
    }));
}

function mercenaryView(merc) {
  if (!merc || !MERCENARIES[merc.type]) return null;
  const def = MERCENARIES[merc.type];
  const level = Math.max(1, Number(merc.level) || 1);
  return {
    type: merc.type,
    name: def.name,
    title: def.title,
    color: def.color,
    desc: def.desc,
    level,
    maxLevel: 20,
    dmg: def.dmg,
    range: def.range,
    upgradeCost: mercUpgradeCost(level),
    bonus: def.bonus
  };
}

function emptySlots() {
  const out = {};
  for (const s of SLOTS) out[s.key] = null;
  return out;
}

async function heroPayload(hero) {
  if (!hero) return null;
  const [equippedItems, bagItems, gemRows, stashCount, pocketItems] = await Promise.all([
    db.loadEquipped(hero.id),
    db.loadItems(hero.id, 'bag'),
    db.loadGems(hero.id),
    db.countItems(hero.id, 'stash'),
    db.loadPocket(hero.id)
  ]);
  const stats = computeStats(hero, equippedItems, hero.skills);
  const equipped = emptySlots();
  for (const item of equippedItems) equipped[item.slot] = itemView(item);

  const setProgress = (SETS_BY_CLASS[hero.class] || [])
    .map((s) => {
      const count = equippedItems.filter((i) => i.setKey === s.key).length;
      return { key: s.key, name: s.name, count, desc: s.desc, color: s.color };
    });

  const maxed = hero.level >= MAX_LEVEL;
  const paragonMaxed = (hero.paragon_level || 0) >= MAX_PARAGON;
  const nextExp = maxed ? 0 : expNeed(hero.level);
  const paragonNeed = paragonMaxed ? 0 : paragonExpNeed(hero.paragon_level || 0);

  return {
    id: hero.id,
    name: hero.name,
    class: hero.class,
    className: CLASSES[hero.class] ? CLASSES[hero.class].name : hero.class,
    level: hero.level,
    exp: hero.exp,
    expNeed: nextExp,
    paragonLevel: hero.paragon_level || 0,
    paragonExp: hero.paragon_exp || 0,
    paragonNeed,
    maxLevel: MAX_LEVEL,
    maxParagon: MAX_PARAGON,
    gold: hero.gold,
    skillPoints: hero.skill_points,
    statPoints: hero.stat_points || 0,
    bestDepth: hero.best_depth,
    kills: hero.kills,
    records: {
      kills: hero.kills || 0,
      gold: hero.total_gold || 0,
      runs: hero.total_runs || 0,
      deaths: hero.total_deaths || 0,
      clears: hero.total_clears || 0,
      playSeconds: hero.play_seconds || 0,
      idleSeconds: hero.idle_seconds || 0,
      bestDepth: hero.best_depth || 0,
      gems: hero.gems_found || 0,
      loot: lootRecordList(hero.loot_stats)
    },
    potions: hero.potions || 0,
    potionAuto: hero.potion_auto !== 0,
    potionInfo: {
      healPct: POTION.healPct,
      autoThreshold: POTION.autoThreshold,
      price: POTION.price,
      maxStock: POTION.maxStock
    },
    mercenary: mercenaryView(hero.mercenary),
    mercDefs: Object.values(MERCENARIES).map((m) => ({
      key: m.key, name: m.name, title: m.title, color: m.color, desc: m.desc,
      hire: m.hire, bonus: m.bonus
    })),
    idleForward: hero.idle_forward !== 0,
    autoSell: Array.isArray(hero.auto_sell) ? hero.auto_sell : [],
    skills: hero.skills || {},
    stats,
    equipped,
    bag: bagItems.map(itemView),
    bagLimit: BAG_LIMIT,
    stashCount,
    stashLimit: db.STASH_LIMIT,
    pocket: {
      level: hero.pocket_level || 0,
      name: ['未开启', '初级口袋', '中级口袋', '高级口袋'][hero.pocket_level || 0] || '口袋',
      maxLevel: POCKET_MAX_LEVEL,
      capacity: pocketCapacity(hero.pocket_level),
      count: pocketItems.length,
      nextCost: (hero.pocket_level || 0) < POCKET_MAX_LEVEL ? POCKET_UPGRADE_COST[(hero.pocket_level || 0) + 1] : 0,
      nextCapacity: (hero.pocket_level || 0) < POCKET_MAX_LEVEL ? pocketCapacity((hero.pocket_level || 0) + 1) : 0,
      items: pocketItems.map(itemView)
    },
    gems: gemRows.map(gemView),
    setProgress,
    difficulties: Object.values(DIFFICULTIES).map((d) => ({
      key: d.key, name: d.name, color: d.color,
      reqLevel: d.reqLevel, reqParagon: d.reqParagon || 0,
      unlocked: hero.level >= d.reqLevel && (hero.paragon_level || 0) >= (d.reqParagon || 0)
    })),
    acts: ACTS,
    maps: MAPS.map((m) => {
      const gate = canEnterMap(hero, m);
      return {
        key: m.key, name: m.name, tag: m.tag, color: m.color, desc: m.desc,
        diff: m.diff, diffName: m.diffName, act: m.act, actName: m.actName,
        areaLevel: m.areaLevel, reqLevel: m.reqLevel, reqParagon: m.reqParagon,
        rooms: m.rooms, tier: m.tier,
        gemChance: m.gemChance, goldMul: m.goldMul, xpMul: m.xpMul,
        dropChance: m.dropChance, slots: m.slots,
        unlocked: gate.unlocked, lockReason: gate.reason
      };
    }),
    shop: await getShop(hero)
  };
}

// ---------------- 赌博式商店 ----------------
function shopCost(rerolls) {
  return Math.min(400, 40 + (Number(rerolls) || 0) * 30);
}

// 商店与掉落共用同一套门槛：60 级前不会出现套装 / 暗金 / 太古
function weightedRarity(level) {
  const d = Math.max(1, Number(level) || 1);
  const weights = d < 60
    ? { common: Math.max(12, 48 - d * 0.5), magic: 34, rare: 14 + d * 0.4, legendary: 1.5 + d * 0.03 }
    : { common: 10, magic: 30, rare: 38, legendary: 15, set: 6, unique: 4, ancientLegendary: 0.22, ancientUnique: 0.07, ancientSet: 0.025 };
  let total = Object.values(weights).reduce((s, w) => s + w, 0);
  let r = Math.random() * total;
  for (const [key, w] of Object.entries(weights)) {
    r -= w;
    if (r <= 0) return key;
  }
  return 'common';
}

function shopEntryFromLoot(hero) {
  const ilvl = cap(Math.round(hero.level * 2 + randInt(-2, 3)), 1, 120);
  const rarity = weightedRarity(hero.level);
  const item = generateItem({ ilvl, rarity, classKey: hero.class });
  return {
    key: 's' + Math.random().toString(36).slice(2, 10),
    item,
    price: Math.round(item.sellPrice * 2.8 + 20 + ilvl * 2)
  };
}

function buildShop(hero, rerolls = 0) {
  const items = [];
  const used = new Set();
  let guard = 0;
  while (items.length < SHOP_SIZE && guard < 80) {
    guard++;
    const entry = shopEntryFromLoot(hero);
    const sig = entry.item.slot + entry.item.name + entry.item.ilvl;
    if (used.has(sig)) continue;
    used.add(sig);
    items.push(entry);
  }
  return { ts: Date.now(), rerolls: Number(rerolls) || 0, items };
}

async function getShop(hero) {
  let shop = hero.shop;
  if (!shop || !Array.isArray(shop.items) || Date.now() - (shop.ts || 0) > SHOP_MS) {
    shop = buildShop(hero, 0);
    await db.updateHero(hero.id, { shop, shop_ts: shop.ts });
    hero.shop = shop;
    hero.shop_ts = shop.ts;
  }
  const rerolls = Number(shop.rerolls) || 0;
  return {
    ts: shop.ts,
    rerolls,
    refreshCost: shopCost(rerolls),
    items: shop.items.map((entry) => ({ key: entry.key, price: entry.price, item: itemView(entry.item) }))
  };
}

async function buyShop(hero, key) {
  const shop = hero.shop;
  if (!shop || !Array.isArray(shop.items)) return { error: '商店已刷新，请重试' };
  const entry = shop.items.find((i) => i.key === key);
  if (!entry) return { error: '商品不存在' };
  const conn = await db.pool.getConnection();
  try {
    await conn.beginTransaction();
    const [heroRow] = await conn.query('SELECT gold, shop FROM heroes WHERE id = ? FOR UPDATE', [hero.id]);
    if (!heroRow.length) { await conn.rollback(); return { error: '角色不存在' }; }
    if (heroRow[0].gold < entry.price) { await conn.rollback(); return { error: '金币不足' }; }
    const currentShop = typeof heroRow[0].shop === 'string' ? JSON.parse(heroRow[0].shop) : heroRow[0].shop;
    const items = ((currentShop && currentShop.items) || []).filter((i) => i.key !== key);
    const nextShop = { ...(currentShop || {}), ts: (currentShop && currentShop.ts) || Date.now(), items };
    await conn.query('UPDATE heroes SET gold = gold - ?, shop = ? WHERE id = ?', [entry.price, JSON.stringify(nextShop), hero.id]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  hero.gold -= entry.price;
  const item = await db.insertItem(hero.id, entry.item, 'bag');
  return { ok: true, item: itemView(item) };
}

async function refreshShop(hero) {
  const current = hero.shop && Array.isArray(hero.shop.items) ? hero.shop : null;
  const rerolls = current ? (Number(current.rerolls) || 0) : 0;
  const cost = shopCost(rerolls);
  const shop = buildShop(hero, rerolls + 1);
  const [res] = await db.pool.query(
    'UPDATE heroes SET gold = gold - ?, shop = ?, shop_ts = ? WHERE id = ? AND gold >= ?',
    [cost, JSON.stringify(shop), shop.ts, hero.id, cost]
  );
  if (!res.affectedRows) return { error: `刷新需要 ${cost} 金币` };
  hero.gold -= cost;
  hero.shop = shop;
  return { ok: true, cost, rerolls: rerolls + 1, nextCost: shopCost(rerolls + 1) };
}

// ---------------- 技能 ----------------
function findSkill(classKey, skillId) {
  return (SKILLS[classKey] || []).find((s) => s.id === skillId);
}

async function allocateSkill(hero, skillId) {
  const sk = findSkill(hero.class, skillId);
  if (!sk) return { error: '技能不存在' };
  const skills = { ...(hero.skills || {}) };
  const cur = skills[skillId] || 0;
  if (cur >= 10) return { error: '该技能已满级' };
  if (hero.skill_points <= 0) return { error: '技能点不足' };
  skills[skillId] = cur + 1;
  const [res] = await db.pool.query(
    'UPDATE heroes SET skills = ?, skill_points = skill_points - 1 WHERE id = ? AND skill_points > 0',
    [JSON.stringify(skills), hero.id]
  );
  if (!res.affectedRows) return { error: '技能点不足' };
  return { ok: true, rank: cur + 1 };
}

async function resetSkills(hero) {
  const cost = 80 + hero.level * 20;
  const spent = Object.values(hero.skills || {}).reduce((s, v) => s + v, 0);
  const [res] = await db.pool.query(
    'UPDATE heroes SET gold = gold - ?, skills = ?, skill_points = skill_points + ? WHERE id = ? AND gold >= ?',
    [cost, JSON.stringify({}), spent, hero.id, cost]
  );
  if (!res.affectedRows) return { error: `洗点需要 ${cost} 金币` };
  return { ok: true, refunded: spent, cost };
}

// ---------------- 离线挂机收益 ----------------
function grantParagon(hero, amount) {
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

function grantExp(hero, amount) {
  let levels = 0;
  let paragon = 0;
  if (hero.level < MAX_LEVEL) {
    hero.exp += amount;
    while (hero.level < MAX_LEVEL && hero.exp >= expNeed(hero.level)) {
      hero.exp -= expNeed(hero.level);
      hero.level++;
      hero.skill_points = (hero.skill_points || 0) + 1;
      hero.stat_points = (hero.stat_points || 0) + 5;
      levels++;
    }
    if (hero.level >= MAX_LEVEL) {
      const overflow = hero.exp;
      hero.exp = 0;
      if (overflow > 0) paragon += grantParagon(hero, overflow);
    }
  } else {
    hero.exp = 0;
    paragon += grantParagon(hero, amount);
  }
  return { levels, paragon };
}

async function collectOffline(hero) {
  if (!hero || !hero.idle_on || !hero.idle_last) return null;
  const rawSeconds = Math.floor((Date.now() - hero.idle_last) / 1000);
  if (rawSeconds < 60) {
    await db.updateHero(hero.id, { idle_on: 0, idle_last: 0 });
    hero.idle_on = 0;
    hero.idle_last = 0;
    return null;
  }
  const seconds = Math.min(rawSeconds, 8 * 3600);
  const map = MAPS.find((m) => m.key === hero.idle_map) || MAPS[0];
  const minutes = seconds / 60;
  const gold = Math.floor(430 * map.goldMul * minutes * 0.55);
  const xp = Math.floor(780 * map.xpMul * minutes * 0.55);
  const itemRolls = Math.min(40, Math.floor(1.05 * map.dropMul * minutes * 0.55));
  const gemRolls = Math.min(20, Math.floor(0.15 * (1 + map.tier * 0.5) * minutes * 0.55));
  const gains = grantExp(hero, xp);

  const [bagRows] = await db.pool.query(
    "SELECT COUNT(*) AS n FROM items WHERE hero_id = ? AND location = 'bag' AND equipped = 0",
    [hero.id]
  );
  let space = Math.max(0, BAG_LIMIT - bagRows[0].n);
  const kept = [];
  let overflow = 0;
  let overflowGold = 0;
  let autoSold = 0;
  let autoSoldGold = 0;
  const autoSell = new Set(Array.isArray(hero.auto_sell) ? hero.auto_sell : []);
  const lootCounts = { ...(hero.loot_stats || {}) };
  const ilvlBase = Math.round(map.ilvlBase + map.ilvlPerRoom * 6);
  for (let i = 0; i < itemRolls; i++) {
    const ilvl = Math.max(1, ilvlBase + randInt(-3, 3));
    const item = generateItem({
      ilvl, rarity: rollMapRarity(map, hero.level, 0), classKey: hero.class,
      slotPool: map.slots, uniquePool: map.uniquePool, setPool: map.setPool
    });
    addLoot(lootCounts, item.rarity);
    if (autoSell.has(item.rarity)) {
      autoSold++;
      autoSoldGold += item.sellPrice;
      continue;
    }
    if (space > 0) {
      kept.push(item);
      space--;
    } else {
      overflow++;
      overflowGold += item.sellPrice;
    }
  }
  const gems = [];
  for (let i = 0; i < gemRolls; i++) {
    gems.push(generateGem({ tier: randInt(map.gemMin || 1, map.gemMax || 2) }));
  }
  const totalGold = gold + overflowGold + autoSoldGold;

  const conn = await db.pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `UPDATE heroes SET gold = gold + ?, level = ?, exp = ?, skill_points = ?, stat_points = ?,
       paragon_level = ?, paragon_exp = ?, idle_on = 0, idle_last = 0,
       total_gold = total_gold + ?, idle_seconds = idle_seconds + ?, gems_found = gems_found + ?,
       loot_stats = ? WHERE id = ?`,
      [totalGold, hero.level, hero.exp, hero.skill_points, hero.stat_points || 0,
        hero.paragon_level || 0, hero.paragon_exp || 0,
        totalGold, seconds, gems.length, JSON.stringify(lootCounts), hero.id]
    );
    for (const item of kept) {
      await conn.query(
        `INSERT INTO items (hero_id, slot, name, rarity, ilvl, req_level, base, affixes, set_key, unique_key, sockets, gems, sell_price, equipped, location)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'bag')`,
        [hero.id, item.slot, item.name, item.rarity, item.ilvl, item.reqLevel,
          JSON.stringify(item.base), JSON.stringify(item.affixes), item.setKey, item.uniqueKey,
          item.sockets || 0, JSON.stringify(item.gems || []), item.sellPrice]
      );
    }
    for (const gem of gems) {
      await conn.query(
        'INSERT INTO gems (hero_id, kind, type, tier, name, stat, value, fmt, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [hero.id, gem.kind, gem.type, gem.tier, gem.name, gem.stat, gem.value, gem.fmt || 'flat', gem.color]
      );
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }

  hero.gold += totalGold;
  hero.idle_on = 0;
  hero.idle_last = 0;
  hero.total_gold = (hero.total_gold || 0) + totalGold;
  hero.idle_seconds = (hero.idle_seconds || 0) + seconds;
  hero.gems_found = (hero.gems_found || 0) + gems.length;
  hero.loot_stats = lootCounts;
  return {
    seconds, capped: rawSeconds > 8 * 3600,
    mapKey: map.key, mapName: map.name,
    gold: totalGold, baseGold: gold, xp,
    levels: gains.levels, paragon: gains.paragon,
    itemCount: kept.length, overflow, overflowGold, autoSold, autoSoldGold,
    items: kept.slice(0, 12).map((i) => ({
      name: i.name, rarity: i.rarity, rarityName: RARITY[i.rarity].name,
      color: RARITY[i.rarity].color, slot: i.slot, ilvl: i.ilvl
    })),
    gemCount: gems.length,
    gems: gems.slice(0, 12).map((g) => gemView(g))
  };
}

// ---------------- 结算 ----------------
async function finalizeRun(hero, result) {
  const [bagRows] = await db.pool.query(
    "SELECT COUNT(*) AS n FROM items WHERE hero_id = ? AND location = 'bag' AND equipped = 0",
    [hero.id]
  );
  const bagCount = bagRows[0].n;
  const space = Math.max(0, BAG_LIMIT - bagCount);
  const lootCounts = { ...(hero.loot_stats || {}) };
  for (const it of result.loot || []) addLoot(lootCounts, it.rarity);
  const seconds = Math.max(0, Math.round(Number(result.seconds) || 0));
  const idleSeconds = result.idle ? seconds : 0;
  const potionsUsed = Math.max(0, Math.round(Number(result.potionsUsed) || 0));
  const autoSell = new Set(Array.isArray(result.autoSell) ? result.autoSell : []);
  let candidates = result.loot;
  let autoSold = 0;
  let autoSoldGold = 0;
  if (autoSell.size) {
    candidates = [];
    for (const it of result.loot) {
      if (autoSell.has(it.rarity)) {
        autoSold++;
        autoSoldGold += it.sellPrice || 0;
      } else {
        candidates.push(it);
      }
    }
  }
  const keep = candidates.slice(0, space);
  const overflow = candidates.slice(space);
  const overflowGold = overflow.reduce((s, it) => s + it.sellPrice, 0);
  const totalGold = result.goldGained + overflowGold + autoSoldGold;

  const conn = await db.pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `UPDATE heroes SET gold = gold + ?, level = ?, exp = ?, skill_points = ?, stat_points = ?,
       kills = ?, best_depth = GREATEST(best_depth, ?), paragon_level = ?, paragon_exp = ?,
       total_gold = total_gold + ?, total_runs = total_runs + 1,
       total_deaths = total_deaths + ?, total_clears = total_clears + ?,
       play_seconds = play_seconds + ?, idle_seconds = idle_seconds + ?,
       gems_found = gems_found + ?, loot_stats = ?, potions = GREATEST(0, potions - ?) WHERE id = ?`,
      [totalGold, hero.level, hero.exp, hero.skill_points, hero.stat_points || 0, hero.kills, result.room,
        hero.paragon_level || 0, hero.paragon_exp || 0,
        totalGold, result.reason === 'death' ? 1 : 0, result.reason === 'clear' ? 1 : 0,
        seconds, idleSeconds, (result.gems || []).length, JSON.stringify(lootCounts), potionsUsed, hero.id]
    );
    for (const item of keep) {
      await conn.query(
        `INSERT INTO items (hero_id, slot, name, rarity, ilvl, req_level, base, affixes, set_key, unique_key, sockets, gems, sell_price, equipped, location)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'bag')`,
        [hero.id, item.slot, item.name, item.rarity, item.ilvl, item.reqLevel,
          JSON.stringify(item.base), JSON.stringify(item.affixes), item.setKey, item.uniqueKey,
          item.sockets || 0, JSON.stringify(item.gems || []), item.sellPrice]
      );
    }
    for (const gem of result.gems || []) {
      await conn.query(
        'INSERT INTO gems (hero_id, kind, type, tier, name, stat, value, fmt, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [hero.id, gem.kind, gem.type, gem.tier, gem.name, gem.stat, gem.value, gem.fmt || 'flat', gem.color]
      );
    }
    await conn.commit();
  } catch (e) {    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }

  const gemList = (result.gems || []).map((g) => gemView(g));
  return {
    reason: result.reason,
    mapKey: result.mapKey,
    mapName: result.mapName,
    room: result.room,
    maxRooms: result.maxRooms,
    kills: result.kills,
    goldGained: totalGold,
    goldRaw: result.goldRaw,
    clearBonus: result.clearBonus || 0,
    levelsGained: result.levelsGained,
    paragonGained: result.paragonGained || 0,
    heroLevel: result.heroLevel,
    heroParagon: result.heroParagon,
    autoSold,
    autoSoldGold,
    loot: keep.map((i) => ({
      name: i.name, rarity: i.rarity, rarityName: RARITY[i.rarity].name,
      color: RARITY[i.rarity].color, slot: i.slot, ilvl: i.ilvl
    })),
    gems: gemList,
    overflow: overflow.length,
    overflowGold,
    seconds,
    potions: Math.max(0, (hero.potions || 0) - potionsUsed),
    potionsUsed
  };
}

// ---------------- 药水 ----------------
async function buyPotions(hero, count) {
  const n = Math.max(1, Math.min(POTION.bulk[POTION.bulk.length - 1], Math.floor(Number(count) || 1)));
  const stock = Number(hero.potions) || 0;
  if (stock >= POTION.maxStock) return { error: '药水已备满' };
  const buyCount = Math.min(n, POTION.maxStock - stock);
  const cost = buyCount * POTION.price;
  const [res] = await db.pool.query(
    'UPDATE heroes SET gold = gold - ?, potions = potions + ? WHERE id = ? AND gold >= ?',
    [cost, buyCount, hero.id, cost]
  );
  if (!res.affectedRows) return { error: `购买需要 ${cost} 金币` };
  return { ok: true, count: buyCount, cost, total: stock + buyCount };
}

async function setPotionAuto(hero, enabled) {
  const value = enabled ? 1 : 0;
  await db.pool.query('UPDATE heroes SET potion_auto = ? WHERE id = ?', [value, hero.id]);
  return { ok: true, enabled: !!value };
}

// ---------------- 佣兵 ----------------
async function hireMercenary(hero, type) {
  const def = MERCENARIES[type];
  if (!def) return { error: '佣兵不存在' };
  if (hero.mercenary) return { error: '当前已有佣兵，无法重复雇佣' };
  const [res] = await db.pool.query(
    'UPDATE heroes SET gold = gold - ?, mercenary = ? WHERE id = ? AND gold >= ?',
    [def.hire, JSON.stringify({ type, level: 1, hiredAt: Date.now() }), hero.id, def.hire]
  );
  if (!res.affectedRows) return { error: `雇佣需要 ${def.hire} 金币` };
  return { ok: true, mercenary: mercenaryView({ type, level: 1 }) };
}

async function upgradeMercenary(hero) {
  if (!hero.mercenary || !MERCENARIES[hero.mercenary.type]) return { error: '还没有佣兵' };
  const level = Math.max(1, Number(hero.mercenary.level) || 1);
  if (level >= 20) return { error: '佣兵已达最高等级' };
  const cost = mercUpgradeCost(level);
  const next = { ...hero.mercenary, level: level + 1 };
  const [res] = await db.pool.query(
    'UPDATE heroes SET gold = gold - ?, mercenary = ? WHERE id = ? AND gold >= ?',
    [cost, JSON.stringify(next), hero.id, cost]
  );
  if (!res.affectedRows) return { error: `升级需要 ${cost} 金币` };
  return { ok: true, level: next.level, cost };
}

async function dismissMercenary(hero) {
  if (!hero.mercenary) return { error: '还没有佣兵' };
  await db.pool.query('UPDATE heroes SET mercenary = NULL WHERE id = ?', [hero.id]);
  return { ok: true };
}

// ---------------- 口袋 ----------------
async function upgradePocket(hero) {
  const level = Number(hero.pocket_level) || 0;
  if (level >= POCKET_MAX_LEVEL) return { error: '口袋已达最高等级' };
  const cost = POCKET_UPGRADE_COST[level + 1];
  const r = await db.upgradePocket(hero.id, cost);
  if (r.error) return r;
  hero.pocket_level = level + 1;
  return { ok: true, level: level + 1, capacity: pocketCapacity(level + 1), cost };
}

module.exports = {
  BAG_LIMIT, sanitizeName, shopCost,
  heroPayload, getShop, buyShop, refreshShop,
  allocateSkill, resetSkills, finalizeRun, collectOffline,
  buyPotions, setPotionAuto, hireMercenary, upgradeMercenary, dismissMercenary,
  upgradePocket
};
