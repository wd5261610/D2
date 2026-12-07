'use strict';

const http = require('http');
const { WebSocketServer } = require('ws');
const db = require('./db');
const auth = require('./auth');
const service = require('./service');
const { Run } = require('./engine');
const { computeStats, itemView } = require('./items');
const { CLASSES, SKILLS, MAPS, MAP_BY_KEY, RARITY, DEFAULT_MAP_KEY, canEnterMap } = require('./data');

const env = db.env;
const SECRET = env.SECRET || 'dotfall-dev-secret';
const PORT = Number(env.PORT || 5301);

const sessions = new Map();

function send(ws, obj) {
  if (!ws || ws.readyState !== 1) return;
  if (ws.bufferedAmount > 2 * 1024 * 1024) return;
  try { ws.send(JSON.stringify(obj)); } catch (e) { /* ignore */ }
}

function broadcast(session, obj) {
  for (const ws of session.sockets) send(ws, obj);
}

function sendError(session, message) {
  broadcast(session, { type: 'error', message });
}

function heroBrief(h) {
  const cls = CLASSES[h.class];
  return {
    id: h.id,
    name: h.name,
    class: h.class,
    className: cls ? cls.name : h.class,
    color: cls ? cls.color : '#d8b45a',
    level: h.level,
    paragonLevel: h.paragon_level || 0,
    gold: h.gold,
    bestDepth: h.best_depth || 0,
    updatedAt: h.updated_at || null
  };
}

async function fullState(session, target) {
  const hero = await db.getHeroById(session.hero.id);
  if (!hero) return null;
  session.hero = hero;
  const payload = await service.heroPayload(hero);
  const heroes = await db.getHeroesByAccount(session.accountId);
  payload.heroes = heroes.map(heroBrief);
  payload.activeHeroId = hero.id;
  payload.maxSlots = db.MAX_SLOTS;
  if (target) send(target, { type: 'state', data: payload });
  else broadcast(session, { type: 'state', data: payload });
  return payload;
}

async function sendStash(session) {
  if (!session.hero) return;
  const items = await db.loadStash(session.hero.id);
  broadcast(session, {
    type: 'stash',
    data: { items: items.map(itemView), count: items.length, limit: db.STASH_LIMIT }
  });
}

async function markIdleOffline(session, mapKey) {
  const hero = session.hero;
  session.idle = false;
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
  if (!hero) return;
  const now = Date.now();
  try {
    await db.updateHero(hero.id, { idle_on: 1, idle_map: session.idleMap || mapKey || DEFAULT_MAP_KEY, idle_last: now });
  } catch (e) {
    console.error('[idle] save offline', e);
  }
  hero.idle_on = 1;
  hero.idle_last = now;
}

async function endRun(session, result) {
  session.ending = true;
  // 本局引擎持有的角色对象才是等级/经验/击杀的权威来源；
  // 挂机期间后台操作可能已把 session.hero 替换成数据库快照。
  const runHero = (session.run && session.run.hero) || session.hero;
  session.run = null;
  const wasIdle = session.idle;
  let summary;
  try {
    if (wasIdle) result.autoSell = Array.isArray(session.hero.auto_sell) ? session.hero.auto_sell : [];
    result.idle = wasIdle;
    summary = await service.finalizeRun(runHero, result);
  } catch (e) {
    console.error('[run] finalize failed', e);
    summary = { reason: result.reason, room: result.room, kills: result.kills, goldGained: 0, loot: [], gems: [] };
  }

  // 页面全部关闭：不打扰玩家，记录离线挂机时间
  if (session.closing) {
    if (wasIdle) await markIdleOffline(session, result.mapKey);
    if (sessions.get(session.accountId) === session) sessions.delete(session.accountId);
    session.ending = false;
    return;
  }

  // 挂机中：自动开下一轮，不弹结算窗
  if (wasIdle && result.reason !== 'retreat') {
    const totals = session.idleTotals || { runs: 0, gold: 0, loot: 0, gems: 0, levels: 0, paragon: 0 };
    totals.runs += 1;
    totals.gold += summary.goldGained || 0;
    totals.loot += (summary.loot || []).length;
    totals.gems += (summary.gems || []).length;
    totals.levels += summary.levelsGained || 0;
    totals.paragon += summary.paragonGained || 0;
    session.idleTotals = totals;
    broadcast(session, { type: 'idleGain', data: { ...summary, totals } });
    try { await fullState(session); } catch (e) { console.error('[run] idle state failed', e); }
    session.ending = false;
    // 自动前进：通关后推进到下一张已解锁地图
    let nextMap = session.idleMap || result.mapKey;
    if (result.reason === 'clear' && session.hero.idle_forward) {
      const idx = MAPS.findIndex((m) => m.key === nextMap);
      for (let i = idx + 1; i < MAPS.length; i++) {
        if (canEnterMap(session.hero, MAPS[i]).unlocked) { nextMap = MAPS[i].key; break; }
      }
    }
    session.idleMap = nextMap;
    if (session.sockets.size > 0) {
      clearTimeout(session.idleTimer);
      session.idleTimer = setTimeout(() => {
        if (!session.idle || session.sockets.size === 0 || session.run || session.ending) return;
        startRun(session, session.idleMap || result.mapKey, true).catch((e) => console.error('[idle] restart', e));
      }, 1600);
    } else {
      await markIdleOffline(session, nextMap);
      if (sessions.get(session.accountId) === session) sessions.delete(session.accountId);
    }
    return;
  }

  // 手动撤离 / 普通结算
  session.idle = false;
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
  try { await db.updateHero(session.hero.id, { idle_on: 0, idle_last: 0 }); } catch (e) { console.error('[idle] off', e); }
  session.hero.idle_on = 0;
  session.hero.idle_last = 0;
  broadcast(session, { type: 'runEnd', data: { ...summary, idleTotals: session.idleTotals } });
  try {
    await fullState(session);
  } catch (e) {
    console.error('[run] state after end failed', e);
  }
  session.idleTotals = null;
  session.ending = false;
}

async function startRun(session, mapKey, idle = false) {
  if (session.run || session.ending) return sendError(session, '正在结算上一局');
  const hero = await db.getHeroById(session.hero.id);
  if (!hero) return sendError(session, '角色不存在');
  const map = MAP_BY_KEY[mapKey] || MAPS[0];
  const gate = canEnterMap(hero, map);
  if (!gate.unlocked) return sendError(session, `进入「${map.name}」${gate.reason}`);
  session.hero = hero;
  session.idle = !!idle;
  session.idleMap = map.key;
  const now = Date.now();
  try {
    await db.updateHero(hero.id, idle ? { idle_on: 1, idle_map: map.key, idle_last: now } : { idle_on: 0, idle_last: 0 });
  } catch (e) {
    console.error('[idle] persist start', e);
  }
  hero.idle_on = idle ? 1 : 0;
  hero.idle_last = idle ? now : 0;
  const equipped = await db.loadEquipped(hero.id);
  const stats = computeStats(hero, equipped, hero.skills);
  const run = new Run({
    hero, stats, ranks: { ...(hero.skills || {}) }, equipped, map,
    getStats: () => computeStats(hero, equipped, hero.skills),
    onEnd: (result) => endRun(session, result)
  });
  session.run = run;
  session.runInfo = {
    runId: run.id,
    className: hero.class,
    maxHp: stats.maxHp,
    stats,
    idle: !!idle,
    map: { key: map.key, name: map.name, color: map.color, rooms: map.rooms }
  };
  const snap = run.snapshot();
  snap.events = run.drainEvents();
  broadcast(session, {
    type: 'runStart',
    data: { ...session.runInfo, snapshot: snap }
  });
}

async function action(session, action, data) {
  data = data || {};
  switch (action) {
    case 'getState':
      await fullState(session);
      return;
    case 'createHero': {
      if (session.run || session.ending) return sendError(session, '请先结束当前战斗');
      const count = await db.countHeroes(session.accountId);
      if (count >= db.MAX_SLOTS) return sendError(session, `最多只能拥有 ${db.MAX_SLOTS} 个角色`);
      const classKey = String(data.class || '');
      if (!CLASSES[classKey]) return sendError(session, '职业无效');
      const name = service.sanitizeName(data.name);
      const hero = await db.createHero(session.accountId, name, classKey);
      await db.setActiveHero(session.accountId, hero.id);
      session.hero = hero;
      await fullState(session);
      return;
    }
    case 'switchHero': {
      if (session.run || session.ending) return sendError(session, '请先结束当前战斗');
      const heroId = Number(data.heroId);
      if (!heroId) return sendError(session, '参数错误');
      const heroes = await db.getHeroesByAccount(session.accountId);
      const target = heroes.find((h) => h.id === heroId);
      if (!target) return sendError(session, '角色不存在');
      session.hero = target;
      session.idle = false;
      session.idleTotals = null;
      session.run = null;
      if (session.idleTimer) { clearTimeout(session.idleTimer); session.idleTimer = null; }
      await db.setActiveHero(session.accountId, target.id);
      let report = null;
      try { report = await service.collectOffline(target); } catch (e) { console.error('[switch] offline', e); }
      await fullState(session);
      if (report) broadcast(session, { type: 'idleReport', data: report });
      return;
    }
    case 'startRun': {
      session.idleTotals = null;
      return startRun(session, data.mapKey, !!data.idle);
    }
    case 'retreat': {
      if (!session.run) {
        if (!session.idle) return sendError(session, '当前没有进行中的地牢');
        session.idle = false;
        if (session.idleTimer) { clearTimeout(session.idleTimer); session.idleTimer = null; }
        try { await db.updateHero(session.hero.id, { idle_on: 0, idle_last: 0 }); } catch (e) { /* ignore */ }
        session.hero.idle_on = 0;
        session.hero.idle_last = 0;
        broadcast(session, {
          type: 'runEnd',
          data: { reason: 'retreat', room: 0, maxRooms: 0, kills: 0, goldGained: 0, loot: [], gems: [], idleTotals: session.idleTotals }
        });
        await fullState(session);
        return;
      }
      session.run.finish('retreat');
      return;
    }
    case 'idleSettings': {
      if (!session.hero) return sendError(session, '请先创建角色');
      const forward = data.forward ? 1 : 0;
      const autoSell = Array.isArray(data.autoSell) ? data.autoSell.filter((k) => RARITY[k]) : [];
      try {
        await db.updateHero(session.hero.id, { idle_forward: forward, auto_sell: JSON.stringify(autoSell) });
      } catch (e) {
        console.error('[idle] settings', e);
        return sendError(session, '保存挂机设置失败');
      }
      session.hero.idle_forward = forward;
      session.hero.auto_sell = autoSell;
      await fullState(session);
      return;
    }
    case 'auctionBrowse': {
      const [list, mine] = await Promise.all([
        db.browseAuctions(40),
        session.hero ? db.myAuctions(session.hero.id) : []
      ]);
      broadcast(session, {
        type: 'auction',
        data: {
          list: list.map((r) => ({ ...itemView(r), auctionId: r.auctionId, price: r.price, sellerName: r.sellerName, expiresAt: r.expiresAt })),
          mine: mine.map((r) => ({ ...itemView(r), auctionId: r.auctionId, price: r.price, expiresAt: r.expiresAt }))
        }
      });
      return;
    }
    case 'ping':
      broadcast(session, { type: 'pong', t: Date.now() });
      return;
    default:
      break;
  }

  if (!session.hero) return sendError(session, '请先创建角色');
  // 挂机时允许在后台换装、买卖、镶嵌；改动从下一轮战斗开始生效
  if (session.run && !session.idle) return sendError(session, '地牢中无法进行该操作');

  switch (action) {
    case 'buyPotion': {
      const r = await service.buyPotions(session.hero, data.count);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `购买 ${r.count} 瓶药水，共 ${r.cost} 金币` });
      return fullState(session);
    }
    case 'potionAuto': {
      const r = await service.setPotionAuto(session.hero, !!data.enabled);
      broadcast(session, { type: 'toast', message: r.enabled ? '已开启自动喝药' : '已关闭自动喝药' });
      return fullState(session);
    }
    case 'hireMerc': {
      const r = await service.hireMercenary(session.hero, String(data.type || ''));
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `已雇佣${r.mercenary.title}` });
      return fullState(session);
    }
    case 'upgradeMerc': {
      const r = await service.upgradeMercenary(session.hero);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `佣兵升至 ${r.level} 级` });
      return fullState(session);
    }
    case 'dismissMerc': {
      const r = await service.dismissMercenary(session.hero);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: '已遣散佣兵' });
      return fullState(session);
    }
    case 'equip': {
      const itemId = Number(data.itemId);
      if (!itemId) return sendError(session, '参数错误');
      const r = await db.equipItem(itemId, session.hero.id, data.targetSlot);
      if (r.error) return sendError(session, r.error);
      return fullState(session);
    }
    case 'unequip': {
      const r = await db.unequipItem(Number(data.itemId), session.hero.id);
      if (r.error) return sendError(session, r.error);
      return fullState(session);
    }
    case 'gemSocket': {
      const gemId = Number(data.gemId);
      const itemId = Number(data.itemId);
      if (!gemId || !itemId) return sendError(session, '参数错误');
      const index = Number.isInteger(Number(data.index)) ? Number(data.index) : undefined;
      const r = await db.socketGem(session.hero.id, gemId, itemId, index);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `已镶嵌 ${r.gem.name}` });
      return fullState(session);
    }
    case 'gemUnsocket': {
      const itemId = Number(data.itemId);
      const index = Number(data.index);
      if (!itemId || !Number.isInteger(index)) return sendError(session, '参数错误');
      const r = await db.unsocketGem(session.hero.id, itemId, index);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `已摘除 ${r.gem.name}` });
      return fullState(session);
    }
    case 'sell': {
      const r = await db.sellItem(Number(data.itemId), session.hero.id);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `出售成功，获得 ${r.price} 金币` });
      return fullState(session);
    }
    case 'sellBulk': {
      const r = await db.sellItemsBulk(session.hero.id, data.itemIds);
      if (r.error) return sendError(session, r.error);
      const extra = r.gemsReturned ? `，返还 ${r.gemsReturned} 颗宝石` : '';
      broadcast(session, { type: 'toast', message: `已出售 ${r.count} 件装备，获得 ${r.gold} 金币${extra}` });
      return fullState(session);
    }
    case 'sellGems': {
      const r = await db.sellGemsBulk(session.hero.id, data.all ? 'all' : data.gemIds);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `已出售 ${r.count} 颗宝石 / 符文，获得 ${r.gold} 金币` });
      return fullState(session);
    }
    case 'pocketDeposit': {
      const r = await db.pocketDeposit(session.hero.id, data.itemIds);
      if (r.error) return sendError(session, r.error);
      const extra = r.skipped ? `，口袋已满 ${r.skipped} 件未放入` : '';
      broadcast(session, { type: 'toast', message: `已放入口袋 ${r.count} 件装备${extra}` });
      return fullState(session);
    }
    case 'pocketWithdraw': {
      const r = await db.pocketWithdraw(session.hero.id, data.itemIds);
      if (r.error) return sendError(session, r.error);
      const extra = r.skipped ? `，背包已满 ${r.skipped} 件未取出` : '';
      broadcast(session, { type: 'toast', message: `已取出口袋 ${r.count} 件装备${extra}` });
      return fullState(session);
    }
    case 'pocketUpgrade': {
      const r = await service.upgradePocket(session.hero);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `口袋升级至 ${r.level} 级，容量 ${r.capacity} 格` });
      return fullState(session);
    }
    case 'stashBrowse':
      return sendStash(session);
    case 'stashDeposit': {
      const r = await db.stashDeposit(session.hero.id, data.itemIds);
      if (r.error) return sendError(session, r.error);
      const extra = r.skipped ? `，仓库已满 ${r.skipped} 件未存入` : '';
      broadcast(session, { type: 'toast', message: `已存入仓库 ${r.count} 件装备${extra}` });
      await fullState(session);
      return sendStash(session);
    }
    case 'stashWithdraw': {
      const r = await db.stashWithdraw(session.hero.id, data.itemIds);
      if (r.error) return sendError(session, r.error);
      const extra = r.skipped ? `，背包已满 ${r.skipped} 件未取出` : '';
      broadcast(session, { type: 'toast', message: `已取出 ${r.count} 件装备${extra}` });
      await fullState(session);
      return sendStash(session);
    }
    case 'stashSell': {
      const r = await db.stashSell(session.hero.id, data.itemIds);
      if (r.error) return sendError(session, r.error);
      const extra = r.gemsReturned ? `，返还 ${r.gemsReturned} 颗宝石` : '';
      broadcast(session, { type: 'toast', message: `已出售 ${r.count} 件仓库装备，获得 ${r.gold} 金币${extra}` });
      await fullState(session);
      return sendStash(session);
    }
    case 'allocStat': {
      if (session.run) return sendError(session, '战斗中无法分配属性点');
      const stat = ['str', 'dex', 'vit', 'enr'].includes(data.stat) ? data.stat : null;
      const amount = Math.max(1, Math.min(10, Number(data.amount) || 1));
      if (!stat) return sendError(session, '属性不存在');
      const [r] = await db.pool.query(
        `UPDATE heroes SET ${stat} = ${stat} + ?, stat_points = stat_points - ? WHERE id = ? AND stat_points >= ?`,
        [amount, amount, session.hero.id, amount]
      );
      if (!r.affectedRows) return sendError(session, '属性点不足');
      await fullState(session);
      return;
    }
    case 'skill': {
      if (session.run) return sendError(session, '战斗中无法升级技能');
      const r = await service.allocateSkill(session.hero, String(data.skillId || ''));
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `技能已提升至 ${r.rank} 级` });
      return fullState(session);
    }
    case 'resetSkills': {
      if (session.run) return sendError(session, '战斗中无法洗点');
      const r = await service.resetSkills(session.hero);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `已洗点，返还 ${r.refunded} 技能点` });
      return fullState(session);
    }
    case 'shopBuy': {
      const r = await service.buyShop(session.hero, String(data.key || ''));
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: `购得 ${r.item.name}` });
      return fullState(session);
    }
    case 'shopRefresh': {
      const r = await service.refreshShop(session.hero);
      if (r.error) return sendError(session, r.error);
      return fullState(session);
    }
    case 'auctionList': {
      const itemId = Number(data.itemId);
      const price = Math.floor(Number(data.price));
      if (!itemId || !Number.isFinite(price) || price < 1 || price > 100000000) return sendError(session, '价格无效');
      const r = await db.listAuction(session.hero.id, itemId, price);
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: '已挂上交易行' });
      return fullState(session);
    }
    case 'auctionCancel': {
      const r = await db.cancelAuction(session.hero.id, Number(data.auctionId));
      if (r.error) return sendError(session, r.error);
      return fullState(session);
    }
    case 'auctionBuy': {
      const r = await db.buyAuction(session.hero.id, Number(data.auctionId));
      if (r.error) return sendError(session, r.error);
      broadcast(session, { type: 'toast', message: '购买成功' });
      return fullState(session);
    }
    default:
      return sendError(session, '未知操作');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, online: sessions.size, runs: [...sessions.values()].filter((s) => s.run).length, uptime: process.uptime() }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/auth') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 4096) req.destroy();
    });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const deviceId = String(payload.deviceId || '');
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(deviceId)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: '设备标识无效' }));
          return;
        }
        const account = await db.findOrCreateAccount(deviceId);
        const token = auth.sign({ aid: account.id, exp: Date.now() + 30 * 24 * 3600 * 1000 }, SECRET);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ token }));
      } catch (e) {
        console.error('[auth]', e);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '服务器错误' }));
      }
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'not found' }));
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

wss.on('connection', async (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const payload = auth.verify(url.searchParams.get('token'), SECRET);
  if (!payload) {
    send(ws, { type: 'authError', message: '登录已失效' });
    ws.close();
    return;
  }
  let session = sessions.get(payload.aid);
  if (!session) {
    session = {
      accountId: payload.aid, hero: null, run: null, runInfo: null,
      ending: false, queue: Promise.resolve(), sockets: new Set(), dropTimer: null,
      idle: false, idleMap: null, idleTimer: null, idleTotals: null,
      closing: false, offlineReport: null, offlineReportSent: false
    };
    sessions.set(payload.aid, session);
    try {
      const account = await db.getAccountById(payload.aid);
      const heroes = await db.getHeroesByAccount(payload.aid);
      session.hero = (account && heroes.find((h) => h.id === account.active_hero_id)) || heroes[0] || null;
      if (session.hero) {
        if (!account || !account.active_hero_id) await db.setActiveHero(payload.aid, session.hero.id);
        session.offlineReport = await service.collectOffline(session.hero);
      }
    } catch (e) {
      console.error('[auth] hero load', e);
    }
  }
  if (session.dropTimer) {
    clearTimeout(session.dropTimer);
    session.dropTimer = null;
  }
  session.closing = false;
  session.sockets.add(ws);

  let heroList = [];
  try { heroList = (await db.getHeroesByAccount(payload.aid)).map(heroBrief); } catch (e) { /* ignore */ }
  send(ws, {
    type: 'hello',
    data: {
      hasHero: !!session.hero,
      activeHeroId: session.hero ? session.hero.id : null,
      maxSlots: db.MAX_SLOTS,
      heroes: heroList,
      classes: Object.values(CLASSES).map((c) => ({
        key: c.key, name: c.name, tag: c.tag, color: c.color, desc: c.desc, dmgAttr: c.dmgAttr
      })),
      skills: SKILLS,
      namePool: require('./data').NAME_POOL
    }
  });
  if (session.hero) await fullState(session, ws);
  if (session.offlineReport && !session.offlineReportSent) {
    session.offlineReportSent = true;
    send(ws, { type: 'idleReport', data: session.offlineReport });
  }
  if (session.run && !session.run.ended) {
    const snap = session.run.snapshot();
    snap.events = [];
    send(ws, { type: 'runStart', data: { ...session.runInfo, snapshot: snap } });
  }

  ws.on('message', (raw) => {
    session.queue = session.queue.then(async () => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg.action !== 'string') return;
      try {
        await action(session, msg.action, msg.data);
      } catch (e) {
        console.error('[action]', msg.action, e);
        sendError(session, '操作失败，请重试');
      }
    });
  });

  ws.on('close', () => {
    session.sockets.delete(ws);
    if (session.sockets.size > 0) return;
    if (session.dropTimer) clearTimeout(session.dropTimer);
    // 全部页面关闭后留出 15 秒重连缓冲；挂机则无缝转入离线收益
    session.dropTimer = setTimeout(() => {
      if (session.sockets.size > 0) return;
      session.closing = true;
      if (session.run && !session.run.ended) {
        session.run.finish(session.idle ? 'retreat' : 'death');
      } else {
        (async () => {
          if (session.idle) await markIdleOffline(session, session.idleMap);
          if (sessions.get(payload.aid) === session) sessions.delete(payload.aid);
        })();
      }
    }, 15000);
  });

  ws.on('error', () => {});
});

let tick = 0;
setInterval(() => {
  tick++;
  for (const session of sessions.values()) {
    const run = session.run;
    if (!run || run.ended) continue;
    try {
      run.tick(0.05);
    } catch (e) {
      console.error('[tick]', e);
      run.finish('death');
      continue;
    }
    const snap = run.snapshot();
    snap.events = run.drainEvents();
    broadcast(session, { type: 'run', ...snap });
  }
  if (tick % 600 === 0) {
    db.expireAuctions().catch((e) => console.error('[auction] expire', e));
  }
  // 挂机心跳：记录还在线的挂机时间，防止服务器异常重启后重复计算离线收益
  if (tick % 1200 === 0) {
    const now = Date.now();
    for (const session of sessions.values()) {
      if (session.idle && session.sockets.size > 0 && session.hero) {
        session.hero.idle_last = now;
        db.updateHero(session.hero.id, { idle_last: now }).catch((e) => console.error('[idle] heartbeat', e));
      }
    }
  }
}, 50);

setInterval(() => {
  for (const session of sessions.values()) {
    for (const ws of session.sockets) {
      if (ws.readyState === 1) ws.ping();
    }
  }
}, 30000);

async function main() {
  await db.initSchema();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`[dotfall] listening on 127.0.0.1:${PORT}`);
  });
}

main().catch((e) => {
  console.error('[boot]', e);
  process.exit(1);
});

process.on('unhandledRejection', (e) => console.error('[unhandled]', e));

function shutdown() {
  console.log('[dotfall] shutting down');
  for (const session of sessions.values()) {
    if (session.run && !session.run.ended) session.run.finish('death');
  }
  server.close();
  setTimeout(() => process.exit(0), 500);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
