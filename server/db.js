'use strict';

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

function loadEnv() {
  const file = path.join(__dirname, '..', '.env');
  const env = {};
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) env[m[1]] = m[2];
    }
  }
  return { ...env, ...process.env };
}

const env = loadEnv();

const BAG_LIMIT = 120;
const MAX_SLOTS = 3;

const pool = mysql.createPool({
  host: env.DB_HOST || '127.0.0.1',
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER || 'dotfall',
  password: env.DB_PASS || '',
  database: env.DB_NAME || 'dotfall',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  timezone: '+08:00'
});

async function ensureColumn(table, column, ddl) {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
    [table, column]
  );
  if (!rows[0].n) await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN ${ddl}`);
}

async function initSchema() {
  const stmts = [
    `CREATE TABLE IF NOT EXISTS accounts (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      device_id VARCHAR(64) NOT NULL,
      active_hero_id INT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uk_device (device_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS heroes (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      account_id INT UNSIGNED NOT NULL,
      name VARCHAR(24) NOT NULL,
      class VARCHAR(16) NOT NULL,
      level INT NOT NULL DEFAULT 1,
      exp INT NOT NULL DEFAULT 0,
      gold INT NOT NULL DEFAULT 0,
      skill_points INT NOT NULL DEFAULT 0,
      skills JSON NULL,
      best_depth INT NOT NULL DEFAULT 0,
      kills INT NOT NULL DEFAULT 0,
      shop JSON NULL,
      shop_ts BIGINT NOT NULL DEFAULT 0,
      idle_on TINYINT NOT NULL DEFAULT 0,
      idle_map VARCHAR(32) NULL,
      idle_last BIGINT NOT NULL DEFAULT 0,
      pocket_level INT NOT NULL DEFAULT 0,
      idle_forward TINYINT NOT NULL DEFAULT 1,
      auto_sell JSON NULL,
      paragon_level INT NOT NULL DEFAULT 0,
      paragon_exp INT NOT NULL DEFAULT 0,
      potions INT NOT NULL DEFAULT 0,
      potion_auto TINYINT NOT NULL DEFAULT 1,
      mercenary JSON NULL,
      total_gold BIGINT NOT NULL DEFAULT 0,
      total_runs INT NOT NULL DEFAULT 0,
      total_deaths INT NOT NULL DEFAULT 0,
      total_clears INT NOT NULL DEFAULT 0,
      play_seconds BIGINT NOT NULL DEFAULT 0,
      idle_seconds BIGINT NOT NULL DEFAULT 0,
      gems_found INT NOT NULL DEFAULT 0,
      loot_stats JSON NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_account (account_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS items (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      hero_id INT UNSIGNED NULL,
      slot VARCHAR(12) NOT NULL,
      name VARCHAR(64) NOT NULL,
      rarity VARCHAR(12) NOT NULL,
      ilvl INT NOT NULL,
      req_level INT NOT NULL,
      base JSON NULL,
      affixes JSON NULL,
      set_key VARCHAR(24) NULL,
      unique_key VARCHAR(24) NULL,
      sockets TINYINT NOT NULL DEFAULT 0,
      gems JSON NULL,
      sell_price INT NOT NULL DEFAULT 0,
      equipped TINYINT NOT NULL DEFAULT 0,
      location VARCHAR(12) NOT NULL DEFAULT 'bag',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_hero (hero_id, location),
      KEY idx_auction (location)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS gems (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      hero_id INT UNSIGNED NOT NULL,
      kind VARCHAR(8) NOT NULL,
      type VARCHAR(16) NOT NULL,
      tier TINYINT NOT NULL DEFAULT 1,
      name VARCHAR(48) NOT NULL,
      stat VARCHAR(24) NOT NULL,
      value DOUBLE NOT NULL DEFAULT 0,
      fmt VARCHAR(8) NOT NULL DEFAULT 'flat',
      color VARCHAR(12) NOT NULL DEFAULT '#ffffff',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_hero (hero_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS auctions (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      item_id INT UNSIGNED NOT NULL,
      seller_hero_id INT UNSIGNED NOT NULL,
      price INT NOT NULL,
      status VARCHAR(12) NOT NULL DEFAULT 'active',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      PRIMARY KEY (id),
      KEY idx_status (status, expires_at),
      KEY idx_seller (seller_hero_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  ];
  for (const sql of stmts) await pool.query(sql);

  // 兼容旧库
  await ensureColumn('heroes', 'paragon_level', 'paragon_level INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'paragon_exp', 'paragon_exp INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'idle_on', 'idle_on TINYINT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'idle_map', 'idle_map VARCHAR(32) NULL');
  await ensureColumn('heroes', 'pocket_level', 'pocket_level INT NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE heroes MODIFY COLUMN idle_map VARCHAR(32) NULL');
  await ensureColumn('heroes', 'idle_last', 'idle_last BIGINT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'idle_forward', 'idle_forward TINYINT NOT NULL DEFAULT 1');
  await ensureColumn('heroes', 'auto_sell', 'auto_sell JSON NULL');
  await ensureColumn('heroes', 'str', 'str INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'dex', 'dex INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'vit', 'vit INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'enr', 'enr INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'stat_points', 'stat_points INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'attr_migrated', 'attr_migrated TINYINT NOT NULL DEFAULT 0');
  await ensureColumn('items', 'sockets', 'sockets TINYINT NOT NULL DEFAULT 0');
  await ensureColumn('items', 'gems', 'gems JSON NULL');
  // 药水 / 佣兵 / 累计统计
  await ensureColumn('heroes', 'potions', 'potions INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'potion_auto', 'potion_auto TINYINT NOT NULL DEFAULT 1');
  await ensureColumn('heroes', 'mercenary', 'mercenary JSON NULL');
  await ensureColumn('heroes', 'total_gold', 'total_gold BIGINT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'total_runs', 'total_runs INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'total_deaths', 'total_deaths INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'total_clears', 'total_clears INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'play_seconds', 'play_seconds BIGINT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'idle_seconds', 'idle_seconds BIGINT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'gems_found', 'gems_found INT NOT NULL DEFAULT 0');
  await ensureColumn('heroes', 'loot_stats', 'loot_stats JSON NULL');
  await ensureColumn('accounts', 'active_hero_id', 'active_hero_id INT UNSIGNED NULL');

  // 多存档位：原 1:1 唯一键改为普通索引
  const [ukRows] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = 'heroes' AND index_name = 'uk_account'`
  );
  if (ukRows[0].n) await pool.query('ALTER TABLE heroes DROP INDEX uk_account');
  const [idxRows] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = 'heroes' AND index_name = 'idx_account'`
  );
  if (!idxRows[0].n) await pool.query('ALTER TABLE heroes ADD INDEX idx_account (account_id)');

  // 新品质 key 更长（ancientLegendary / ancientUnique）
  await pool.query('ALTER TABLE items MODIFY COLUMN rarity VARCHAR(24) NOT NULL');

  // 旧数据修复：已穿戴装备必须移出背包并占用装备位
  await pool.query("UPDATE items SET location = 'equip' WHERE equipped = 1 AND location = 'bag'");

  // 属性系统迁移：按已有等级一次性补发 5 点/级
  await pool.query(
    'UPDATE heroes SET stat_points = stat_points + GREATEST(0, (level - 1) * 5), attr_migrated = 1 WHERE attr_migrated = 0'
  );

  // 旧职业迁移到 D2 职业，并重置技能、退还已投入技能点
  const { SKILLS } = require('./data');
  const legacyClasses = { warrior: 'barbarian', mage: 'sorceress', ranger: 'amazon' };
  for (const [oldKey, newKey] of Object.entries(legacyClasses)) {
    const [rows] = await pool.query('SELECT id, skills, skill_points FROM heroes WHERE class = ?', [oldKey]);
    for (const row of rows) {
      const skills = parseJson(row.skills) || {};
      const spent = Object.values(skills).reduce((sum, v) => sum + Number(v || 0), 0);
      const list = SKILLS[newKey] || [];
      const first = list.find((s) => s.type === 'active') || list[0];
      const next = first ? { [first.id]: 1 } : {};
      const refund = Math.max(0, spent - (first ? 1 : 0));
      await pool.query(
        'UPDATE heroes SET class = ?, skills = ?, skill_points = skill_points + ? WHERE id = ?',
        [newKey, JSON.stringify(next), refund, row.id]
      );
    }
  }
}

function parseJson(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

// ---------------- 账号 ----------------
async function findOrCreateAccount(deviceId) {
  const [rows] = await pool.query('SELECT * FROM accounts WHERE device_id = ?', [deviceId]);
  if (rows.length) {
    await pool.query('UPDATE accounts SET last_seen = NOW() WHERE id = ?', [rows[0].id]);
    return rows[0];
  }
  const [res] = await pool.query('INSERT INTO accounts (device_id) VALUES (?)', [deviceId]).catch(async (e) => {
    if (e && e.code === 'ER_DUP_ENTRY') return [null];
    throw e;
  });
  if (!res || !res.insertId) {
    const [again] = await pool.query('SELECT * FROM accounts WHERE device_id = ?', [deviceId]);
    if (again.length) return again[0];
    throw new Error('account create failed');
  }
  const [created] = await pool.query('SELECT * FROM accounts WHERE id = ?', [res.insertId]);
  return created[0];
}

// ---------------- 账号 ----------------
async function getAccountById(accountId) {
  const [rows] = await pool.query('SELECT * FROM accounts WHERE id = ?', [accountId]);
  return rows[0] || null;
}

async function setActiveHero(accountId, heroId) {
  await pool.query('UPDATE accounts SET active_hero_id = ? WHERE id = ?', [heroId, accountId]);
}

// ---------------- 英雄 ----------------
async function getHeroesByAccount(accountId) {
  const [rows] = await pool.query('SELECT * FROM heroes WHERE account_id = ? ORDER BY updated_at DESC, id DESC', [accountId]);
  return rows.map(normalizeHero);
}

async function getHeroByAccount(accountId) {
  const [rows] = await pool.query('SELECT * FROM heroes WHERE account_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1', [accountId]);
  if (!rows.length) return null;
  return normalizeHero(rows[0]);
}

function normalizeHero(row) {
  if (!row) return null;
  return {
    ...row,
    paragon_level: Number(row.paragon_level) || 0,
    paragon_exp: Number(row.paragon_exp) || 0,
    idle_on: Number(row.idle_on) || 0,
    idle_last: Number(row.idle_last) || 0,
    idle_forward: row.idle_forward == null ? 1 : Number(row.idle_forward),
    pocket_level: Number(row.pocket_level) || 0,
    auto_sell: parseJson(row.auto_sell) || [],
    str: Number(row.str) || 0,
    dex: Number(row.dex) || 0,
    vit: Number(row.vit) || 0,
    enr: Number(row.enr) || 0,
    stat_points: Number(row.stat_points) || 0,
    skills: parseJson(row.skills) || {},
    shop: parseJson(row.shop) || null,
    potions: Number(row.potions) || 0,
    potion_auto: row.potion_auto == null ? 1 : Number(row.potion_auto),
    mercenary: parseJson(row.mercenary) || null,
    total_gold: Number(row.total_gold) || 0,
    total_runs: Number(row.total_runs) || 0,
    total_deaths: Number(row.total_deaths) || 0,
    total_clears: Number(row.total_clears) || 0,
    play_seconds: Number(row.play_seconds) || 0,
    idle_seconds: Number(row.idle_seconds) || 0,
    gems_found: Number(row.gems_found) || 0,
    loot_stats: parseJson(row.loot_stats) || {}
  };
}

async function countHeroes(accountId) {
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM heroes WHERE account_id = ?', [accountId]);
  return Number(rows[0].n) || 0;
}

async function createHero(accountId, name, classKey) {
  const { SKILLS } = require('./data');
  const firstActive = (SKILLS[classKey] || []).find((s) => s.type === 'active');
  const skills = firstActive ? { [firstActive.id]: 1 } : {};
  const [res] = await pool.query(
    'INSERT INTO heroes (account_id, name, class, level, exp, gold, skill_points, stat_points, attr_migrated, skills, shop, shop_ts) VALUES (?, ?, ?, 1, 0, 0, 1, 0, 1, ?, NULL, 0)',
    [accountId, name, classKey, JSON.stringify(skills)]
  );
  return getHeroById(res.insertId);
}

async function getHeroById(id) {
  const [rows] = await pool.query('SELECT * FROM heroes WHERE id = ?', [id]);
  return normalizeHero(rows[0]);
}

async function updateHero(heroId, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => {
    const v = fields[k];
    if (k === 'skills' || k === 'shop' || k === 'loot_stats' || k === 'mercenary') {
      return v == null ? null : JSON.stringify(v);
    }
    return v;
  });
  await pool.query(`UPDATE heroes SET ${sets} WHERE id = ?`, [...values, heroId]);
}

// ---------------- 物品 ----------------
async function loadItems(heroId, location) {
  const [rows] = await pool.query(
    'SELECT * FROM items WHERE hero_id = ? AND location = ? ORDER BY id DESC',
    [heroId, location]
  );
  return rows.map(normalizeItem);
}

async function loadEquipped(heroId) {
  const [rows] = await pool.query(
    "SELECT * FROM items WHERE hero_id = ? AND location = 'equip' AND equipped = 1 ORDER BY id ASC",
    [heroId]
  );
  return rows.map(normalizeItem);
}

function normalizeItem(row) {
  const sockets = Number(row.sockets) || 0;
  let gems = parseJson(row.gems);
  if (!Array.isArray(gems)) gems = [];
  while (gems.length < sockets) gems.push(null);
  return {
    ...row,
    base: parseJson(row.base) || {},
    affixes: parseJson(row.affixes) || [],
    sockets,
    gems: gems.slice(0, sockets),
    sellPrice: Number(row.sell_price) || 0,
    reqLevel: Number(row.req_level) || 1,
    equipped: !!row.equipped
  };
}

async function getItem(id) {
  const [rows] = await pool.query('SELECT * FROM items WHERE id = ?', [id]);
  return rows[0] ? normalizeItem(rows[0]) : null;
}

async function insertItem(heroId, item, location = 'bag') {
  const [res] = await pool.query(
    `INSERT INTO items (hero_id, slot, name, rarity, ilvl, req_level, base, affixes, set_key, unique_key, sockets, gems, sell_price, equipped, location)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    [heroId, item.slot, item.name, item.rarity, item.ilvl, item.reqLevel,
      JSON.stringify(item.base), JSON.stringify(item.affixes), item.setKey, item.uniqueKey,
      item.sockets || 0, JSON.stringify(item.gems || []), item.sellPrice, location]
  );
  return getItem(res.insertId);
}

async function equipItem(itemId, heroId, targetSlot) {
  const item = await getItem(itemId);
  if (!item || item.hero_id !== heroId || item.location !== 'bag' || item.equipped) return { error: '物品不存在' };
  const hero = await getHeroById(heroId);
  if (!hero || hero.level < item.req_level) return { error: `需要等级 ${item.req_level}` };
  const { CLASSES } = require('./data');
  const cls = CLASSES[hero.class] || CLASSES.barbarian;
  const reqStr = Number(item.base && item.base.reqStr) || 0;
  const reqDex = Number(item.base && item.base.reqDex) || 0;
  const totalStr = cls.attrs.str + (hero.str || 0);
  const totalDex = cls.attrs.dex + (hero.dex || 0);
  if (totalStr < reqStr) return { error: `需要力量 ${reqStr}` };
  if (totalDex < reqDex) return { error: `需要敏捷 ${reqDex}` };

  let slot = item.slot;
  if (slot === 'ring1' || slot === 'ring2') {
    const [rings] = await pool.query(
      "SELECT slot FROM items WHERE hero_id = ? AND location = 'equip' AND equipped = 1 AND slot IN ('ring1','ring2')",
      [heroId]
    );
    const occupied = new Set(rings.map((r) => r.slot));
    if (targetSlot === 'ring1' || targetSlot === 'ring2') slot = targetSlot;
    else if (!occupied.has('ring1')) slot = 'ring1';
    else if (!occupied.has('ring2')) slot = 'ring2';
    else slot = 'ring1';
  }

  const [current] = await pool.query(
    "SELECT id FROM items WHERE hero_id = ? AND location = 'equip' AND equipped = 1 AND slot = ?",
    [heroId, slot]
  );
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let replaced = null;
    if (current.length && current[0].id !== itemId) {
      replaced = current[0].id;
      await conn.query("UPDATE items SET equipped = 0, location = 'bag' WHERE id = ?", [current[0].id]);
    }
    await conn.query("UPDATE items SET equipped = 1, location = 'equip', slot = ? WHERE id = ? AND hero_id = ?", [slot, itemId, heroId]);
    await conn.commit();
    return { ok: true, replaced, slot };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function unequipItem(itemId, heroId) {
  const item = await getItem(itemId);
  if (!item || item.hero_id !== heroId || !item.equipped || item.location !== 'equip') return { error: '物品不存在' };
  await pool.query("UPDATE items SET equipped = 0, location = 'bag' WHERE id = ? AND hero_id = ?", [itemId, heroId]);
  return { ok: true };
}

function gemRow(gem) {
  return [gem.kind, gem.type, gem.tier, gem.name, gem.stat, gem.value, gem.fmt || 'flat', gem.color];
}

async function insertGem(heroId, gem) {
  const [res] = await pool.query(
    'INSERT INTO gems (hero_id, kind, type, tier, name, stat, value, fmt, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [heroId, ...gemRow(gem)]
  );
  const [rows] = await pool.query('SELECT * FROM gems WHERE id = ?', [res.insertId]);
  return rows[0];
}

async function loadGems(heroId) {
  const [rows] = await pool.query('SELECT * FROM gems WHERE hero_id = ? ORDER BY tier DESC, id DESC', [heroId]);
  return rows;
}

async function getGem(gemId, heroId) {
  const [rows] = await pool.query('SELECT * FROM gems WHERE id = ? AND hero_id = ?', [gemId, heroId]);
  return rows[0] || null;
}

async function socketGem(heroId, gemId, itemId, index) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [gemRows] = await conn.query('SELECT * FROM gems WHERE id = ? AND hero_id = ? FOR UPDATE', [gemId, heroId]);
    if (!gemRows.length) { await conn.rollback(); return { error: '宝石不存在' }; }
    const [itemRows] = await conn.query(
      "SELECT * FROM items WHERE id = ? AND hero_id = ? AND location = 'equip' AND equipped = 1 FOR UPDATE",
      [itemId, heroId]
    );
    if (!itemRows.length) { await conn.rollback(); return { error: '只能镶嵌在已穿戴的装备上' }; }
    const item = normalizeItem(itemRows[0]);
    const sockets = item.sockets || 0;
    if (sockets <= 0) { await conn.rollback(); return { error: '该装备没有镶嵌孔' }; }
    const gems = item.gems.slice();
    while (gems.length < sockets) gems.push(null);
    let idx = Number.isInteger(index) ? index : gems.findIndex((g) => !g);
    if (idx < 0 || idx >= sockets) { await conn.rollback(); return { error: '没有空闲的镶嵌孔' }; }
    if (gems[idx]) { await conn.rollback(); return { error: '该孔位已镶嵌' }; }
    const g = gemRows[0];
    gems[idx] = { kind: g.kind, type: g.type, tier: g.tier, name: g.name, stat: g.stat, value: g.value, fmt: g.fmt, color: g.color };
    await conn.query('UPDATE items SET gems = ? WHERE id = ?', [JSON.stringify(gems), itemId]);
    await conn.query('DELETE FROM gems WHERE id = ?', [gemId]);
    await conn.commit();
    return { ok: true, index: idx, gem: gems[idx] };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function unsocketGem(heroId, itemId, index) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [itemRows] = await conn.query(
      'SELECT * FROM items WHERE id = ? AND hero_id = ? FOR UPDATE', [itemId, heroId]
    );
    if (!itemRows.length) { await conn.rollback(); return { error: '装备不存在' }; }
    const item = normalizeItem(itemRows[0]);
    const gems = item.gems.slice();
    const gem = gems[index];
    if (!gem) { await conn.rollback(); return { error: '该孔位没有宝石' }; }
    gems[index] = null;
    await conn.query('UPDATE items SET gems = ? WHERE id = ?', [JSON.stringify(gems), itemId]);
    const [res] = await conn.query(
      'INSERT INTO gems (hero_id, kind, type, tier, name, stat, value, fmt, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [heroId, ...gemRow(gem)]
    );
    await conn.commit();
    return { ok: true, gemId: res.insertId, gem };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function sellItem(itemId, heroId) {
  const item = await getItem(itemId);
  if (!item || item.hero_id !== heroId || item.location !== 'bag' || item.equipped) return { error: '无法出售该物品' };
  const price = item.sell_price;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [del] = await conn.query("DELETE FROM items WHERE id = ? AND hero_id = ? AND location = 'bag' AND equipped = 0", [itemId, heroId]);
    if (!del.affectedRows) { await conn.rollback(); return { error: '无法出售该物品' }; }
    // 镶嵌的宝石返还背包
    for (const gem of item.gems || []) {
      if (!gem) continue;
      await conn.query(
        'INSERT INTO gems (hero_id, kind, type, tier, name, stat, value, fmt, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [heroId, ...gemRow(gem)]
      );
    }
    await conn.query('UPDATE heroes SET gold = gold + ? WHERE id = ?', [price, heroId]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return { ok: true, price, gemsReturned: (item.gems || []).filter(Boolean).length };
}

function sanitizeItemIds(itemIds) {
  return [...new Set((Array.isArray(itemIds) ? itemIds : []).map(Number))]
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 300);
}

async function sellItemsBulk(heroId, itemIds) {
  const ids = sanitizeItemIds(itemIds);
  if (!ids.length) return { error: '请选择要出售的装备' };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      "SELECT * FROM items WHERE id IN (?) AND hero_id = ? AND location = 'bag' AND equipped = 0 FOR UPDATE",
      [ids, heroId]
    );
    if (!rows.length) { await conn.rollback(); return { error: '没有可出售的装备' }; }
    let gold = 0;
    let gemsReturned = 0;
    const saleIds = [];
    for (const row of rows) {
      const item = normalizeItem(row);
      gold += Number(item.sell_price) || 0;
      for (const gem of item.gems || []) {
        if (!gem) continue;
        gemsReturned++;
        await conn.query(
          'INSERT INTO gems (hero_id, kind, type, tier, name, stat, value, fmt, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [heroId, ...gemRow(gem)]
        );
      }
      saleIds.push(item.id);
    }
    await conn.query('DELETE FROM items WHERE id IN (?)', [saleIds]);
    await conn.query('UPDATE heroes SET gold = gold + ? WHERE id = ?', [gold, heroId]);
    await conn.commit();
    return { ok: true, count: saleIds.length, gold, gemsReturned };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// ---------------- 仓库 ----------------
const STASH_LIMIT = 300;

async function countItems(heroId, location) {
  const extra = location === 'bag' ? ' AND equipped = 0' : '';
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS n FROM items WHERE hero_id = ? AND location = ?${extra}`,
    [heroId, location]
  );
  return Number(rows[0].n) || 0;
}

async function loadStash(heroId) {
  return loadItems(heroId, 'stash');
}

async function stashDeposit(heroId, itemIds) {
  const ids = sanitizeItemIds(itemIds);
  if (!ids.length) return { error: '请选择要存入仓库的装备' };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      "SELECT id FROM items WHERE id IN (?) AND hero_id = ? AND location = 'bag' AND equipped = 0 FOR UPDATE",
      [ids, heroId]
    );
    if (!rows.length) { await conn.rollback(); return { error: '没有可存入仓库的装备' }; }
    const [cnt] = await conn.query(
      "SELECT COUNT(*) AS n FROM items WHERE hero_id = ? AND location = 'stash'",
      [heroId]
    );
    const space = Math.max(0, STASH_LIMIT - (Number(cnt[0].n) || 0));
    if (space <= 0) { await conn.rollback(); return { error: `仓库已满（最多 ${STASH_LIMIT} 格）` }; }
    const moveIds = rows.slice(0, space).map((r) => r.id);
    await conn.query("UPDATE items SET location = 'stash', equipped = 0 WHERE id IN (?)", [moveIds]);
    await conn.commit();
    return { ok: true, count: moveIds.length, skipped: rows.length - moveIds.length };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function stashWithdraw(heroId, itemIds) {
  const ids = sanitizeItemIds(itemIds);
  if (!ids.length) return { error: '请选择要取出的装备' };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      "SELECT id FROM items WHERE id IN (?) AND hero_id = ? AND location = 'stash' FOR UPDATE",
      [ids, heroId]
    );
    if (!rows.length) { await conn.rollback(); return { error: '仓库中没有这些装备' }; }
    const [cnt] = await conn.query(
      "SELECT COUNT(*) AS n FROM items WHERE hero_id = ? AND location = 'bag' AND equipped = 0",
      [heroId]
    );
    const space = Math.max(0, BAG_LIMIT - (Number(cnt[0].n) || 0));
    if (space <= 0) { await conn.rollback(); return { error: `背包已满（最多 ${BAG_LIMIT} 格）` }; }
    const moveIds = rows.slice(0, space).map((r) => r.id);
    await conn.query("UPDATE items SET location = 'bag' WHERE id IN (?)", [moveIds]);
    await conn.commit();
    return { ok: true, count: moveIds.length, skipped: rows.length - moveIds.length };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function stashSell(heroId, itemIds) {
  const ids = sanitizeItemIds(itemIds);
  if (!ids.length) return { error: '请选择要出售的装备' };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      "SELECT * FROM items WHERE id IN (?) AND hero_id = ? AND location = 'stash' FOR UPDATE",
      [ids, heroId]
    );
    if (!rows.length) { await conn.rollback(); return { error: '没有可出售的装备' }; }
    let gold = 0;
    let gemsReturned = 0;
    const saleIds = [];
    for (const row of rows) {
      const item = normalizeItem(row);
      gold += Number(item.sell_price) || 0;
      for (const gem of item.gems || []) {
        if (!gem) continue;
        gemsReturned++;
        await conn.query(
          'INSERT INTO gems (hero_id, kind, type, tier, name, stat, value, fmt, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [heroId, ...gemRow(gem)]
        );
      }
      saleIds.push(item.id);
    }
    await conn.query('DELETE FROM items WHERE id IN (?)', [saleIds]);
    await conn.query('UPDATE heroes SET gold = gold + ? WHERE id = ?', [gold, heroId]);
    await conn.commit();
    return { ok: true, count: saleIds.length, gold, gemsReturned };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// ---------------- 口袋 ----------------
const { pocketCapacity } = require('./data');

async function loadPocket(heroId) {
  return loadItems(heroId, 'pocket');
}

async function pocketDeposit(heroId, itemIds) {
  const ids = sanitizeItemIds(itemIds);
  if (!ids.length) return { error: '请选择要放入口袋的装备' };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [heroRows] = await conn.query('SELECT pocket_level FROM heroes WHERE id = ? FOR UPDATE', [heroId]);
    if (!heroRows.length) { await conn.rollback(); return { error: '角色不存在' }; }
    const capacity = pocketCapacity(heroRows[0].pocket_level);
    if (!capacity) { await conn.rollback(); return { error: '还没有口袋，请先在背包中升级' }; }
    const [countRows] = await conn.query(
      "SELECT COUNT(*) AS n FROM items WHERE hero_id = ? AND location = 'pocket'", [heroId]
    );
    const space = Math.max(0, capacity - (Number(countRows[0].n) || 0));
    if (space <= 0) { await conn.rollback(); return { error: `口袋已满（${capacity} 格）` }; }
    const [rows] = await conn.query(
      "SELECT id FROM items WHERE id IN (?) AND hero_id = ? AND location = 'bag' AND equipped = 0 FOR UPDATE",
      [ids, heroId]
    );
    if (!rows.length) { await conn.rollback(); return { error: '没有可放入口袋的装备' }; }
    const moveIds = rows.slice(0, space).map((r) => r.id);
    await conn.query("UPDATE items SET location = 'pocket', equipped = 0 WHERE id IN (?)", [moveIds]);
    await conn.commit();
    return { ok: true, count: moveIds.length, skipped: rows.length - moveIds.length };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function pocketWithdraw(heroId, itemIds) {
  const ids = sanitizeItemIds(itemIds);
  if (!ids.length) return { error: '请选择要取出的装备' };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      "SELECT id FROM items WHERE id IN (?) AND hero_id = ? AND location = 'pocket' FOR UPDATE",
      [ids, heroId]
    );
    if (!rows.length) { await conn.rollback(); return { error: '口袋中没有这些装备' }; }
    const [cnt] = await conn.query(
      "SELECT COUNT(*) AS n FROM items WHERE hero_id = ? AND location = 'bag' AND equipped = 0",
      [heroId]
    );
    const space = Math.max(0, BAG_LIMIT - (Number(cnt[0].n) || 0));
    if (space <= 0) { await conn.rollback(); return { error: `背包已满（最多 ${BAG_LIMIT} 格）` }; }
    const moveIds = rows.slice(0, space).map((r) => r.id);
    await conn.query("UPDATE items SET location = 'bag' WHERE id IN (?)", [moveIds]);
    await conn.commit();
    return { ok: true, count: moveIds.length, skipped: rows.length - moveIds.length };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function upgradePocket(heroId, cost) {
  const [res] = await pool.query(
    'UPDATE heroes SET gold = gold - ?, pocket_level = pocket_level + 1 WHERE id = ? AND gold >= ? AND pocket_level < 3',
    [cost, heroId, cost]
  );
  if (!res.affectedRows) return { error: '金币不足或口袋已满级' };
  return { ok: true };
}

// ---------------- 宝石出售 ----------------
async function sellGemsBulk(heroId, gemIds) {
  const sellAll = gemIds === 'all';
  const ids = sellAll ? null : sanitizeItemIds(gemIds);
  if (!sellAll && !ids.length) return { error: '请选择要出售的宝石或符文' };
  const { gemSellPrice } = require('./items');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = sellAll
      ? await conn.query('SELECT * FROM gems WHERE hero_id = ? FOR UPDATE', [heroId])
      : await conn.query('SELECT * FROM gems WHERE hero_id = ? AND id IN (?) FOR UPDATE', [heroId, ids]);
    if (!rows.length) { await conn.rollback(); return { error: '没有可出售的宝石或符文' }; }
    const gold = rows.reduce((s, g) => s + gemSellPrice(g), 0);
    const saleIds = rows.map((g) => g.id);
    await conn.query('DELETE FROM gems WHERE id IN (?)', [saleIds]);
    await conn.query('UPDATE heroes SET gold = gold + ? WHERE id = ?', [gold, heroId]);
    await conn.commit();
    return { ok: true, count: saleIds.length, gold };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// ---------------- 交易行 ----------------
async function expireAuctions() {
  const [rows] = await pool.query(
    "SELECT id, item_id, seller_hero_id FROM auctions WHERE status = 'active' AND expires_at < NOW()"
  );
  for (const row of rows) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [up] = await conn.query(
        "UPDATE auctions SET status = 'expired' WHERE id = ? AND status = 'active'", [row.id]
      );
      if (up.affectedRows) {
        await conn.query("UPDATE items SET hero_id = ?, location = 'bag' WHERE id = ?", [row.seller_hero_id, row.item_id]);
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }
}

async function listAuction(heroId, itemId, price) {
  const item = await getItem(itemId);
  if (!item || item.hero_id !== heroId || item.location !== 'bag' || item.equipped) return { error: '无法上架该物品' };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query("UPDATE items SET hero_id = NULL, location = 'auction' WHERE id = ?", [itemId]);
    const [res] = await conn.query(
      "INSERT INTO auctions (item_id, seller_hero_id, price, status, expires_at) VALUES (?, ?, ?, 'active', DATE_ADD(NOW(), INTERVAL 48 HOUR))",
      [itemId, heroId, price]
    );
    await conn.commit();
    return { ok: true, auctionId: res.insertId };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function cancelAuction(heroId, auctionId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      "SELECT * FROM auctions WHERE id = ? AND seller_hero_id = ? AND status = 'active' FOR UPDATE",
      [auctionId, heroId]
    );
    if (!rows.length) { await conn.rollback(); return { error: '挂单不存在' }; }
    await conn.query("UPDATE auctions SET status = 'cancelled' WHERE id = ?", [auctionId]);
    await conn.query("UPDATE items SET hero_id = ?, location = 'bag' WHERE id = ?", [heroId, rows[0].item_id]);
    await conn.commit();
    return { ok: true };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function buyAuction(buyerHeroId, auctionId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      "SELECT * FROM auctions WHERE id = ? AND status = 'active' FOR UPDATE", [auctionId]
    );
    if (!rows.length) { await conn.rollback(); return { error: '挂单不存在或已售出' }; }
    const auction = rows[0];
    if (auction.seller_hero_id === buyerHeroId) { await conn.rollback(); return { error: '不能购买自己的挂单' }; }
    const [buyer] = await conn.query('SELECT gold FROM heroes WHERE id = ? FOR UPDATE', [buyerHeroId]);
    if (!buyer.length || buyer[0].gold < auction.price) { await conn.rollback(); return { error: '金币不足' }; }
    const tax = Math.max(1, Math.floor(auction.price * 0.08));
    const sellerGold = auction.price - tax;
    await conn.query('UPDATE heroes SET gold = gold - ? WHERE id = ?', [auction.price, buyerHeroId]);
    await conn.query('UPDATE heroes SET gold = gold + ? WHERE id = ?', [sellerGold, auction.seller_hero_id]);
    await conn.query("UPDATE auctions SET status = 'sold' WHERE id = ?", [auctionId]);
    await conn.query("UPDATE items SET hero_id = ?, location = 'bag', equipped = 0 WHERE id = ?", [buyerHeroId, auction.item_id]);
    await conn.commit();
    return { ok: true, itemId: auction.item_id, tax };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function browseAuctions(limit = 30) {
  await expireAuctions();
  const [rows] = await pool.query(
    `SELECT a.id AS auctionId, a.price, a.created_at AS listed_at, a.expires_at, a.seller_hero_id,
            i.*, h.name AS seller_name
     FROM auctions a
     JOIN items i ON i.id = a.item_id
     JOIN heroes h ON h.id = a.seller_hero_id
     WHERE a.status = 'active'
     ORDER BY a.created_at DESC
     LIMIT ?`,
    [Number(limit)]
  );
  return rows.map((r) => ({ ...normalizeItem(r), auctionId: r.auctionId, price: r.price, sellerName: r.seller_name, expiresAt: r.expires_at }));
}

async function myAuctions(heroId) {
  await expireAuctions();
  const [rows] = await pool.query(
    `SELECT a.id AS auctionId, a.price, a.expires_at, i.*
     FROM auctions a JOIN items i ON i.id = a.item_id
     WHERE a.seller_hero_id = ? AND a.status = 'active'
     ORDER BY a.created_at DESC`,
    [heroId]
  );
  return rows.map((r) => ({ ...normalizeItem(r), auctionId: r.auctionId, price: r.price, expiresAt: r.expires_at }));
}

module.exports = {
  pool, env, initSchema, BAG_LIMIT, STASH_LIMIT, MAX_SLOTS,
  findOrCreateAccount, getAccountById, setActiveHero,
  getHeroByAccount, getHeroesByAccount, countHeroes, getHeroById, createHero, updateHero,
  loadItems, loadEquipped, getItem, insertItem, equipItem, unequipItem, sellItem, sellItemsBulk,
  countItems, loadStash, stashDeposit, stashWithdraw, stashSell,
  loadPocket, pocketDeposit, pocketWithdraw, upgradePocket,
  insertGem, loadGems, getGem, socketGem, unsocketGem, sellGemsBulk,
  listAuction, cancelAuction, buyAuction, browseAuctions, myAuctions, expireAuctions
};
