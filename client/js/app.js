'use strict';

import { ArenaRenderer } from './render.js';

const API_BASE = location.pathname.startsWith('/game') ? '/game-api' : '/api';
const WS_PATH = '/game-ws';
const SLOT_ORDER = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'belt', 'boots', 'amulet', 'ring1', 'ring2'];
const SLOT_NAMES = {
  weapon: '武器', offhand: '副手', helm: '头盔', chest: '胸甲', gloves: '手套',
  belt: '腰带', boots: '靴子', amulet: '项链', ring1: '戒指一', ring2: '戒指二'
};
const RARITY_FILTERS = [
  { key: 'all', name: '全部', color: '#c9c9d1' },
  { key: 'common', name: '普通', color: '#c9c9d1' },
  { key: 'magic', name: '魔法', color: '#6fa8ff' },
  { key: 'rare', name: '稀有', color: '#ffd166' },
  { key: 'legendary', name: '传奇', color: '#ff5c3d' },
  { key: 'unique', name: '暗金', color: '#ff9a3d' },
  { key: 'set', name: '套装', color: '#63e08a' },
  { key: 'ancientLegendary', name: '太古传奇', color: '#ff3d9a' },
  { key: 'ancientUnique', name: '太古暗金', color: '#e8b923' },
  { key: 'ancientSet', name: '太古套装', color: '#b06cff' }
];

const S = {
  token: null, deviceId: null, ws: null, connected: false, hello: null,
  hero: null, tab: 'adventure', auctionTab: 'market', auction: null,
  bagTab: 'equip', mapKey: null, mapDiff: 'normal', mapAct: 1,
  mapView: (() => { try { return localStorage.getItem('dotfall_map_view') === 'all' ? 'all' : 'act'; } catch (e) { return 'act'; } })(),
  bagFilter: 'all', selectedItems: new Set(), bulkSellIds: [], bulkSellTarget: 'bag', sellTarget: 'bag',
  selectedGems: new Set(), gemSellIds: [], gemSellAll: false,
  stash: null, stashFilter: 'all', stashSelected: new Set(),
  runActive: false, run: null, renderer: null, lastRoom: 0, bannerTimer: null,
  idle: false, idleTotals: null, minimized: false, lastSnap: null,
  modalItem: null, modalMeta: null, retry: null, intentionalClose: false,
  helloRunTimer: null, heroes: [], activeHeroId: null, pendingSelect: false, maxSlots: 3, initialHello: false
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const num = (n) => Number(n || 0).toLocaleString('en-US');
const pct = (v, d = 1) => (Number(v || 0) * 100).toFixed(d).replace(/\.0+$/, '') + '%';

function statValue(v, fmt) {
  return fmt === 'pct' ? pct(v) : (Math.round(Number(v) * 10) / 10);
}

function classInfo(key) {
  return (S.hello && S.hello.classes.find((c) => c.key === key)) || { color: '#d8b45a', name: '' };
}

const MERC_BONUS_NAMES = { goldFind: '金币', magicFind: '魔法装备', lifePct: '生命', defensePct: '防御' };
function mercBonusText(bonus) {
  return Object.entries(bonus || {})
    .map(([k, v]) => `${MERC_BONUS_NAMES[k] || k} +${pct(v, 0)}`)
    .join(' · ');
}

// ---------------- 启动与连接 ----------------
function getDeviceId() {
  let d = localStorage.getItem('dotfall_device');
  if (!d || !/^[A-Za-z0-9_-]{8,64}$/.test(d)) {
    d = (window.crypto && crypto.randomUUID)
      ? crypto.randomUUID().replace(/-/g, '')
      : 'd' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('dotfall_device', d);
  }
  return d;
}

async function boot() {
  S.deviceId = getDeviceId();
  try {
    const res = await fetch(API_BASE + '/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: S.deviceId })
    });
    if (!res.ok) throw new Error('auth failed');
    const data = await res.json();
    if (!data.token) throw new Error('no token');
    S.token = data.token;
    connect();
  } catch (e) {
    showLoadingError();
    setTimeout(boot, 3000);
  }
}

function showLoadingError() {
  const view = $('#view');
  if (!view) return;
  view.innerHTML = `<section class="screen loading"><div class="loader-ring"></div><p>连接服务器失败，正在重试…</p></section>`;
}

function connect() {
  if (!S.token) return;
  if (S.ws) { S.intentionalClose = true; try { S.ws.close(); } catch (e) { /* ignore */ } }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${proto}//${location.host}${WS_PATH}?token=${encodeURIComponent(S.token)}`;
  let ws;
  try { ws = new WebSocket(url); } catch (e) { retryConnect(); return; }
  S.ws = ws;
  S.intentionalClose = false;

  ws.onopen = () => { S.connected = true; };

  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handleMessage(msg);
  };

  ws.onclose = () => {
    S.connected = false;
    if (S.intentionalClose) return;
    retryConnect();
  };
  ws.onerror = () => {};
}

function retryConnect() {
  if (S.retry) return;
  S.retry = setTimeout(() => {
    S.retry = null;
    boot();
  }, 2500);
}

function send(action, data) {
  if (!S.ws || S.ws.readyState !== 1) {
    toast('连接中，请稍候…', 'error');
    return;
  }
  S.ws.send(JSON.stringify({ action, data: data || {} }));
}

// ---------------- 消息分发 ----------------
function handleMessage(msg) {
  switch (msg.type) {
    case 'hello': {
      const firstHello = !S.initialHello;
      S.initialHello = true;
      S.hello = msg.data;
      S.heroes = msg.data.heroes || [];
      S.activeHeroId = msg.data.activeHeroId || null;
      S.maxSlots = msg.data.maxSlots || 3;
      if (!msg.data.hasHero) {
        if (S.runActive) exitRun(true);
        renderCreate();
      } else if (S.runActive) {
        // 断线重连后等待服务端补发 runStart；若没有则退出残缺的对局界面
        clearTimeout(S.helloRunTimer);
        S.helloRunTimer = setTimeout(() => { if (S.runActive) exitRun(true); }, 2200);
      } else if (firstHello && S.heroes.length > 1 && !S.pendingSelect) {
        // 多存档：首次进入先选择角色
        S.pendingSelect = true;
        renderHeroSelect();
      }
      break;
    }
    case 'state': {
      S.hero = msg.data;
      if (Array.isArray(msg.data.heroes)) S.heroes = msg.data.heroes;
      S.activeHeroId = msg.data.activeHeroId || (msg.data.id || null);
      S.maxSlots = msg.data.maxSlots || S.maxSlots;
      updateGold();
      if (S.pendingSelect) break;
      if (!S.runActive || S.minimized) renderCity();
      break;
    }
    case 'runStart': {
      clearTimeout(S.helloRunTimer);
      S.idle = !!msg.data.idle;
      if (S.minimized && S.runActive) {
        S.run = msg.data;
        S.lastSnap = msg.data.snapshot;
        updateIdleDock();
      } else {
        enterRun(msg.data);
      }
      break;
    }
    case 'run': {
      handleSnapshot(msg);
      break;
    }
    case 'idleGain': {
      S.idleTotals = msg.data.totals || null;
      const t = S.idleTotals;
      if (t) {
        showToast(`挂机第 ${t.runs} 轮：+${num(t.gold)} 金币 · ${t.loot} 装备 · ${t.gems} 宝石`, 'good');
      }
      break;
    }
    case 'idleReport': {
      openIdleReport(msg.data);
      break;
    }
    case 'runEnd': {
      S.idle = false;
      S.minimized = false;
      exitRun();
      openSummary(msg.data);
      break;
    }
    case 'auction': {
      S.auction = msg.data;
      if (S.tab === 'auction' && !S.runActive) renderCity();
      break;
    }
    case 'stash': {
      S.stash = msg.data;
      if (S.tab === 'stash' && !S.runActive) renderCity();
      break;
    }
    case 'toast': showToast(msg.message, 'good'); break;
    case 'error': showToast(msg.message, 'error'); break;
    case 'authError': {
      toast('登录失效，正在重连', 'error');
      break;
    }
    case 'pong': break;
    default: break;
  }
}

function handleSnapshot(snap) {
  S.lastSnap = snap;
  if (S.renderer) S.renderer.push(snap);
  if (!S.minimized) updateRunHud(snap);
  updateIdleDock();
}

function updateGold() {
  const el = $('#gold-value');
  if (el) el.textContent = S.hero ? num(S.hero.gold) : '0';
}

// ---------------- 建角 ----------------
let createClass = null;

function renderCreate() {
  $('#tabs').classList.add('hidden');
  const classes = S.hello ? S.hello.classes : [];
  if (!createClass) createClass = classes[0] ? classes[0].key : null;
  $('#view').innerHTML = `
    ${S.heroes.length ? `<button class="btn btn-ghost btn-sm" style="margin-bottom:12px" data-action="back-select">← 返回角色选择</button>` : ''}
    <div class="create-head">
      <h1>点落深渊</h1>
      <p>以最原始的圆，点亮最深的地牢</p>
    </div>
    <div class="class-list">
      ${classes.map((c) => `
        <div class="class-card ${c.key === createClass ? 'selected' : ''}" data-action="pick-class" data-class="${c.key}">
          <div class="class-emblem" style="color:${c.color}"><i></i><i></i><i></i></div>
          <div class="class-info">
            <h3 style="color:${c.color}">${esc(c.name)}</h3>
            <div class="class-tag">${esc(c.tag)}</div>
            <p>${esc(c.desc)}</p>
          </div>
        </div>`).join('')}
    </div>
    <div class="field">
      <input id="hero-name" maxlength="10" placeholder="给角色起个名字" value="${esc(randomName())}">
      <button class="btn btn-ghost" data-action="random-name">随机</button>
    </div>
    <button class="btn btn-primary btn-block btn-lg" data-action="create-hero">踏入深渊</button>
    <p class="hint" style="margin-top:14px">装备、金币与进度自动保存在云端<br>支持多设备匿名登录</p>
  `;
}

function randomName() {
  const pool = S.hello && S.hello.namePool ? S.hello.namePool : ['夜行者'];
  return pool[Math.floor(Math.random() * pool.length)] + (Math.floor(Math.random() * 90) + 10);
}

// ---------------- 角色选择（多存档） ----------------
function renderHeroSelect() {
  $('#tabs').classList.add('hidden');
  const heroes = S.heroes || [];
  const maxSlots = S.maxSlots || 3;
  const cards = heroes.map((h) => `
    <div class="hero-save-card ${h.id === S.activeHeroId ? 'active' : ''}">
      <div class="save-sigil" style="color:${h.color}"><i></i></div>
      <div class="save-main">
        <div class="save-name">${esc(h.name)} <small>${esc(h.className)}</small>
          ${h.id === S.activeHeroId ? '<span class="save-badge">当前</span>' : ''}</div>
        <div class="save-sub">Lv.${h.level}${h.paragonLevel ? ` · 巅峰 ${h.paragonLevel}` : ''} · 最深层 ${h.bestDepth}</div>
        <div class="save-sub"><span class="coin"></span>${num(h.gold)}</div>
      </div>
      <button class="btn btn-sm ${h.id === S.activeHeroId ? 'btn-ghost' : 'btn-primary'}" data-action="switch-hero" data-id="${h.id}">
        ${h.id === S.activeHeroId ? '进入' : '切换'}
      </button>
    </div>`).join('');
  $('#view').innerHTML = `
    <div class="create-head">
      <h1>选择角色</h1>
      <p>不同存档共享账号，互不影响装备与进度</p>
    </div>
    <div class="hero-save-list">${cards || '<div class="empty-tip">还没有角色</div>'}</div>
    ${heroes.length < maxSlots
      ? `<button class="btn btn-primary btn-block btn-lg" style="margin-top:14px" data-action="new-hero">创建新角色（${heroes.length}/${maxSlots}）</button>`
      : `<p class="hint" style="margin-top:14px">存档位已满（${maxSlots}/${maxSlots}）</p>`}
  `;
}

// ---------------- 主城 ----------------
function renderCity() {
  if (!S.hero) return;
  $('#tabs').classList.remove('hidden');
  $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === S.tab));
  const view = $('#view');
  let html = '';
  switch (S.tab) {
    case 'hero': html = heroTab(); break;
    case 'bag': html = bagTab(); break;
    case 'stash': html = stashTab(); break;
    case 'skills': html = skillsTab(); break;
    case 'shop': html = shopTab(); break;
    case 'auction': html = auctionTab(); break;
    case 'records': html = recordsTab(); break;
    default: html = adventureTab();
  }
  view.innerHTML = html;
  updateGold();
  if (S.tab === 'auction' && !S.auction) send('auctionBrowse');
  if (S.tab === 'stash' && !S.stash) send('stashBrowse');
}

function heroHead() {
  const h = S.hero;
  const c = classInfo(h.class);
  const maxed = h.level >= h.maxLevel;
  const ratio = maxed
    ? (h.paragonNeed ? Math.min(100, (h.paragonExp / h.paragonNeed) * 100) : 100)
    : Math.min(100, (h.exp / Math.max(1, h.expNeed)) * 100);
  const barLabel = maxed
    ? (h.paragonLevel >= h.maxParagon ? '巅峰已满' : `巅峰 ${h.paragonExp} / ${h.paragonNeed}`)
    : `${h.exp} / ${h.expNeed}`;
  return `
    <div class="panel">
      <div class="hero-head">
        <div class="hero-sigil" style="color:${c.color}">
          <div class="sig-ring"></div><div class="sig-core"></div>
        </div>
        <div class="hero-meta">
          <div class="hero-name">${esc(h.name)}<small>${esc(h.className)}</small></div>
          <div class="hero-sub">
            ${maxed ? `Lv.${h.level} · 巅峰 ${h.paragonLevel}` : `等级 ${h.level}`}
            · 最深层数 ${h.bestDepth} · 击杀 ${num(h.kills)}
          </div>
          <div class="xp-bar ${maxed ? 'paragon' : ''}"><i style="width:${ratio}%"></i></div>
          <div class="xp-label">${barLabel}</div>
        </div>
      </div>
    </div>`;
}

function supplyPanel(h) {
  const p = h.potionInfo || { price: 12, healPct: 0.35, autoThreshold: 0.5, maxStock: 99 };
  const price = Number(p.price) || 12;
  const merc = h.mercenary;
  let mercHtml = '';
  if (merc) {
    mercHtml = `
      <div class="merc-card active" style="--mc:${merc.color}">
        <div class="merc-emblem">${esc(merc.name.slice(0, 1))}</div>
        <div class="merc-main">
          <div class="merc-name">${esc(merc.title)} <span class="merc-lv">Lv.${merc.level}/${merc.maxLevel}</span></div>
          <div class="merc-sub">${mercBonusText(merc.bonus)}</div>
        </div>
        <div class="merc-actions">
          <button class="btn btn-primary btn-sm" data-action="upgrade-merc" ${merc.level >= merc.maxLevel ? 'disabled' : ''}>
            ${merc.level >= merc.maxLevel ? '已满级' : '升级 · ' + num(merc.upgradeCost)}
          </button>
          <button class="btn btn-ghost btn-sm" data-action="dismiss-merc">遣散</button>
        </div>
      </div>`;
  } else {
    mercHtml = (h.mercDefs || []).map((d) => `
      <div class="merc-card" style="--mc:${d.color}">
        <div class="merc-emblem">${esc(d.name.slice(0, 1))}</div>
        <div class="merc-main">
          <div class="merc-name">${esc(d.title)}</div>
          <div class="merc-sub">${esc(d.desc)}</div>
          <div class="merc-bonus">${mercBonusText(d.bonus)}</div>
        </div>
        <button class="btn btn-primary btn-sm" data-action="hire-merc" data-type="${d.key}" ${h.gold >= d.hire ? '' : 'disabled'}>
          雇佣 · ${num(d.hire)}
        </button>
      </div>`).join('');
  }
  return `
    <div class="panel">
      <div class="panel-title">补给与佣兵 <small>战斗自动使用</small></div>
      <div class="potion-row">
        <div class="potion-info">
          <div><b>${num(h.potions)}</b> 瓶药水 <small>/ ${p.maxStock}</small></div>
          <div class="attr-sub">生命低于 ${pct(p.autoThreshold, 0)} 自动回复 ${pct(p.healPct, 0)}，冷却 ${POTION_CD}s</div>
        </div>
        <div class="potion-actions">
          <button class="btn btn-ghost btn-sm" data-action="buy-potion" data-count="1" ${h.gold >= price ? '' : 'disabled'}>+1 · ${price}</button>
          <button class="btn btn-ghost btn-sm" data-action="buy-potion" data-count="5" ${h.gold >= price * 5 ? '' : 'disabled'}>+5 · ${price * 5}</button>
          <button class="btn btn-ghost btn-sm" data-action="buy-potion" data-count="10" ${h.gold >= price * 10 ? '' : 'disabled'}>+10 · ${price * 10}</button>
        </div>
      </div>
      <button class="btn btn-block btn-sm ${h.potionAuto ? 'btn-ghost' : 'btn-primary'}" style="margin:8px 0 12px" data-action="potion-auto" data-enabled="${h.potionAuto ? 0 : 1}">
        ${h.potionAuto ? '自动喝药：已开启（点击关闭）' : '自动喝药：已关闭（点击开启）'}
      </button>
      <div class="panel-sub-title">佣兵</div>
      <div class="merc-list">${mercHtml}</div>
    </div>`;
}

const POTION_CD = 2.5;

function mapPanel(h) {
  const diffs = h.difficulties || [];
  if (!diffs.some((d) => d.key === S.mapDiff)) S.mapDiff = diffs[0] ? diffs[0].key : 'normal';
  const diff = diffs.find((d) => d.key === S.mapDiff) || diffs[0] || { key: 'normal', name: '普通', color: '#6fa8ff', unlocked: true };
  const tabs = diffs.map((d) => `
    <button class="diff-tab ${S.mapDiff === d.key ? 'active' : ''} ${d.unlocked ? '' : 'locked'}" style="--dc:${d.color}"
      data-action="map-diff" data-diff="${d.key}">
      ${esc(d.name)}${d.unlocked ? '' : `<small>${d.reqLevel > (h.level || 1) ? 'Lv.' + d.reqLevel : '巅峰 ' + d.reqParagon}</small>`}
    </button>`).join('');
  const maps = (h.maps || []).filter((m) => m.diff === S.mapDiff);
  const actList = h.acts || [];
  if (!actList.length) {
    return `
      <div class="panel">
        <div class="panel-title">探索地图 <small>自动战斗 · 智能闪避</small></div>
        <div class="diff-tabs">${tabs}</div>
        <div class="empty-tip">暂无可探索区域</div>
      </div>`;
  }
  if (S.mapAct < 1 || S.mapAct > actList.length) S.mapAct = 1;

  const renderAct = (a, idx) => {
    const list = maps.filter((m) => m.act === idx + 1);
    if (!list.length) return '';
    return `
      <div class="act-block">
        <div class="act-head" style="--ac:${a.color}"><i></i>${esc(a.name)}</div>
        <div class="map-list">${list.map((m) => {
          const slotText = (m.slots || []).map((k) => SLOT_NAMES[k] || k).slice(0, 4).join(' / ');
          return `
          <div class="map-card ${m.unlocked ? '' : 'locked'}" style="--mc:${m.color}">
            <div class="map-orb"><i></i></div>
            <div class="map-main">
              <div class="map-name">${esc(m.name)}<span class="map-tag">${esc(m.tag)}</span></div>
              <div class="map-sub">区域 Lv.${m.areaLevel} · ${m.rooms} 层 · 装备 ${pct(m.dropChance, 0)}${m.reqParagon ? ` · 巅峰 ${m.reqParagon}` : ''}</div>
              <div class="map-desc">${esc(m.desc)}</div>
              <div class="map-sub">掉落倾向：${esc(slotText || '全能')}</div>
            </div>
            <div class="map-actions">
              <button class="btn btn-sm ${m.unlocked ? 'btn-primary' : 'btn-ghost'}"
                data-action="${m.unlocked ? 'start-map' : 'map-locked'}" data-map="${m.key}" data-reason="${esc(m.lockReason || '')}" ${m.unlocked ? '' : 'disabled'}>
                ${m.unlocked ? '探索' : (m.lockReason || '未解锁')}
              </button>
              ${m.unlocked ? `<button class="btn btn-sm btn-ghost" data-action="idle-map" data-map="${m.key}">挂机</button>` : ''}
            </div>
          </div>`;
        }).join('')}</div>
      </div>`;
  };

  const actTabs = actList.map((a, i) => `
    <button class="act-tab ${S.mapAct === i + 1 ? 'active' : ''}" style="--ac:${a.color}"
      data-action="map-act" data-act="${i + 1}">${esc(a.short || `第${i + 1}幕`)}</button>`).join('');

  const body = S.mapView === 'all'
    ? actList.map((a, i) => renderAct(a, i)).join('')
    : renderAct(actList[S.mapAct - 1], S.mapAct - 1);

  return `
    <div class="panel">
      <div class="panel-title">探索地图 <small>自动战斗 · 智能闪避</small></div>
      <div class="diff-tabs">${tabs}</div>
      <div class="map-view-toggle">
        <span>显示</span>
        <button class="${S.mapView === 'act' ? 'active' : ''}" data-action="map-view" data-view="act">按幕切换</button>
        <button class="${S.mapView === 'all' ? 'active' : ''}" data-action="map-view" data-view="all">全部展开</button>
      </div>
      ${S.mapView === 'all' ? '' : `<div class="act-tabs">${actTabs}</div>`}
      ${diff.unlocked ? '' : `<div class="lock-note">${esc(diff.reqLevel > (h.level || 1) ? `达到 ${diff.reqLevel} 级` : `巅峰 ${diff.reqParagon} 级`)}后解锁「${esc(diff.name)}」难度</div>`}
      ${body || '<div class="empty-tip">暂无可探索区域</div>'}
    </div>`;
}

function adventureTab() {
  const h = S.hero;
  const st = h.stats;
  return `
    ${heroHead()}
    <div class="panel">
      <div class="panel-title">战斗属性 <small>${h.level >= h.maxLevel ? '巅峰 ' + h.paragonLevel : '等级 ' + h.level}</small></div>
      <div class="stat-grid">
        <div class="stat"><b>${num(st.maxHp)}</b><span>生命</span></div>
        <div class="stat"><b>${num(st.damageMin)}–${num(st.damageMax)}</b><span>伤害</span></div>
        <div class="stat"><b>${num(st.defense)}</b><span>防御</span></div>
        <div class="stat"><b>${num(st.attackRating)}</b><span>命中</span></div>
        <div class="stat"><b>${pct(st.crit)}</b><span>暴击</span></div>
        <div class="stat"><b>${pct(st.dr)}</b><span>物理减免</span></div>
      </div>
      <div class="key-stats" style="margin-top:12px">
        <span>暴击伤害 <b>${pct(st.critDmg, 0)}</b></span>
        <span>攻击速度 <b>${pct(st.ias, 0)}</b></span>
        <span>金币加成 <b>${pct(st.goldFind, 0)}</b></span>
      </div>
    </div>
    ${mapPanel(h)}
    ${supplyPanel(h)}
    <div class="panel run-cta">
      ${h.statPoints > 0 ? `<div class="hint" style="margin:0 0 8px;color:var(--gold)">你有 ${h.statPoints} 点属性点未分配，前往「角色」加点提升战力</div>` : ''}
      ${h.skillPoints > 0 ? `<div class="hint" style="margin:0 0 10px;color:var(--gold)">你有 ${h.skillPoints} 点技能点未分配，前往「技能」提升战力</div>` : ''}
      <div class="cta-note">挂机模式自动连续开战，关掉页面也会按离线收益结算（上限 8 小时） · 60 级前不会掉落套装 / 暗金 / 太古 · 阵亡损失本局 20% 金币 · 掉落保留</div>
    </div>`;
}

function heroTab() {
  const h = S.hero;
  const eq = h.equipped;
  const slots = SLOT_ORDER.map((key) => {
    const item = eq[key];
    return `
      <div class="equip-slot ${item ? '' : 'empty'}" ${item ? `data-action="item" data-id="${item.id}" data-context="equip"` : ''}>
        <div class="slot-mark" style="${item ? `color:${item.color};border-color:${item.color}66;box-shadow:0 0 12px ${item.color}44` : ''}">${SLOT_NAMES[key].slice(0, 1)}</div>
        <div style="min-width:0">
          <div class="slot-name">${SLOT_NAMES[key]}${item && item.sockets ? ` · 孔 ${item.sockets - item.freeSockets}/${item.sockets}` : ''}</div>
          <div class="slot-item" style="${item ? `color:${item.color}` : ''}">${item ? esc(item.name) : '—'}</div>
        </div>
      </div>`;
  }).join('');
  const sets = h.stats.activeSets.length
    ? h.stats.activeSets.map((s) => `<div class="set-chip on"><div><b>${esc(s.name)}</b> <span>${s.count}/6 · 激活 ${s.active.join('/')} 件</span></div></div>`).join('')
    : '<div class="empty-tip" style="padding:12px 0">集齐 2 件同套装可激活效果</div>';
  const st = h.stats;
  const at = st.attrs;
  const classDef = (S.hello && S.hello.classes.find((c) => c.key === h.class)) || {};
  const primary = classDef.dmgAttr || 'str';
  const attrDefs = [
    ['str', '力量', primary === 'str' ? '主属性 · 每点提升伤害，并提供装备力量需求' : '提供装备力量需求'],
    ['dex', '敏捷', primary === 'dex' ? '主属性 · 每点提升伤害与命中' : '每点 +5 命中，并提升格挡'],
    ['vit', '体力', '按职业系数提升最大生命'],
    ['enr', '精力', primary === 'enr' ? '主属性 · 每点提升伤害与法力' : '按职业系数提升法力']
  ];
  const attrsHtml = attrDefs.map(([key, name, tip]) => `
    <div class="attr-row">
      <div class="attr-top"><span class="attr-name">${name}</span><b class="attr-total">${at[key]}</b></div>
      <div class="attr-sub">基础 ${at.base[key]} · 加点 ${at.alloc[key]} · 装备 ${at.gear[key]}</div>
      <div class="attr-btns">
        <button class="btn btn-ghost btn-sm" data-action="alloc-stat" data-stat="${key}" data-amount="1" ${h.statPoints > 0 ? '' : 'disabled'}>+1</button>
        <button class="btn btn-ghost btn-sm" data-action="alloc-stat" data-stat="${key}" data-amount="5" ${h.statPoints >= 5 ? '' : 'disabled'}>+5</button>
      </div>
      <div class="attr-tip">${tip}</div>
    </div>`).join('');
  const rec = h.records || { loot: [] };
  const lootTotal = (rec.loot || []).reduce((s, x) => s + (Number(x.count) || 0), 0);
  const detailGroup = (title, rows) => `
    <div class="detail-sec">${title}</div>
    ${rows.map(([k, v]) => `<div class="detail-row"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')}`;
  const detailHtml = [
    detailGroup('生存', [
      ['生命', num(st.maxHp)],
      ['法力', num(st.maxMana)],
      ['耐力', num(st.stamina)],
      ['护甲', num(st.defense)],
      ['护甲减伤', pct(st.armorReduction)],
      ['物理抗性', pct(st.dr)],
      ['魔法减免', pct(st.magicReduction)],
      ['格挡率（无盾）', st.block > 0 ? pct(st.blockChance) : '无盾'],
      ['闪避', pct(st.dodge)],
      ['元素躲避', pct(st.elementalDodge)],
      ['移动速度', `+${pct(st.moveSpeed - 1, 0)}`]
    ]),
    detailGroup('输出', [
      ['每秒伤害 DPS', num(st.dps)],
      ['伤害范围', `${num(st.damageMin)}–${num(st.damageMax)}`],
      ['命中', num(st.attackRating)],
      ['命中率', pct(st.hitChance)],
      ['致命一击几率', pct(st.crit)],
      ['暴击伤害', pct(st.critDmg, 0)],
      ['攻击速度', `+${pct(st.ias, 0)}`],
      ['施法速度', `+${pct(st.fcr, 0)}`],
      ['生命偷取', pct(st.lifeSteal)],
      ['法力偷取', pct(st.manaSteal)],
      ['技能强度', `+${pct(st.skillPower - 1, 0)}`]
    ]),
    detailGroup('抗性', [
      ['火抗', `${st.res.fire}%`],
      ['电抗', `${st.res.ltng}%`],
      ['冰抗', `${st.res.cold}%`],
      ['毒抗', `${st.res.pois}%`]
    ]),
    detailGroup('收益与记录', [
      ['魔法物品寻获（MF）', `+${pct(st.magicFind, 0)}`],
      ['金币寻获（GF）', `+${pct(st.goldFind, 0)}`],
      ['冷却缩减', pct(st.cdReduction, 0)],
      ['当前技能', `${st.learnedActive || 0} / ${st.totalActive || 0}`],
      ['击杀 / 掉落', `${num(rec.kills)} / ${num(lootTotal)}`],
      ['金币 / 材料', `${num(rec.gold)} / ${num(rec.gems)}`]
    ])
  ].join('');
  return `
    ${heroHead()}
    <div class="panel">
      <div class="panel-title">角色属性 <small>主属性 ${({ str: '力量', dex: '敏捷', enr: '精力' })[primary] || '力量'} · 剩余 ${h.statPoints} 点 · 每级 +5</small></div>
      <div class="attr-grid">${attrsHtml}</div>
    </div>
    <div class="panel">
      <div class="panel-title">装备 <small>点击查看 / 镶嵌</small></div>
      <div class="equip-grid">${slots}</div>
    </div>
    <div class="panel">
      <div class="panel-title">套装效果</div>
      ${sets}
    </div>
    <div class="panel">
      <div class="panel-title">属性 <small>全部为派生后的当前值</small></div>
      <div class="detail-list">${detailHtml}</div>
      ${h.paragonLevel > 0 ? `<div class="paragon-note">巅峰 ${h.paragonLevel} 级加成：伤害 +${pct(0.0035 * h.paragonLevel, 1)} · 生命 +${pct(0.0045 * h.paragonLevel, 1)} · 防御 +${pct(0.0035 * h.paragonLevel, 1)} · 暴伤 +${pct(0.001 * h.paragonLevel, 1)}</div>` : ''}
    </div>
    ${saveSlotsPanel(h)}`;
}

function bagTab() {
  const h = S.hero;
  const pocket = h.pocket || { level: 0, maxLevel: 3, capacity: 0, count: 0, items: [], nextCost: 0, nextCapacity: 0 };
  const seg = `
    <div class="seg">
      <button class="${S.bagTab === 'equip' ? 'active' : ''}" data-action="bag-tab" data-tab="equip">装备 ${h.bag.length}/${h.bagLimit}</button>
      <button class="${S.bagTab === 'gems' ? 'active' : ''}" data-action="bag-tab" data-tab="gems">宝石符文 ${h.gems.length}</button>
      <button class="${S.bagTab === 'pocket' ? 'active' : ''}" data-action="bag-tab" data-tab="pocket">口袋 ${pocket.count}/${pocket.capacity}</button>
    </div>`;
  if (S.bagTab === 'pocket') {
    const upgrades = pocket.level < pocket.maxLevel
      ? `<button class="btn btn-primary btn-sm" data-action="pocket-upgrade" ${h.gold >= pocket.nextCost ? '' : 'disabled'}>升级至 ${pocket.nextCapacity} 格 · ${num(pocket.nextCost)}</button>`
      : '<span class="pocket-max">已满级</span>';
    const list = pocket.items.map((it) => `
      <div class="item-card" data-action="item" data-id="${it.id}" data-context="pocket">
        <span class="item-dot" style="color:${it.color};background:${it.color}"></span>
        <div class="item-main">
          <div class="item-name" style="color:${it.color}">${esc(it.name)}</div>
          <div class="item-sub">${it.rarityName} · ${esc(it.slotName)} · iLv ${it.ilvl}</div>
        </div>
        <button class="btn btn-ghost btn-sm" data-action="pocket-withdraw-item" data-id="${it.id}">取出</button>
      </div>`).join('');
    return `
      ${heroHead()}
      <div class="panel">
        ${seg}
        <div class="pocket-head">
          <div>${esc(pocket.name || '口袋')} Lv.${pocket.level} · ${pocket.count}/${pocket.capacity} 格</div>
          ${upgrades}
        </div>
        <p class="hint" style="text-align:left;margin:0 0 10px">口袋与背包容量独立，可存放暂时不用的装备；取出后即可正常装备、镶嵌或出售。</p>
        <div class="item-list">${list || '<div class="empty-tip">口袋是空的<br>在装备背包中勾选物品并点击「放入口袋」</div>'}</div>
      </div>`;
  }
  if (S.bagTab === 'gems') {
    const validIds = new Set(h.gems.map((g) => g.id).filter(Boolean));
    for (const id of [...S.selectedGems]) {
      if (!validIds.has(id)) S.selectedGems.delete(id);
    }
    const selected = h.gems.filter((g) => S.selectedGems.has(g.id));
    const selectedGold = selected.reduce((s, g) => s + (g.sellPrice || 0), 0);
    const gemCards = h.gems.map((g, i) => `
      <div class="gem-card" data-action="gem" data-idx="${i}">
        ${g.id ? `<button class="pick ${S.selectedGems.has(g.id) ? 'on' : ''}" data-action="pick-gem" data-gem-id="${g.id}" title="选择">${S.selectedGems.has(g.id) ? '✓' : ''}</button>` : ''}
        <span class="gem-dot" style="color:${g.color};background:${g.color}"></span>
        <div class="item-main">
          <div class="item-name" style="color:${g.color}">${esc(g.name)}</div>
          <div class="item-sub">${g.kind === 'rune' ? '符文' : '宝石'} · ${esc(g.statName)} +${statValue(g.value, g.fmt)}</div>
        </div>
        <span class="item-price"><span class="coin"></span>${num(g.sellPrice)}</span>
        <span class="gem-tier">T${g.tier}</span>
      </div>`).join('');
    return `
      ${heroHead()}
      <div class="panel">
        ${seg}
        <div class="bulk-bar">
          <span>已选 <b>${selected.length}</b> 颗 · <b>${num(selectedGold)}</b> 金币</span>
          <div class="bulk-actions">
            <button class="btn btn-ghost btn-sm" data-action="select-gems" ${h.gems.length ? '' : 'disabled'}>全选</button>
            <button class="btn btn-ghost btn-sm" data-action="clear-gems" ${selected.length ? '' : 'disabled'}>清空</button>
            <button class="btn btn-danger btn-sm" data-action="gem-sell-selected" ${selected.length ? '' : 'disabled'}>出售已选</button>
            <button class="btn btn-danger btn-sm" data-action="gem-sell-all" ${h.gems.length ? '' : 'disabled'}>全部出售</button>
          </div>
        </div>
        <div class="item-list">
          ${gemCards || '<div class="empty-tip">还没有宝石或符文<br>击败精英与首领更容易获得</div>'}
        </div>
      </div>`;
  }
  if (!h.bag.length) {
    return `${heroHead()}<div class="panel">${seg}<div class="empty-tip">背包空空如也<br>去地牢里爆点装备吧</div></div>`;
  }
  // 清理已不在背包中的选中项
  const validIds = new Set(h.bag.map((i) => i.id));
  for (const id of [...S.selectedItems]) {
    if (!validIds.has(id)) S.selectedItems.delete(id);
  }
  const counts = {};
  for (const it of h.bag) counts[it.rarity] = (counts[it.rarity] || 0) + 1;
  const filters = RARITY_FILTERS.map((f) => {
    const n = f.key === 'all' ? h.bag.length : (counts[f.key] || 0);
    return `<button class="rarity-chip ${S.bagFilter === f.key ? 'active' : ''}" style="--rc:${f.color}"
      data-action="bag-filter" data-filter="${f.key}"><i></i>${f.name}<span>${n}</span></button>`;
  }).join('');
  const filtered = S.bagFilter === 'all' ? h.bag : h.bag.filter((it) => it.rarity === S.bagFilter);
  const filterName = (RARITY_FILTERS.find((f) => f.key === S.bagFilter) || {}).name || '';
  const selectedList = h.bag.filter((it) => S.selectedItems.has(it.id));
  const selectedGold = selectedList.reduce((s, it) => s + (it.sellPrice || 0), 0);
  return `
    ${heroHead()}
    <div class="panel">
      ${seg}
      <div class="rarity-filters">${filters}</div>
      <div class="bulk-bar">
        <span>已选 <b>${selectedList.length}</b> 件 · <b>${num(selectedGold)}</b> 金币</span>
        <div class="bulk-actions">
          <button class="btn btn-ghost btn-sm" data-action="select-rarity" ${filtered.length ? '' : 'disabled'}>全选当前</button>
          <button class="btn btn-ghost btn-sm" data-action="clear-selected" ${selectedList.length ? '' : 'disabled'}>清空</button>
          <button class="btn btn-ghost btn-sm" data-action="stash-deposit" ${selectedList.length ? '' : 'disabled'}>存入仓库</button>
          <button class="btn btn-ghost btn-sm" data-action="pocket-deposit" ${selectedList.length && pocket.capacity > pocket.count ? '' : 'disabled'}>放入口袋</button>
          <button class="btn btn-danger btn-sm" data-action="bulk-sell" ${selectedList.length ? '' : 'disabled'}>出售已选</button>
          ${S.bagFilter === 'all' ? '' : `<button class="btn btn-danger btn-sm" data-action="bulk-sell-filter" ${filtered.length ? '' : 'disabled'}>出售全部${filterName}</button>`}
        </div>
      </div>
      <div class="item-list">
        ${filtered.map((it) => itemCard(it, S.selectedItems.has(it.id))).join('') || '<div class="empty-tip">该品质暂无可出售装备</div>'}
      </div>
    </div>`;
}

function stashTab() {
  const h = S.hero;
  const data = S.stash;
  const items = data ? data.items : [];
  const count = data ? data.count : (h.stashCount || 0);
  const limit = data ? data.limit : (h.stashLimit || 300);
  if (!data) {
    return `${heroHead()}
      <div class="panel">
        <div class="panel-title"><span>仓库 <small>${count}/${limit} 格</small></span></div>
        <div class="empty-tip">正在读取仓库…</div>
      </div>`;
  }
  const validIds = new Set(items.map((i) => i.id));
  for (const id of [...S.stashSelected]) {
    if (!validIds.has(id)) S.stashSelected.delete(id);
  }
  const counts = {};
  for (const it of items) counts[it.rarity] = (counts[it.rarity] || 0) + 1;
  const filters = RARITY_FILTERS.map((f) => {
    const n = f.key === 'all' ? items.length : (counts[f.key] || 0);
    return `<button class="rarity-chip ${S.stashFilter === f.key ? 'active' : ''}" style="--rc:${f.color}"
      data-action="stash-filter" data-filter="${f.key}"><i></i>${f.name}<span>${n}</span></button>`;
  }).join('');
  const filtered = S.stashFilter === 'all' ? items : items.filter((it) => it.rarity === S.stashFilter);
  const filterName = (RARITY_FILTERS.find((f) => f.key === S.stashFilter) || {}).name || '';
  const selectedList = items.filter((it) => S.stashSelected.has(it.id));
  const selectedGold = selectedList.reduce((s, it) => s + (it.sellPrice || 0), 0);
  return `
    ${heroHead()}
    <div class="panel">
      <div class="panel-title">
        <span>仓库 <small>${count}/${limit} 格</small></span>
        <button class="btn btn-ghost btn-sm" data-action="stash-withdraw-all" ${items.length ? '' : 'disabled'}>全部取出</button>
      </div>
      <p class="hint" style="text-align:left;margin:0 0 10px">仓库每个角色独立存储，取出后可装备、镶嵌或出售。</p>
      ${items.length ? `
      <div class="rarity-filters">${filters}</div>
      <div class="bulk-bar">
        <span>已选 <b>${selectedList.length}</b> 件 · <b>${num(selectedGold)}</b> 金币</span>
        <div class="bulk-actions">
          <button class="btn btn-ghost btn-sm" data-action="select-stash-rarity" ${filtered.length ? '' : 'disabled'}>全选当前</button>
          <button class="btn btn-ghost btn-sm" data-action="clear-stash-selected" ${selectedList.length ? '' : 'disabled'}>清空</button>
          <button class="btn btn-primary btn-sm" data-action="stash-withdraw" ${selectedList.length ? '' : 'disabled'}>取出已选</button>
          <button class="btn btn-danger btn-sm" data-action="stash-sell" ${selectedList.length ? '' : 'disabled'}>出售已选</button>
        </div>
      </div>
      <div class="item-list">
        ${filtered.map((it) => itemCard(it, S.stashSelected.has(it.id), 'stash')).join('') || '<div class="empty-tip">该品质暂无仓库装备</div>'}
      </div>` : '<div class="empty-tip">仓库空空如也<br>在背包中勾选装备并点击「存入仓库」</div>'}
    </div>`;
}

function itemCard(item, selected, ctx = 'bag') {
  return `
    <div class="item-card ${selected ? 'selected' : ''}" data-action="item" data-id="${item.id}" data-context="${ctx}">
      <button class="pick ${selected ? 'on' : ''}" data-action="pick-item" data-id="${item.id}" title="选择">${selected ? '✓' : ''}</button>
      <span class="item-dot" style="color:${item.color};background:${item.color}"></span>
      <div class="item-main">
        <div class="item-name" style="color:${item.color}">${esc(item.name)}</div>
        <div class="item-sub">${item.rarityName} · ${esc(item.slotName)} · iLv ${item.ilvl}${item.sockets ? ` · 孔 ${item.sockets - item.freeSockets}/${item.sockets}` : ''}</div>
      </div>
      <span class="item-price"><span class="coin"></span>${num(item.sellPrice)}</span>
    </div>`;
}

function skillsTab() {
  const h = S.hero;
  const defs = (S.hello && S.hello.skills && S.hello.skills[h.class]) || [];
  const resetCost = 80 + h.level * 20;
  return `
    ${heroHead()}
    <div class="panel">
      <div class="skill-summary">
        <span>可用技能点 <b>${h.skillPoints}</b></span>
        <button class="btn btn-ghost btn-sm" data-action="reset-skills">洗点 · ${resetCost} 金币</button>
      </div>
      ${defs.map((sk) => {
        const rank = h.skills[sk.id] || 0;
        const can = h.skillPoints > 0 && rank < 10;
        return `
          <div class="skill-card">
            <div class="skill-orb" style="background:radial-gradient(circle at 35% 30%, ${sk.icon}, ${sk.icon}55);box-shadow:0 0 18px ${sk.icon}44">
              ${sk.type === 'passive' ? '被' : rank > 0 ? '技' : '锁'}
            </div>
            <div class="skill-body">
              <div class="skill-name">${esc(sk.name)}
                <span class="skill-rank">${rank} / 10</span>
                <span style="font-size:10px;color:var(--muted)">${sk.type === 'passive' ? '被动' : `自动释放${sk.mana ? ` · ${sk.mana} 法力` : ''}`}</span>
              </div>
              <div class="skill-desc">${esc(sk.desc)}</div>
            </div>
            <button class="skill-add" data-skill="${sk.id}" ${can ? '' : 'disabled'}>升级</button>
          </div>`;
      }).join('')}
    </div>`;
}

function shopTab() {
  const h = S.hero;
  const shop = h.shop;
  return `
    ${heroHead()}
    <div class="panel">
      <div class="panel-title">赌徒商人 <small>随机品质 · 可无限刷新</small></div>
      <p class="hint" style="text-align:left;margin:0 0 10px">每次刷新都会重新抽取 6 件随机品质装备，刷新次数越多费用越高，30 分钟自动重置。</p>
      <div class="item-list">
        ${shop.items.map((entry) => `
          <div class="item-card" data-action="item" data-id="${entry.item.id}" data-context="shop" data-key="${entry.key}">
            <span class="item-dot" style="color:${entry.item.color};background:${entry.item.color}"></span>
            <div class="item-main">
              <div class="item-name" style="color:${entry.item.color}">${esc(entry.item.name)}</div>
              <div class="item-sub">${entry.item.rarityName} · ${esc(entry.item.slotName)} · iLv ${entry.item.ilvl}${entry.item.sockets ? ` · 孔 ${entry.item.sockets}` : ''}</div>
            </div>
            <div class="item-price"><span class="coin"></span>${num(entry.price)}</div>
          </div>`).join('') || '<div class="empty-tip">商人已售罄，刷新试试手气</div>'}
      </div>
      <button class="btn btn-block btn-ghost btn-sm" style="margin-top:10px" data-action="shop-refresh">
        花费 ${num(shop.refreshCost)} 金币刷新${shop.rerolls ? `（已刷新 ${shop.rerolls} 次）` : ''}
      </button>
    </div>`;
}

function auctionTab() {
  const h = S.hero;
  const data = S.auction;
  const market = data ? data.list : [];
  const mine = data ? data.mine : [];
  const list = S.auctionTab === 'market' ? market : mine;
  const rows = list.map((it) => `
    <div class="item-card" data-action="${S.auctionTab === 'market' ? 'auction-detail' : 'mine-detail'}" data-id="${it.id}" data-auction="${it.auctionId}">
      <span class="item-dot" style="color:${it.color};background:${it.color}"></span>
      <div class="item-main">
        <div class="item-name" style="color:${it.color}">${esc(it.name)}</div>
        <div class="item-sub">${it.rarityName} · ${esc(it.slotName)} · iLv ${it.ilvl}</div>
      </div>
      <div style="text-align:right">
        <div class="item-price"><span class="coin"></span>${num(it.price)}</div>
        <div class="item-sub">${S.auctionTab === 'market' ? esc(it.sellerName) : '我的挂单'}</div>
      </div>
    </div>`).join('');
  return `
    ${heroHead()}
    <div class="panel">
      <div class="seg">
        <button class="${S.auctionTab === 'market' ? 'active' : ''}" data-action="auction-tab" data-tab="market">交易市场</button>
        <button class="${S.auctionTab === 'mine' ? 'active' : ''}" data-action="auction-tab" data-tab="mine">我的挂单</button>
      </div>
      <div class="panel-title" style="margin-bottom:8px">
        <span>${S.auctionTab === 'market' ? '全服挂单' : '我的挂单'}</span>
        <button class="btn btn-ghost btn-sm" data-action="auction-refresh">刷新</button>
      </div>
      ${!data ? '<div class="empty-tip">正在读取市场…</div>' : rows || '<div class="empty-tip">暂无挂单<br>在背包中点击装备即可上架</div>'}
      <p class="hint" style="margin-top:10px;text-align:left">成交收取 8% 手续费。背包中点击物品即可挂单。</p>
    </div>`;
}

// ---------------- 统计 ----------------
function longDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (!s) return '—';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d} 天 ${h} 小时`;
  if (h) return `${h} 小时 ${m} 分`;
  return `${m} 分钟`;
}

function saveSlotsPanel(h) {
  return `
    <div class="panel">
      <div class="panel-title">存档 <small>${(S.heroes || []).length}/${S.maxSlots}</small></div>
      <p class="hint" style="text-align:left;margin:0 0 10px">账号最多保存 ${S.maxSlots} 个角色，可在角色之间自由切换。</p>
      <div class="hero-save-list compact">
        ${(S.heroes || []).map((x) => `
          <div class="hero-save-card ${x.id === h.id ? 'active' : ''}">
            <div class="save-sigil" style="color:${x.color}"><i></i></div>
            <div class="save-main">
              <div class="save-name">${esc(x.name)} <small>${esc(x.className)}</small></div>
              <div class="save-sub">Lv.${x.level}${x.paragonLevel ? ` · 巅峰 ${x.paragonLevel}` : ''} · 最深层 ${x.bestDepth}</div>
            </div>
            ${x.id === h.id
              ? '<span class="save-badge">当前</span>'
              : `<button class="btn btn-ghost btn-sm" data-action="switch-hero" data-id="${x.id}">切换</button>`}
          </div>`).join('') || '<div class="empty-tip">还没有其他角色</div>'}
      </div>
      ${(S.heroes || []).length < S.maxSlots
        ? `<button class="btn btn-ghost btn-sm btn-block" style="margin-top:10px" data-action="new-hero">创建新角色</button>` : ''}
    </div>`;
}

function recordsTab() {
  const h = S.hero;
  const r = h.records || {};
  const loot = r.loot || [];
  const totalLoot = loot.reduce((s, x) => s + x.count, 0);
  const lootRows = loot.slice().reverse().map((x) => `
    <div class="loot-stat-row">
      <span class="item-dot" style="color:${x.color};background:${x.color}"></span>
      <span style="color:${x.color}">${esc(x.name)}</span>
      <div class="loot-bar"><i style="width:${totalLoot ? Math.max(3, (x.count / totalLoot) * 100) : 0}%;background:${x.color}"></i></div>
      <b>${num(x.count)}</b>
    </div>`).join('');
  return `
    ${heroHead()}
    <div class="panel">
      <div class="panel-title">生涯统计 <small>${esc(h.name)}</small></div>
      <div class="stat-grid">
        <div class="stat"><b>${num(r.kills)}</b><span>累计击杀</span></div>
        <div class="stat"><b>${num(r.gold)}</b><span>累计金币</span></div>
        <div class="stat"><b>${num(r.runs)}</b><span>探索次数</span></div>
        <div class="stat"><b>${num(r.clears)}</b><span>通关次数</span></div>
        <div class="stat"><b>${num(r.deaths)}</b><span>阵亡次数</span></div>
        <div class="stat"><b>${num(r.bestDepth)}</b><span>最深层数</span></div>
      </div>
      <div class="key-stats" style="margin-top:12px">
        <span>游玩时长 <b>${longDuration(r.playSeconds)}</b></span>
        <span>挂机时长 <b>${longDuration(r.idleSeconds)}</b></span>
        <span>宝石收获 <b>${num(r.gems)}</b></span>
      </div>
    </div>
    <div class="panel">
      <div class="panel-title">掉落品质 <small>累计 ${num(totalLoot)} 件</small></div>
      ${lootRows || '<div class="empty-tip">还没有掉落记录<br>进入地牢开始你的第一次冒险</div>'}
    </div>
    ${saveSlotsPanel(h)}`;
}

// ---------------- 弹层 ----------------
function openModal(html) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal">${html}</div>`;
  root.classList.add('show');
}

function closeModal() {
  const root = $('#modal-root');
  root.classList.remove('show');
  root.innerHTML = '';
  S.modalItem = null;
  S.modalMeta = null;
  S.bulkSellIds = [];
  S.bulkSellTarget = 'bag';
  S.sellTarget = 'bag';
  S.gemSellIds = [];
  S.gemSellAll = false;
}

function affixLines(item) {
  const base = [];
  const b = item.base || {};
  if (b.dmgMin && b.dmgMax) base.push(['伤害', `${b.dmgMin} – ${b.dmgMax}`]);
  else if (b.damage) base.push(['伤害', '+' + b.damage]);
  const def = b.defense || b.armor;
  if (def) base.push(['防御', '+' + def]);
  if (b.block) base.push(['格挡', '+' + b.block + '%']);
  const baseHtml = base.map(([k, v]) => `<div class="affix"><span>${k}</span><b>${v}</b></div>`).join('');
  const affixHtml = (item.affixes || []).map((a) => {
    const v = a.fmt === 'pct' ? pct(a.value) : (Math.round(a.value * 10) / 10);
    return `<div class="affix"><span>${esc(a.name)}</span><b>+${v}</b></div>`;
  }).join('');
  return baseHtml + affixHtml;
}

function socketLines(item) {
  if (!item.sockets) return '';
  const rows = (item.gems || []).map((g, i) => {
    if (g) {
      return `<div class="socket filled">
        <span class="gem-dot" style="color:${g.color};background:${g.color}"></span>
        <span>${esc(g.name)} <b>+${statValue(g.value, g.fmt)} ${esc(g.statName)}</b></span>
        <button class="btn btn-ghost btn-sm" data-action="unsocket" data-id="${item.id}" data-index="${i}">摘除</button>
      </div>`;
    }
    return `<div class="socket"><span class="gem-dot empty"></span><span>空镶嵌孔</span></div>`;
  }).join('');
  return `<div class="socket-list">${rows}</div>`;
}

function openItemModal(item, ctx, meta) {
  S.modalItem = item;
  S.modalMeta = meta || {};
  const setInfo = item.setId
    ? `<div class="set-desc">${esc(item.setId)} 套装<br>${esc((S.hero && (S.hero.setProgress.find((s) => s.name === item.setId) || {}).desc) || '集齐多件可激活套装效果')}</div>`
    : '';
  let actions = `<button class="btn btn-ghost" data-action="close-modal">关闭</button>`;
  if (ctx === 'bag') {
    const pocket = S.hero.pocket || { capacity: 0, count: 0 };
    actions = `
      <button class="btn btn-primary" data-action="equip" data-id="${item.id}">装备</button>
      ${pocket.capacity > pocket.count ? `<button class="btn btn-ghost" data-action="pocket-deposit-item" data-id="${item.id}">放入口袋</button>` : ''}
      <button class="btn btn-ghost" data-action="ask-sell" data-id="${item.id}">出售</button>
      <button class="btn btn-ghost" data-action="ask-list" data-id="${item.id}">上架</button>`;
  } else if (ctx === 'pocket') {
    actions = `
      <button class="btn btn-primary" data-action="pocket-withdraw-item" data-id="${item.id}">取出</button>
      <button class="btn btn-ghost" data-action="close-modal">关闭</button>`;
  } else if (ctx === 'equip') {
    actions = `
      <button class="btn btn-primary" data-action="unequip" data-id="${item.id}">卸下</button>
      <button class="btn btn-ghost" data-action="close-modal">关闭</button>`;
  } else if (ctx === 'stash') {
    actions = `
      <button class="btn btn-primary" data-action="stash-withdraw-item" data-id="${item.id}">取出</button>
      <button class="btn btn-ghost" data-action="stash-ask-sell" data-id="${item.id}">出售</button>
      <button class="btn btn-ghost" data-action="close-modal">关闭</button>`;
  } else if (ctx === 'shop') {
    actions = `
      <button class="btn btn-primary" data-action="confirm-shop-buy" data-key="${esc(meta.key)}">购买 · ${num(meta.price)}</button>
      <button class="btn btn-ghost" data-action="close-modal">关闭</button>`;
  } else if (ctx === 'mine') {
    actions = `
      <button class="btn btn-danger" data-action="auction-cancel" data-id="${meta.auctionId}">撤下挂单</button>
      <button class="btn btn-ghost" data-action="close-modal">关闭</button>`;
  } else if (ctx === 'market') {
    actions = `
      <button class="btn btn-primary" data-action="confirm-auction-buy" data-id="${meta.auctionId}">购买 · ${num(meta.price)}</button>
      <button class="btn btn-ghost" data-action="close-modal">关闭</button>`;
  }
  openModal(`
    <h2 style="color:${item.color}">${esc(item.name)}</h2>
    <div class="modal-sub">${item.rarityName} · ${esc(item.slotName)} · 物品等级 ${item.ilvl} · 需求 Lv.${item.reqLevel}${item.reqStr ? ` · 力量 ${item.reqStr}` : ''}${item.reqDex ? ` · 敏捷 ${item.reqDex}` : ''}</div>
    <div class="affix-list">${affixLines(item)}</div>
    ${socketLines(item)}
    ${setInfo}
    ${ctx === 'bag' || ctx === 'equip' || ctx === 'stash' || ctx === 'pocket' ? `<div class="modal-sub">出售价 ${num(item.sellPrice)} 金币</div>` : ''}
    <div class="modal-actions">${actions}</div>
  `);
}

function openGemModal(gem) {
  if (!gem) return;
  const candidates = SLOT_ORDER
    .map((k) => S.hero.equipped[k])
    .filter((it) => it && it.freeSockets > 0);
  const buttons = candidates.map((it) => {
    const idx = it.gems.findIndex((g) => !g);
    return `<button class="btn btn-primary btn-sm" data-action="socket-gem" data-gem="${gem.id}" data-id="${it.id}" data-index="${idx}">
      镶嵌到 ${esc(it.name)}（${it.sockets - it.freeSockets}/${it.sockets}）
    </button>`;
  }).join('');
  openModal(`
    <h2 style="color:${gem.color}">${esc(gem.name)}</h2>
    <div class="modal-sub">${gem.kind === 'rune' ? '符文' : '宝石'} · T${gem.tier} · ${esc(gem.statName)} +${statValue(gem.value, gem.fmt)}</div>
    <p class="hint" style="text-align:left;margin:0 0 8px">选择一件已穿戴且有空闲镶嵌孔的装备进行镶嵌。</p>
    <div class="modal-actions col">
      ${buttons || '<div class="empty-tip" style="padding:8px 0">当前装备没有空闲镶嵌孔<br>高品质装备拥有更多孔位</div>'}
      ${gem.id ? `<button class="btn btn-danger btn-sm" data-action="ask-gem-sell" data-gem-id="${gem.id}">出售 · ${num(gem.sellPrice)} 金币</button>` : ''}
      <button class="btn btn-ghost" data-action="close-modal">关闭</button>
    </div>
  `);
}

function openSellConfirm(item, target) {
  S.sellTarget = target === 'stash' ? 'stash' : 'bag';
  openModal(`
    <h2>出售装备</h2>
    <div class="modal-sub" style="color:${item.color}">${esc(item.name)}</div>
    <p class="hint" style="color:var(--muted);margin:8px 0 4px">将获得 ${num(item.sellPrice)} 金币，镶嵌的宝石会返还背包。</p>
    <div class="modal-actions">
      <button class="btn btn-danger" data-action="confirm-sell" data-id="${item.id}">确认出售</button>
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
    </div>`);
}

function openBulkSellConfirm(items, target = 'bag') {
  S.bulkSellIds = items.map((it) => it.id);
  S.bulkSellTarget = target === 'stash' ? 'stash' : 'bag';
  const fromStash = S.bulkSellTarget === 'stash';
  const gold = items.reduce((s, it) => s + (it.sellPrice || 0), 0);
  const gems = items.reduce((s, it) => s + Math.max(0, (it.sockets || 0) - (it.freeSockets || 0)), 0);
  const byRarity = {};
  for (const it of items) byRarity[it.rarityName] = (byRarity[it.rarityName] || 0) + 1;
  openModal(`
    <h2>批量出售</h2>
    <div class="modal-sub">将出售 ${items.length} 件${fromStash ? '仓库' : '背包'}装备${gems ? `，返还 ${gems} 颗镶嵌宝石` : ''}</div>
    <div class="affix-list">
      ${Object.entries(byRarity).map(([name, n]) => `<div class="affix"><span>${esc(name)}</span><b>${n} 件</b></div>`).join('')}
    </div>
    <div class="modal-sub" style="color:var(--gold)">预计获得 ${num(gold)} 金币</div>
    <div class="modal-actions">
      <button class="btn btn-danger" data-action="confirm-bulk-sell">确认出售</button>
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
    </div>`);
}

function openGemSellConfirm(gems, all) {
  S.gemSellAll = !!all;
  S.gemSellIds = all ? [] : gems.map((g) => g.id);
  const gold = gems.reduce((s, g) => s + (g.sellPrice || 0), 0);
  const runeCount = gems.filter((g) => g.kind === 'rune').length;
  openModal(`
    <h2>出售宝石 / 符文</h2>
    <div class="modal-sub">将出售 ${gems.length} 颗${runeCount ? `（含 ${runeCount} 枚符文）` : ''}</div>
    <div class="modal-sub" style="color:var(--gold)">预计获得 ${num(gold)} 金币</div>
    <div class="modal-actions">
      <button class="btn btn-danger" data-action="confirm-gem-sell">确认出售</button>
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
    </div>`);
}

function openPriceModal(item) {
  const suggested = Math.max(1, item.sellPrice * 3);
  openModal(`
    <h2>上架交易行</h2>
    <div class="modal-sub" style="color:${item.color}">${esc(item.name)}</div>
    <input class="input-price" id="price-input" type="number" min="1" step="1" value="${suggested}">
    <div class="tax-tip">成交后扣除 8% 手续费，挂单 48 小时</div>
    <div class="modal-actions">
      <button class="btn btn-primary" data-action="submit-price" data-id="${item.id}">确认上架</button>
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
    </div>`);
  setTimeout(() => {
    const inp = $('#price-input');
    if (inp) { inp.focus(); inp.select(); }
  }, 120);
}

function openBuyConfirm(item, auctionId) {
  const gold = S.hero ? S.hero.gold : 0;
  const enough = gold >= item.price;
  openModal(`
    <h2>购买挂单</h2>
    <div class="modal-sub" style="color:${item.color}">${esc(item.name)} · ${item.rarityName}</div>
    <div class="affix-list">${affixLines(item)}</div>
    <div class="modal-sub">价格 ${num(item.price)} 金币 · 你的金币 ${num(gold)}</div>
    <div class="modal-actions">
      <button class="btn btn-primary" data-action="auction-buy" data-id="${auctionId}" ${enough ? '' : 'disabled'}>确认购买</button>
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
    </div>`);
}

function durationText(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} 小时 ${m} 分` : `${Math.max(1, m)} 分钟`;
}

function openIdleReport(r) {
  if (!r) return;
  const items = r.items || [];
  const gems = r.gems || [];
  openModal(`
    <div class="summary-hero">
      <div class="big" style="color:var(--gold)">离线挂机收益</div>
      <div class="sub">你在「${esc(r.mapName || '')}」挂机了 ${durationText(r.seconds)}${r.capped ? '（已达 8 小时上限）' : ''}</div>
    </div>
    <div class="summary-grid">
      <div class="stat"><b>${num(r.gold)}</b><span>金币</span></div>
      <div class="stat"><b>${num(r.xp)}</b><span>经验</span></div>
      <div class="stat"><b>${r.itemCount}</b><span>装备</span></div>
      <div class="stat"><b>${r.gemCount}</b><span>宝石</span></div>
    </div>
    ${r.levels ? `<div class="set-chip on" style="justify-content:center"><b>等级提升 +${r.levels}</b></div>` : ''}
    ${r.paragon ? `<div class="set-chip on" style="justify-content:center"><b>巅峰提升 +${r.paragon}</b></div>` : ''}
    ${r.overflow ? `<div class="hint" style="margin:6px 0">背包已满，${r.overflow} 件装备自动折现 ${num(r.overflowGold)} 金币</div>` : ''}
    ${r.autoSold ? `<div class="hint" style="margin:6px 0">自动出售 ${r.autoSold} 件装备，折算 ${num(r.autoSoldGold)} 金币</div>` : ''}
    ${items.length ? `<div class="panel" style="margin-top:10px;background:rgba(255,255,255,0.02)">
      <div class="panel-title">挂机掉落 <small>${r.itemCount} 件</small></div>
      ${items.map((it) => `<div class="loot-row">
        <span class="item-dot" style="color:${it.color};background:${it.color};width:10px;height:10px;flex:0 0 10px"></span>
        <span style="color:${it.color}">${esc(it.name)}</span>
        <span class="item-sub">${it.rarityName} · ${SLOT_NAMES[it.slot] || it.slot} · iLv ${it.ilvl}</span>
      </div>`).join('')}
    </div>` : ''}
    ${gems.length ? `<div class="panel" style="margin-top:10px;background:rgba(90,169,255,0.04)">
      <div class="panel-title">挂机宝石 <small>${r.gemCount} 颗</small></div>
      ${gems.map((g) => `<div class="loot-row">
        <span class="gem-dot" style="color:${g.color};background:${g.color}"></span>
        <span style="color:${g.color}">${esc(g.name)}</span>
        <span class="item-sub">T${g.tier} · ${esc(g.statName)} +${statValue(g.value, g.fmt)}</span>
      </div>`).join('')}
    </div>` : ''}
    <div class="modal-actions">
      <button class="btn btn-primary" data-action="idle-continue" data-map="${esc(r.mapKey)}">继续挂机</button>
      <button class="btn btn-ghost" data-action="close-modal">知道了</button>
    </div>
  `);
}

function openIdleSettings(keepTemp) {
  if (!keepTemp || !S.tempIdle) {
    S.tempIdle = {
      forward: S.hero ? S.hero.idleForward !== false : true,
      autoSell: new Set((S.hero && S.hero.autoSell) || [])
    };
  }
  const t = S.tempIdle;
  const chips = RARITY_FILTERS.filter((r) => r.key !== 'all').map((r) => `
    <button class="rarity-chip ${t.autoSell.has(r.key) ? 'active' : ''}" style="--rc:${r.color}"
      data-action="idle-auto-sell" data-rarity="${r.key}">
      <i></i>${r.name}
    </button>`).join('');
  openModal(`
    <h2>挂机设置</h2>
    <div class="modal-sub">仅影响挂机模式，手动探索不受影响</div>
    <div class="panel" style="background:rgba(255,255,255,0.02)">
      <div class="panel-title">路线</div>
      <div class="idle-seg">
        <button class="btn btn-sm ${t.forward ? 'btn-ghost' : 'btn-primary'}" data-action="idle-forward" data-value="0">停留当前地图</button>
        <button class="btn btn-sm ${t.forward ? 'btn-primary' : 'btn-ghost'}" data-action="idle-forward" data-value="1">自动前进</button>
      </div>
      <div class="hint" style="margin-top:8px;text-align:left">自动前进会在通关后进入下一张已解锁地图，阵亡则停留在当前地图。</div>
    </div>
    <div class="panel" style="margin-top:10px;background:rgba(255,255,255,0.02)">
      <div class="panel-title">自动出售 <small>挂机掉落直接折算金币，不占背包</small></div>
      <div class="rarity-filters" style="margin-bottom:0">${chips}</div>
      <div class="hint" style="margin-top:8px;text-align:left">建议只勾选普通、魔法、稀有；勾选高品质会直接卖掉对应品质装备。</div>
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
      <button class="btn btn-primary" data-action="idle-settings-save">保存</button>
    </div>
  `);
}

function openSummary(data) {
  const isDeath = data.reason === 'death';
  const isClear = data.reason === 'clear';
  const title = isDeath ? '深渊吞噬了你' : isClear ? '通关成功' : '成功撤离';
  const sub = isDeath ? '金币损失 20%' : isClear ? `通关「${esc(data.mapName || '')}」全部 ${data.maxRooms || 10} 层` : '本局收益已全部带回';
  const loot = data.loot || [];
  const gems = data.gems || [];
  const paragon = data.paragonGained || 0;
  openModal(`
    <div class="summary-hero">
      <div class="big" style="color:${isDeath ? '#ff7a7a' : 'var(--gold)'}">${title}</div>
      <div class="sub">${sub}</div>
    </div>
    <div class="summary-grid">
      <div class="stat"><b>${data.room}/${data.maxRooms || 10}</b><span>层数</span></div>
      <div class="stat"><b>${num(data.kills)}</b><span>击杀</span></div>
      <div class="stat"><b>${num(data.goldGained)}</b><span>金币</span></div>
    </div>
    ${data.clearBonus ? `<div class="set-chip on" style="justify-content:center"><b>通关奖励 +${num(data.clearBonus)} 金币</b></div>` : ''}
    ${data.idleTotals && data.idleTotals.runs ? `<div class="set-chip on" style="justify-content:center"><b>挂机累计 ${data.idleTotals.runs} 轮 · +${num(data.idleTotals.gold)} 金币 · ${data.idleTotals.loot} 装备 · ${data.idleTotals.gems} 宝石</b></div>` : ''}
    ${data.levelsGained ? `<div class="set-chip on" style="justify-content:center"><b>等级提升 +${data.levelsGained}</b></div>` : ''}
    ${paragon ? `<div class="set-chip on" style="justify-content:center"><b>巅峰提升 +${paragon} · 当前巅峰 ${data.heroParagon}</b></div>` : ''}
    ${data.overflow ? `<div class="hint" style="margin:6px 0">背包已满，${data.overflow} 件装备自动折现 ${num(data.overflowGold)} 金币</div>` : ''}
    ${data.autoSold ? `<div class="hint" style="margin:6px 0">自动出售 ${data.autoSold} 件装备，折算 ${num(data.autoSoldGold)} 金币</div>` : ''}
    ${data.potionsUsed ? `<div class="hint" style="margin:6px 0">本局自动使用 ${data.potionsUsed} 瓶药水</div>` : ''}
    ${gems.length ? `<div class="panel" style="margin-top:10px;background:rgba(90,169,255,0.04)">
      <div class="panel-title">获得宝石 / 符文 <small>${gems.length} 颗</small></div>
      ${gems.map((g) => `<div class="loot-row">
        <span class="gem-dot" style="color:${g.color};background:${g.color}"></span>
        <span style="color:${g.color}">${esc(g.name)}</span>
        <span class="item-sub">T${g.tier} · ${esc(g.statName)} +${statValue(g.value, g.fmt)}</span>
      </div>`).join('')}
    </div>` : ''}
    <div class="panel" style="margin-top:12px;background:rgba(255,255,255,0.02)">
      <div class="panel-title">本局掉落 <small>${loot.length} 件</small></div>
      ${loot.length ? loot.slice(0, 10).map((it) => `
        <div class="loot-row">
          <span class="item-dot" style="color:${it.color};background:${it.color};width:10px;height:10px;flex:0 0 10px"></span>
          <span style="color:${it.color}">${esc(it.name)}</span>
          <span class="item-sub">${it.rarityName} · ${SLOT_NAMES[it.slot] || it.slot} · iLv ${it.ilvl}</span>
        </div>`).join('') + (loot.length > 10 ? `<div class="hint" style="padding-top:8px">另有 ${loot.length - 10} 件已放入背包</div>` : '') : '<div class="empty-tip" style="padding:14px 0">这一趟什么也没带回来</div>'}
    </div>
    <button class="btn btn-primary btn-block btn-lg" data-action="back-to-city">返回主城</button>
  `);
}

// ---------------- 地牢 ----------------
function enterRun(data) {
  S.runActive = true;
  S.run = data;
  S.minimized = false;
  S.lastSnap = data.snapshot;
  S.lastRoom = 0;
  $('#idle-dock').classList.add('hidden');
  $('#view').classList.add('hidden');
  $('#run-layer').classList.remove('hidden');
  const idleBtn = $('[data-action="minimize-run"]');
  const settingsBtn = $('[data-action="idle-settings"]');
  if (S.idle) {
    $('#tabs').classList.remove('hidden');
    if (idleBtn) idleBtn.classList.remove('hidden');
    if (settingsBtn) settingsBtn.classList.remove('hidden');
  } else {
    $('#tabs').classList.add('hidden');
    if (idleBtn) idleBtn.classList.add('hidden');
    if (settingsBtn) settingsBtn.classList.add('hidden');
  }
  $('#run-log').innerHTML = '';
  if (S.renderer) S.renderer.destroy();
  const canvas = $('#arena');
  S.renderer = new ArenaRenderer(canvas);
  S.renderer.push(data.snapshot);
  S.renderer.start();
  buildSkillOrbs(data.snapshot.skills || []);
  const retreat = $('#retreat-btn');
  if (retreat) retreat.textContent = S.idle ? '停止挂机' : '撤离';
  updateRunHud(data.snapshot);
  banner(data.map ? data.map.name : '深渊', `第 ${data.snapshot.room} 层`);
}

function exitRun(silent) {
  S.runActive = false;
  S.run = null;
  S.minimized = false;
  S.lastSnap = null;
  if (S.renderer) { S.renderer.destroy(); S.renderer = null; }
  $('#idle-dock').classList.add('hidden');
  $('#run-layer').classList.add('hidden');
  $('#view').classList.remove('hidden');
  $('#tabs').classList.remove('hidden');
  if (S.hero) renderCity();
  if (silent) toast('连接中断，本局已按阵亡结算', 'error');
}

function minimizeRun() {
  if (!S.runActive) return;
  if (!S.idle) { toast('手动探索中无法后台操作，请先撤离', 'error'); return; }
  S.minimized = true;
  if (S.renderer) { S.renderer.destroy(); S.renderer = null; }
  $('#run-layer').classList.add('hidden');
  $('#view').classList.remove('hidden');
  $('#tabs').classList.remove('hidden');
  $('#idle-dock').classList.remove('hidden');
  if (S.hero) renderCity();
  updateIdleDock();
}

function restoreRun() {
  if (!S.runActive) return;
  S.minimized = false;
  $('#idle-dock').classList.add('hidden');
  $('#view').classList.add('hidden');
  $('#run-layer').classList.remove('hidden');
  if (!S.renderer) {
    S.renderer = new ArenaRenderer($('#arena'));
    S.renderer.start();
  }
  if (S.lastSnap) {
    S.renderer.push(S.lastSnap);
    buildSkillOrbs(S.lastSnap.skills || []);
    updateRunHud(S.lastSnap);
  }
}

function updateIdleDock() {
  const text = $('#idle-dock-text');
  if (!text || !S.minimized) return;
  const snap = S.lastSnap;
  const title = $('#idle-dock-title');
  if (title) title.textContent = S.idle ? '后台挂机中' : '后台战斗中';
  if (!snap) return;
  const mapName = snap.map ? snap.map.name : '深渊';
  text.textContent = `${mapName} · 第 ${snap.room} 层 · 击杀 ${num(snap.runKills)} · 掉落 ${num(snap.lootCount)}`;
}

function buildSkillOrbs(skills) {
  const box = $('#run-skills');
  box.innerHTML = skills.filter((s) => s.rank > 0).map((s) => `
    <div class="cd-orb" data-skill="${s.id}" style="--p:0%;border-color:${s.icon}66;box-shadow:0 0 14px ${s.icon}33">
      <span>${esc(s.name.slice(0, 2))}</span>
    </div>`).join('');
}

function updateRunHud(snap) {
  if (!snap) return;
  const h = snap.hero;
  const mapName = snap.map ? snap.map.name : '地牢';
  const maxRooms = snap.maxRooms || 10;
  $('#run-room').textContent = `${mapName} · ${snap.room}/${maxRooms}`;
  $('#run-state').textContent = snap.status === 'transition'
    ? (S.idle ? '挂机中 · 前往下一层…' : '前往下一层…')
    : snap.status === 'ended'
      ? '结算中…'
      : (S.idle
        ? (snap.room % 5 === 0 ? '自动挂机 · 首领层' : '自动挂机中 · 自动重开')
        : (snap.room % 5 === 0 ? '首领层 · 自动战斗' : '自动战斗中 · 智能闪避'));
  $('#run-kills').textContent = num(snap.runKills);
  $('#run-gold').textContent = num(snap.runGold);
  $('#run-loot').textContent = num(snap.lootCount);
  const lvEl = $('#run-level');
  if (lvEl) lvEl.textContent = h.level;
  const xpFill = $('#run-xp-fill');
  const xpText = $('#run-xp-text');
  if (xpFill) {
    const maxed = h.level >= 60;
    const ratio = maxed
      ? (h.paragonNeed ? h.paragonExp / h.paragonNeed : 1)
      : (h.expNeed ? h.exp / h.expNeed : 0);
    xpFill.style.width = (Math.max(0, Math.min(1, ratio)) * 100).toFixed(1) + '%';
    if (xpText) {
      xpText.textContent = maxed
        ? `巅峰 ${h.paragon}`
        : `${num(h.exp)} / ${num(h.expNeed)}`;
    }
  }
  const gemEl = $('#run-gems');
  if (gemEl) gemEl.textContent = num(snap.gemCount);
  const potionEl = $('#run-potions');
  if (potionEl) potionEl.textContent = num(snap.potions || 0);
  const ratio = Math.max(0, Math.min(1, h.hp / Math.max(1, h.maxHp)));
  $('#hp-fill').style.height = (ratio * 100).toFixed(1) + '%';
  $('#hp-text').textContent = Math.ceil(h.hp);
  const orbText = $('#hp-text').parentElement;
  const small = orbText.querySelector('small');
  if (small) small.textContent = `/ ${num(h.maxHp)}`;
  const mana = Number(h.mana) || 0;
  const maxMana = Number(h.maxMana) || 0;
  const manaFill = $('#mana-fill');
  if (manaFill) manaFill.style.height = (Math.max(0, Math.min(1, mana / Math.max(1, maxMana))) * 100).toFixed(1) + '%';
  const manaText = $('#run-mana');
  if (manaText) manaText.textContent = `${num(mana)}/${num(maxMana)}`;

  for (const orb of $$('.cd-orb')) {
    const skill = (snap.skills || []).find((s) => s.id === orb.dataset.skill);
    if (!skill) continue;
    const p = skill.cd > 0 ? Math.min(100, (skill.remain / skill.cd) * 100) : 0;
    orb.style.setProperty('--p', p.toFixed(0) + '%');
    orb.style.opacity = p > 0 ? '0.65' : '1';
  }

  if (snap.room !== S.lastRoom) {
    S.lastRoom = snap.room;
    banner(`${snap.room}/${maxRooms}`, snap.room % 5 === 0 ? '首领苏醒' : '');
  }

  for (const ev of snap.events || []) {
    if (ev.t === 'loot') runLog(`获得 <span style="color:${ev.color || '#fff'}">${esc(ev.name)}</span>`);
    else if (ev.t === 'gem') runLog(`<span style="color:${ev.color || '#5aa9ff'}">${esc(ev.name)}</span>`);
    else if (ev.t === 'levelup') runLog(`<span style="color:#ffd166">等级提升至 ${ev.level}</span>`);
    else if (ev.t === 'paragonup') runLog(`<span style="color:#a98bff">巅峰提升至 ${ev.level}</span>`);
    else if (ev.t === 'room' && ev.room > 1) runLog(ev.boss ? `首领层 · 第 ${ev.room} 层` : `进入第 ${ev.room} 层`);
  }
}

function runLog(html) {
  const box = $('#run-log');
  if (!box) return;
  const div = document.createElement('div');
  div.innerHTML = html;
  box.appendChild(div);
  while (box.children.length > 5) box.removeChild(box.firstChild);
}

function banner(main, sub) {
  const el = $('#room-banner');
  if (!el) return;
  el.innerHTML = `${esc(main)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
  el.classList.remove('hidden');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(S.bannerTimer);
  S.bannerTimer = setTimeout(() => el.classList.add('hidden'), 1800);
}

// ---------------- Toast ----------------
function toast(message, kind) {
  const box = $('#toasts');
  if (!box) return;
  const div = document.createElement('div');
  div.className = 'toast ' + (kind || '');
  div.textContent = message;
  box.appendChild(div);
  setTimeout(() => div.remove(), 2800);
  while (box.children.length > 4) box.removeChild(box.firstChild);
}
const showToast = toast;

// ---------------- 交互 ----------------
function findItem(id) {
  if (!S.hero) return null;
  id = Number(id);
  const bag = S.hero.bag.find((i) => i.id === id);
  if (bag) return bag;
  if (S.stash) {
    const stashed = S.stash.items.find((i) => i.id === id);
    if (stashed) return stashed;
  }
  if (S.hero.pocket && Array.isArray(S.hero.pocket.items)) {
    const pocketed = S.hero.pocket.items.find((i) => i.id === id);
    if (pocketed) return pocketed;
  }
  for (const key of SLOT_ORDER) {
    const it = S.hero.equipped[key];
    if (it && it.id === id) return it;
  }
  return null;
}

function handleClick(e) {
  const root = $('#modal-root');
  if (e.target === root) { closeModal(); return; }
  const add = e.target.closest('.skill-add');
  if (add) {
    if (!add.disabled && add.dataset.skill) send('skill', { skillId: add.dataset.skill });
    return;
  }
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id ? Number(el.dataset.id) : null;

  switch (action) {
    case 'tab':
      S.tab = el.dataset.tab;
      if (S.tab === 'auction') S.auction = null;
      if (S.runActive && !S.minimized) minimizeRun();
      else renderCity();
      break;
    case 'pick-class':
      createClass = el.dataset.class;
      $$('.class-card').forEach((c) => c.classList.toggle('selected', c.dataset.class === createClass));
      break;
    case 'random-name': {
      const inp = $('#hero-name');
      if (inp) inp.value = randomName();
      break;
    }
    case 'create-hero': {
      const selected = $('.class-card.selected');
      const cls = createClass || (selected && selected.dataset.class) || (S.hello && S.hello.classes[0] && S.hello.classes[0].key);
      const name = ($('#hero-name') || {}).value || '';
      if (!cls) return toast('请选择职业', 'error');
      S.pendingSelect = false;
      send('createHero', { name, class: cls });
      break;
    }
    case 'new-hero':
      createClass = null;
      renderCreate();
      break;
    case 'back-select':
      S.pendingSelect = true;
      renderHeroSelect();
      break;
    case 'switch-hero': {
      const heroId = Number(el.dataset.id);
      if (!heroId) break;
      S.pendingSelect = false;
      send('switchHero', { heroId });
      break;
    }
    case 'buy-potion':
      send('buyPotion', { count: Number(el.dataset.count) || 1 });
      break;
    case 'potion-auto':
      send('potionAuto', { enabled: el.dataset.enabled === '1' });
      break;
    case 'hire-merc':
      send('hireMerc', { type: el.dataset.type });
      break;
    case 'upgrade-merc':
      send('upgradeMerc');
      break;
    case 'dismiss-merc':
      send('dismissMerc');
      break;
    case 'minimize-run':
      minimizeRun();
      break;
    case 'open-run':
      restoreRun();
      break;
    case 'idle-settings':
      openIdleSettings();
      break;
    case 'idle-forward':
      if (S.tempIdle) {
        S.tempIdle.forward = el.dataset.value === '1';
        openIdleSettings(true);
      }
      break;
    case 'idle-auto-sell':
      if (S.tempIdle) {
        const k = el.dataset.rarity;
        if (S.tempIdle.autoSell.has(k)) S.tempIdle.autoSell.delete(k);
        else S.tempIdle.autoSell.add(k);
        openIdleSettings(true);
      }
      break;
    case 'idle-settings-save':
      if (S.tempIdle) {
        send('idleSettings', { forward: S.tempIdle.forward, autoSell: [...S.tempIdle.autoSell] });
        closeModal();
        toast('挂机设置已保存', 'good');
      }
      break;
    case 'start-map':
      if (S.runActive) { toast('正在挂机，请先停止当前战斗再切换地图', 'error'); break; }
      S.mapKey = el.dataset.map;
      S.idleTotals = null;
      send('startRun', { mapKey: S.mapKey });
      break;
    case 'idle-map':
      if (S.runActive) { toast('正在挂机，请先停止当前战斗再切换地图', 'error'); break; }
      S.mapKey = el.dataset.map;
      S.idleTotals = null;
      send('startRun', { mapKey: S.mapKey, idle: true });
      break;
    case 'idle-continue':
      S.idleTotals = null;
      send('startRun', { mapKey: el.dataset.map, idle: true });
      closeModal();
      break;
    case 'map-diff':
      S.mapDiff = el.dataset.diff || 'normal';
      renderCity();
      break;
    case 'map-act':
      S.mapAct = Number(el.dataset.act) || 1;
      renderCity();
      break;
    case 'map-view':
      S.mapView = el.dataset.view === 'all' ? 'all' : 'act';
      try { localStorage.setItem('dotfall_map_view', S.mapView); } catch (e) { /* ignore */ }
      renderCity();
      break;
    case 'map-locked':
      toast(el.dataset.reason || '条件不足，继续提升后解锁', 'error');
      break;
    case 'retreat':
      send('retreat');
      break;
    case 'bag-tab':
      S.bagTab = el.dataset.tab;
      renderCity();
      break;
    case 'bag-filter':
      S.bagFilter = el.dataset.filter || 'all';
      renderCity();
      break;
    case 'pocket-deposit': {
      const ids = [...S.selectedItems];
      if (!ids.length) break;
      send('pocketDeposit', { itemIds: ids });
      S.selectedItems.clear();
      break;
    }
    case 'pocket-deposit-item':
      if (id) { send('pocketDeposit', { itemIds: [id] }); closeModal(); }
      break;
    case 'pocket-withdraw-item':
      if (id) { send('pocketWithdraw', { itemIds: [id] }); closeModal(); }
      break;
    case 'pocket-upgrade':
      send('pocketUpgrade');
      break;
    case 'pick-item': {
      const itemId = Number(el.dataset.id);
      const set = S.tab === 'stash' ? S.stashSelected : S.selectedItems;
      if (set.has(itemId)) set.delete(itemId);
      else set.add(itemId);
      renderCity();
      break;
    }
    case 'select-rarity': {
      const h = S.hero;
      const list = S.bagFilter === 'all' ? h.bag : h.bag.filter((it) => it.rarity === S.bagFilter);
      for (const it of list) S.selectedItems.add(it.id);
      renderCity();
      break;
    }
    case 'clear-selected':
      S.selectedItems.clear();
      renderCity();
      break;
    case 'bulk-sell': {
      const list = S.hero.bag.filter((it) => S.selectedItems.has(it.id));
      if (list.length) openBulkSellConfirm(list, 'bag');
      break;
    }
    case 'bulk-sell-filter': {
      const h = S.hero;
      const list = S.bagFilter === 'all' ? h.bag : h.bag.filter((it) => it.rarity === S.bagFilter);
      if (list.length) openBulkSellConfirm(list, 'bag');
      break;
    }
    case 'stash-deposit': {
      const ids = [...S.selectedItems];
      if (!ids.length) break;
      send('stashDeposit', { itemIds: ids });
      S.selectedItems.clear();
      break;
    }
    case 'stash-filter':
      S.stashFilter = el.dataset.filter || 'all';
      renderCity();
      break;
    case 'select-stash-rarity': {
      const items = S.stash ? S.stash.items : [];
      const list = S.stashFilter === 'all' ? items : items.filter((it) => it.rarity === S.stashFilter);
      for (const it of list) S.stashSelected.add(it.id);
      renderCity();
      break;
    }
    case 'clear-stash-selected':
      S.stashSelected.clear();
      renderCity();
      break;
    case 'stash-withdraw': {
      const ids = [...S.stashSelected];
      if (!ids.length) break;
      send('stashWithdraw', { itemIds: ids });
      S.stashSelected.clear();
      break;
    }
    case 'stash-withdraw-all': {
      const ids = (S.stash ? S.stash.items : []).map((it) => it.id);
      if (ids.length) send('stashWithdraw', { itemIds: ids });
      S.stashSelected.clear();
      break;
    }
    case 'stash-withdraw-item':
      if (id) {
        S.stashSelected.delete(id);
        send('stashWithdraw', { itemIds: [id] });
        closeModal();
      }
      break;
    case 'stash-ask-sell': {
      const item = findItem(id);
      if (item) openSellConfirm(item, 'stash');
      break;
    }
    case 'stash-sell': {
      const list = (S.stash ? S.stash.items : []).filter((it) => S.stashSelected.has(it.id));
      if (list.length) openBulkSellConfirm(list, 'stash');
      break;
    }
    case 'confirm-bulk-sell': {
      const target = S.bulkSellTarget;
      const ids = S.bulkSellIds.length ? [...S.bulkSellIds] : [...(target === 'stash' ? S.stashSelected : S.selectedItems)];
      if (ids.length) {
        if (target === 'stash') {
          send('stashSell', { itemIds: ids });
          for (const id of ids) S.stashSelected.delete(id);
        } else {
          send('sellBulk', { itemIds: ids });
          for (const id of ids) S.selectedItems.delete(id);
        }
      }
      closeModal();
      break;
    }
    case 'item': {
      const ctx = el.dataset.context || 'bag';
      if (ctx === 'equip') {
        const item = findItem(id);
        if (item) openItemModal(item, 'equip');
      } else if (ctx === 'shop') {
        const entry = S.hero.shop.items.find((e) => e.key === el.dataset.key);
        if (entry) openItemModal(entry.item, 'shop', { key: entry.key, price: entry.price });
      } else {
        const item = findItem(id);
        if (item) openItemModal(item, ctx === 'stash' ? 'stash' : 'bag');
      }
      break;
    }
    case 'gem': {
      const gem = S.hero.gems[Number(el.dataset.idx)];
      if (gem) openGemModal(gem);
      break;
    }
    case 'pick-gem': {
      const gid = Number(el.dataset.gemId);
      if (!gid) break;
      if (S.selectedGems.has(gid)) S.selectedGems.delete(gid);
      else S.selectedGems.add(gid);
      renderCity();
      break;
    }
    case 'select-gems':
      for (const g of S.hero.gems) if (g.id) S.selectedGems.add(g.id);
      renderCity();
      break;
    case 'clear-gems':
      S.selectedGems.clear();
      renderCity();
      break;
    case 'gem-sell-selected': {
      const list = S.hero.gems.filter((g) => S.selectedGems.has(g.id));
      if (list.length) openGemSellConfirm(list, false);
      break;
    }
    case 'gem-sell-all':
      if (S.hero.gems.length) openGemSellConfirm(S.hero.gems, true);
      break;
    case 'confirm-gem-sell':
      if (S.gemSellAll) send('sellGems', { all: true });
      else if (S.gemSellIds.length) send('sellGems', { gemIds: [...S.gemSellIds] });
      S.selectedGems.clear();
      closeModal();
      break;
    case 'ask-gem-sell': {
      const gem = S.hero.gems.find((g) => g.id === Number(el.dataset.gemId));
      if (gem) openGemSellConfirm([gem], false);
      break;
    }
    case 'socket-gem':
      send('gemSocket', { gemId: Number(el.dataset.gem), itemId: id, index: Number(el.dataset.index) });
      closeModal();
      break;
    case 'unsocket':
      send('gemUnsocket', { itemId: id, index: Number(el.dataset.index) });
      closeModal();
      break;
    case 'equip':
      if (id) { send('equip', { itemId: id }); closeModal(); }
      break;
    case 'unequip':
      if (id) { send('unequip', { itemId: id }); closeModal(); }
      break;
    case 'ask-sell': {
      const item = findItem(id);
      if (item) openSellConfirm(item);
      break;
    }
    case 'confirm-sell':
      if (id) {
        if (S.sellTarget === 'stash') {
          S.stashSelected.delete(id);
          send('stashSell', { itemIds: [id] });
        } else {
          S.selectedItems.delete(id);
          send('sell', { itemId: id });
        }
        closeModal();
      }
      break;
    case 'ask-list': {
      const item = findItem(id);
      if (item) openPriceModal(item);
      break;
    }
    case 'submit-price': {
      const price = Number(($('#price-input') || {}).value);
      if (!Number.isFinite(price) || price < 1) return toast('价格无效', 'error');
      send('auctionList', { itemId: id, price: Math.floor(price) });
      closeModal();
      setTimeout(() => send('auctionBrowse'), 300);
      break;
    }
    case 'alloc-stat': {
      const stat = el.dataset.stat;
      const amount = Number(el.dataset.amount) || 1;
      if (stat) send('allocStat', { stat, amount });
      break;
    }
    case 'skill':
      send('skill', { skillId: el.dataset.skill });
      break;
    case 'reset-skills':
      send('resetSkills');
      break;
    case 'shop-buy':
      send('shopBuy', { key: el.dataset.key });
      break;
    case 'shop-refresh':
      send('shopRefresh');
      break;
    case 'auction-refresh':
      S.auction = null;
      renderCity();
      break;
    case 'auction-tab':
      S.auctionTab = el.dataset.tab;
      renderCity();
      break;
    case 'auction-detail':
    case 'mine-detail': {
      const list = S.auction ? (action === 'auction-detail' ? S.auction.list : S.auction.mine) : [];
      const item = list.find((i) => i.id === id && i.auctionId === Number(el.dataset.auction));
      if (!item) return;
      if (action === 'auction-detail') openItemModal(item, 'market', { auctionId: item.auctionId, price: item.price });
      else openItemModal(item, 'mine', { auctionId: item.auctionId, price: item.price });
      break;
    }
    case 'confirm-auction-buy': {
      const list = S.auction ? S.auction.list : [];
      const item = list.find((i) => i.auctionId === id);
      if (item) openBuyConfirm(item, id);
      break;
    }
    case 'auction-buy':
      send('auctionBuy', { auctionId: id });
      closeModal();
      setTimeout(() => send('auctionBrowse'), 300);
      break;
    case 'auction-cancel':
      send('auctionCancel', { auctionId: id });
      closeModal();
      setTimeout(() => send('auctionBrowse'), 300);
      break;
    case 'confirm-shop-buy': {
      const key = el.dataset.key;
      send('shopBuy', { key });
      closeModal();
      break;
    }
    case 'back-to-city':
      closeModal();
      exitRun(false);
      break;
    case 'close-modal':
      closeModal();
      break;
    default:
      break;
  }
}

document.addEventListener('click', handleClick);

boot();
