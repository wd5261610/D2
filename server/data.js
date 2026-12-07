'use strict';

// ---------------- 等级体系 ----------------
const MAX_LEVEL = 60;
const MAX_PARAGON = 300;
const PARAGON_PER_LEVEL = {
  dmgPct: 0.0035,
  lifePct: 0.0045,
  defensePct: 0.0035,
  critDmg: 0.001
};

function expNeed(level) {
  return Math.floor(60 * Math.pow(level, 1.3));
}

function paragonExpNeed(level) {
  return Math.floor(300 + level * 60);
}

// ---------------- 职业 ----------------
const CLASSES = {
  amazon: {
    key: 'amazon',
    name: '亚马逊',
    tag: '远程 · 弓与标枪',
    color: '#69e39a',
    desc: '以敏捷与暴击主宰战场，箭矢与标枪从不落空。',
    attrs: { str: 20, dex: 25, vit: 20, enr: 15 },
    hpAdd: 30, lifePerLevel: 6, manaPerLevel: 3, lifePerVit: 11, manaPerEnr: 5,
    blockBase: 25, melee: false, range: 280,
    dmgAttr: 'dex', dmgPerPoint: 0.009,
    base: { crit: 0.14, critDmg: 1.85, skillPower: 1.05, lifeSteal: 0, dodge: 0.06, cdReduction: 0 }
  },
  sorceress: {
    key: 'sorceress',
    name: '法师',
    tag: '远程 · 元素爆发',
    color: '#6bb8ff',
    desc: '脆弱但致命，用火焰、冰霜与闪电淹没整片地牢。',
    attrs: { str: 10, dex: 25, vit: 10, enr: 35 },
    hpAdd: 20, lifePerLevel: 3, manaPerLevel: 6, lifePerVit: 7, manaPerEnr: 8,
    blockBase: 20, melee: false, range: 300,
    dmgAttr: 'enr', dmgPerPoint: 0.012,
    base: { crit: 0.06, critDmg: 1.6, skillPower: 1.4, lifeSteal: 0, dodge: 0, cdReduction: 0.05 }
  },
  necromancer: {
    key: 'necromancer',
    name: '死灵法师',
    tag: '远程 · 白骨与诅咒',
    color: '#b06cff',
    desc: '以白骨为矛、以诅咒为网，让死亡成为自己的军队。',
    attrs: { str: 15, dex: 25, vit: 15, enr: 25 },
    hpAdd: 35, lifePerLevel: 4, manaPerLevel: 5, lifePerVit: 8, manaPerEnr: 6,
    blockBase: 20, melee: false, range: 290,
    dmgAttr: 'enr', dmgPerPoint: 0.01,
    base: { crit: 0.07, critDmg: 1.7, skillPower: 1.2, lifeSteal: 0.01, dodge: 0, cdReduction: 0.03 }
  },
  paladin: {
    key: 'paladin',
    name: '圣骑士',
    tag: '近战 · 光环与盾',
    color: '#ffd166',
    desc: '以信仰为盾，用光环鼓舞自己，用圣光灼烧敌人。',
    attrs: { str: 25, dex: 20, vit: 25, enr: 15 },
    hpAdd: 45, lifePerLevel: 8, manaPerLevel: 3, lifePerVit: 13, manaPerEnr: 5,
    blockBase: 35, melee: true, range: 95,
    dmgAttr: 'str', dmgPerPoint: 0.009,
    base: { crit: 0.08, critDmg: 1.7, skillPower: 1.1, lifeSteal: 0.01, dodge: 0, cdReduction: 0.03 }
  },
  barbarian: {
    key: 'barbarian',
    name: '野蛮人',
    tag: '近战 · 狂暴与战吼',
    color: '#ff7a6b',
    desc: '以血肉为壁垒，用战吼与狂怒撕开怪群。',
    attrs: { str: 30, dex: 20, vit: 25, enr: 10 },
    hpAdd: 55, lifePerLevel: 10, manaPerLevel: 2, lifePerVit: 16, manaPerEnr: 4,
    blockBase: 20, melee: true, range: 88,
    dmgAttr: 'str', dmgPerPoint: 0.012,
    base: { crit: 0.1, critDmg: 1.9, skillPower: 1, lifeSteal: 0.02, dodge: 0, cdReduction: 0 }
  },
  druid: {
    key: 'druid',
    name: '德鲁伊',
    tag: '近战 · 自然与变身',
    color: '#63c8a0',
    desc: '与自然共振，化身巨熊，用风暴与荆棘碾碎敌人。',
    attrs: { str: 20, dex: 20, vit: 25, enr: 20 },
    hpAdd: 50, lifePerLevel: 8, manaPerLevel: 4, lifePerVit: 14, manaPerEnr: 5,
    blockBase: 25, melee: true, range: 105,
    dmgAttr: 'str', dmgPerPoint: 0.01,
    base: { crit: 0.08, critDmg: 1.75, skillPower: 1.1, lifeSteal: 0.01, dodge: 0.02, cdReduction: 0.02 }
  },
  assassin: {
    key: 'assassin',
    name: '刺客',
    tag: '近战 · 速度与暴击',
    color: '#7de3c3',
    desc: '在阴影中贴近猎物，以极快的连击与致命一击收尾。',
    attrs: { str: 20, dex: 25, vit: 20, enr: 15 },
    hpAdd: 35, lifePerLevel: 6, manaPerLevel: 4, lifePerVit: 10, manaPerEnr: 5,
    blockBase: 25, melee: true, range: 92,
    dmgAttr: 'dex', dmgPerPoint: 0.011,
    base: { crit: 0.2, critDmg: 2.0, skillPower: 1.0, lifeSteal: 0.01, dodge: 0.08, cdReduction: 0.05 }
  }
};

// 旧词缀键 → 新 D2 词缀键（兼容历史装备与旧技能配置）
const STAT_ALIASES = {
  attack: 'dmgFlat',
  hp: 'life',
  armor: 'defense',
  resist: 'resAll',
  attackPct: 'dmgPct',
  hpPct: 'lifePct',
  armorPct: 'defensePct',
  atkSpeedPct: 'ias',
  crit: 'critPct',
  moveSpeed: 'frw'
};

function canonicalStat(stat) {
  return STAT_ALIASES[stat] || stat;
}

// ---------------- 技能 ----------------
// kind: aoe | single | buff | shield | multi | summon | curse
const SKILLS = {
  amazon: [
    { id: 'a_ice', name: '冰霜箭', type: 'active', kind: 'single', icon: '#7fd4ff', cd: 3.0, mult: 2.5, splash: 52, splashMult: 0.35, slow: { amount: 0.4, duration: 2 }, mana: 8, desc: '射出一支冰霜箭，对目标造成 250% 伤害并溅射减速周围敌人 2 秒。' },
    { id: 'a_multi', name: '多重箭', type: 'active', kind: 'multi', icon: '#ffd166', cd: 7, targets: 5, mult: 1.25, mana: 14, desc: '同时射击最多 5 个敌人，每个造成 125% 伤害。' },
    { id: 'a_evade', name: '闪避', type: 'active', kind: 'buff', icon: '#69e39a', cd: 13, buff: { dodge: 0.35, duration: 5 }, mana: 10, desc: '5 秒内闪避率提升 35%。' },
    { id: 'a_pierce', name: '穿透', type: 'passive', icon: '#69e39a', per: 0.02, stat: 'critPct', desc: '每级暴击率 +2%。' },
    { id: 'a_valkyrie', name: '女武神', type: 'passive', icon: '#9fd2ff', per: 0.04, stat: 'lifePct', desc: '每级最大生命 +4%。' },
    { id: 'a_sharpen', name: '磨砺', type: 'passive', icon: '#ffd166', per: 0.05, stat: 'dmgPct', desc: '每级伤害 +5%。' },
    { id: 'a_strafe', name: '扫射', type: 'active', kind: 'multi', icon: '#ffd166', cd: 8, targets: 7, mult: 1.1, mana: 20, desc: '向周围敌人倾泻箭雨，同时攻击最多 7 个目标，每个造成 110% 伤害。' },
    { id: 'a_guided', name: '穿刺箭', type: 'active', kind: 'pierce', icon: '#9fd2ff', cd: 6, targets: 4, mult: 2.2, mana: 14, desc: '射出一支贯穿箭，命中直线上最多 4 个敌人，每个造成 220% 伤害。' },
    { id: 'a_decoy', name: '诱饵', type: 'active', kind: 'summon', icon: '#69e39a', cd: 20, mana: 18,
      summon: { type: 'decoy', name: '诱饵', count: 1, cap: 1, duration: 14, dmg: 0.55, range: 120, atkCd: 1.2, color: '#69e39a', size: 9 }, desc: '放置一个诱饵吸引敌人，诱饵会自动射击，持续 14 秒。' },
    { id: 'a_inner', name: '内视', type: 'active', kind: 'curse', icon: '#b06cff', cd: 12, radius: 200, curseAmp: 0.2, duration: 8, mana: 12, desc: '洞察敌人弱点，8 秒内范围内敌人受到额外 20% 伤害。' }
  ],
  sorceress: [
    { id: 's_fireball', name: '火球术', type: 'active', kind: 'single', icon: '#ff7648', cd: 3.2, mult: 2.6, splash: 62, splashMult: 0.6, dot: { mult: 0.3, duration: 4, element: 'fire', color: '#ff7648' }, mana: 12, desc: '投出火球，造成 260% 伤害并点燃敌人，持续 4 秒灼烧。' },
    { id: 's_frozen', name: '冰封球', type: 'active', kind: 'aoe', icon: '#63c8ff', cd: 9, radius: 140, mult: 1.8, slow: { amount: 0.4, duration: 3 }, stun: 1.0, mana: 24, desc: '冰封球炸裂，造成 180% 伤害，冻结敌人 1 秒并减速 40%。' },
    { id: 's_shield', name: '能量护盾', type: 'active', kind: 'shield', icon: '#a98bff', cd: 16, shieldPct: 0.25, duration: 6, mana: 30, desc: '获得相当于最大生命 25% 的护盾，持续 6 秒。' },
    { id: 's_fire', name: '火焰精通', type: 'passive', icon: '#ff7648', per: 0.06, stat: 'skillPowerPct', desc: '每级技能强度 +6%。' },
    { id: 's_cold', name: '冰冷精通', type: 'passive', icon: '#63c8ff', per: 0.05, stat: 'manaPct', desc: '每级最大法力 +5%。' },
    { id: 's_arcane', name: '奥术体魄', type: 'passive', icon: '#a98bff', per: 0.04, stat: 'lifePct', desc: '每级最大生命 +4%。' },
    { id: 's_chain', name: '闪电链', type: 'active', kind: 'multi', icon: '#7fd4ff', cd: 5, targets: 5, mult: 1.5, mana: 16, desc: '闪电在敌人之间跳跃，最多命中 5 个目标，每个造成 150% 伤害。' },
    { id: 's_nova', name: '新星', type: 'active', kind: 'aoe', icon: '#63c8ff', cd: 7, radius: 130, mult: 1.7, slow: { amount: 0.3, duration: 2 }, mana: 22, desc: '寒冰新星向四周爆发，对范围内敌人造成 170% 伤害并减速 2 秒。' },
    { id: 's_hydra', name: '多头蛇', type: 'active', kind: 'summon', icon: '#ff7648', cd: 18, mana: 24,
      summon: { type: 'hydra', name: '多头蛇', count: 1, cap: 1, duration: 16, dmg: 0.6, range: 160, atkCd: 1.0, color: '#ff7648', size: 10, static: true }, desc: '召唤多头蛇驻守原地，持续向附近敌人喷吐火焰，持续 16 秒。' },
    { id: 's_static', name: '静电力场', type: 'active', kind: 'percent', icon: '#a98bff', cd: 11, radius: 180, pct: 0.18, mana: 20, desc: '释放静电力场，削减范围内敌人当前生命的 18%（对首领减半）。' }
  ],
  necromancer: [
    { id: 'n_bone', name: '骨矛', type: 'active', kind: 'single', icon: '#e6e1d2', cd: 2.8, mult: 2.8, mana: 10, desc: '投射白骨长矛，对目标造成 280% 伤害。' },
    { id: 'n_corpse', name: '尸爆', type: 'active', kind: 'aoe', icon: '#b06cff', cd: 8, radius: 120, mult: 1.7, mana: 20, desc: '引爆尸体，对范围内敌人造成 170% 伤害。' },
    { id: 'n_armor', name: '白骨装甲', type: 'active', kind: 'shield', icon: '#d8d2c0', cd: 15, shieldPct: 0.22, duration: 7, mana: 22, desc: '白骨环绕，获得 22% 最大生命的护盾，持续 7 秒。' },
    { id: 'n_curse', name: '诅咒精通', type: 'passive', icon: '#b06cff', per: 0.008, stat: 'lifeSteal', desc: '每级生命偷取 +0.8%。' },
    { id: 'n_summon', name: '召唤精通', type: 'passive', icon: '#e6e1d2', per: 0.05, stat: 'skillPowerPct', desc: '每级技能强度 +5%。' },
    { id: 'n_pact', name: '黑暗契约', type: 'passive', icon: '#6f4aa8', per: 0.04, stat: 'lifePct', desc: '每级最大生命 +4%。' },
    { id: 'n_skel', name: '骷髅复苏', type: 'active', kind: 'summon', icon: '#e6e1d2', cd: 16, mana: 16,
      summon: { type: 'skeleton', name: '骷髅', count: 3, cap: 3, duration: 22, dmg: 0.45, range: 90, atkCd: 1.2, color: '#e6e1d2', size: 7 }, desc: '从白骨中唤醒最多 3 只骷髅为你作战，持续 22 秒。' },
    { id: 'n_golem', name: '黏土石魔', type: 'active', kind: 'summon', icon: '#b08b6c', cd: 22, mana: 24,
      summon: { type: 'golem', name: '黏土石魔', count: 1, cap: 1, duration: 26, dmg: 0.8, range: 95, atkCd: 1.6, color: '#b08b6c', size: 12 }, desc: '召唤黏土石魔，石魔会冲入敌阵重击敌人，持续 26 秒。' },
    { id: 'n_amp', name: '伤害加深', type: 'active', kind: 'curse', icon: '#b06cff', cd: 10, radius: 210, curseAmp: 0.35, duration: 8, mana: 14, desc: '诅咒范围内敌人，8 秒内其受到的伤害提高 35%。' },
    { id: 'n_spirit', name: '骨魂', type: 'active', kind: 'single', icon: '#d8d2c0', cd: 5, mult: 3.2, splash: 40, splashMult: 0.3, mana: 14, desc: '释放复仇骨魂，对目标造成 320% 伤害并溅射周围敌人。' }
  ],
  paladin: [
    { id: 'p_zeal', name: '白热', type: 'active', kind: 'multi', icon: '#ffd166', cd: 4.5, targets: 3, mult: 1.35, mana: 8, desc: '连续攻击最多 3 个敌人，每个造成 135% 伤害。' },
    { id: 'p_fist', name: '天堂之拳', type: 'active', kind: 'single', icon: '#ffe9a8', cd: 4, mult: 2.7, splash: 55, splashMult: 0.5, mana: 16, desc: '圣光落下，对目标造成 270% 伤害并溅射周围敌人。' },
    { id: 'p_shield', name: '圣盾', type: 'active', kind: 'shield', icon: '#ffd166', cd: 16, shieldPct: 0.28, duration: 6, mana: 24, desc: '获得相当于最大生命 28% 的护盾，持续 6 秒。' },
    { id: 'p_fanat', name: '狂热', type: 'passive', icon: '#ffb347', per: 0.04, stat: 'ias', desc: '每级攻击速度 +4%。' },
    { id: 'p_resist', name: '抗性光环', type: 'passive', icon: '#9fd2ff', per: 0.03, stat: 'resAll', desc: '每级全抗 +3%。' },
    { id: 'p_vigor', name: '活力', type: 'passive', icon: '#63e08a', per: 0.04, stat: 'lifePct', desc: '每级最大生命 +4%。' },
    { id: 'p_hammer', name: '祝福之锤', type: 'active', kind: 'aoe', icon: '#ffe9a8', cd: 5, radius: 95, mult: 2.3, stun: 0.6, mana: 16, desc: '圣光之锤环绕自身，对周围敌人造成 230% 伤害并眩晕 0.6 秒。' },
    { id: 'p_conviction', name: '审判', type: 'active', kind: 'curse', icon: '#ffd166', cd: 12, radius: 200, curseAmp: 0.28, duration: 8, mana: 16, desc: '审判光环削弱敌人，8 秒内其受到的伤害提高 28%。' },
    { id: 'p_charge', name: '冲锋', type: 'active', kind: 'leap', icon: '#fff1c9', cd: 6, radius: 55, distance: 180, stopDist: 42, mult: 2.6, mana: 10, desc: '冲锋到目标身前，对落点周围敌人造成 260% 伤害。' },
    { id: 'p_aura', name: '神圣冲击', type: 'active', kind: 'buff', icon: '#ffd166', cd: 18, buff: { attackPct: 0.2, dodge: 0.1, defensePct: 0.3, duration: 8 }, mana: 14, desc: '开启神圣光环，8 秒内攻击力 +20%、闪避 +10%、防御 +30%。' }
  ],
  barbarian: [
    { id: 'b_whirl', name: '旋风斩', type: 'active', kind: 'aoe', icon: '#ff5c5c', cd: 8, radius: 135, mult: 1.6, mana: 16, desc: '高速旋转，对周围敌人造成 160% 武器伤害。' },
    { id: 'b_frenzy', name: '狂乱', type: 'active', kind: 'multi', icon: '#ff8a5c', cd: 4, targets: 3, mult: 1.4, selfBuff: { attackPct: 0.12, duration: 5 }, mana: 8, desc: '疯狂挥砍最多 3 个敌人，每个造成 140% 伤害，并进入 5 秒狂怒（攻击 +12%）。' },
    { id: 'b_cry', name: '战吼', type: 'active', kind: 'buff', icon: '#ffb347', cd: 18, buff: { attackPct: 0.3, duration: 6 }, mana: 12, desc: '6 秒内攻击力提升 30%。' },
    { id: 'b_iron', name: '钢铁之肤', type: 'passive', icon: '#9fb1c7', per: 0.04, stat: 'defensePct', desc: '每级防御 +4%。' },
    { id: 'b_rage', name: '狂暴', type: 'passive', icon: '#ff7a6b', per: 0.05, stat: 'dmgPct', desc: '每级伤害 +5%。' },
    { id: 'b_blood', name: '嗜血', type: 'passive', icon: '#c94f6d', per: 0.01, stat: 'lifeSteal', desc: '每级生命偷取 +1%。' },
    { id: 'b_berserk', name: '狂战士', type: 'active', kind: 'single', icon: '#ff5c5c', cd: 5, mult: 3.1, stun: 0.8, mana: 10, desc: '舍弃防御的狂暴一击，对目标造成 310% 伤害并眩晕 0.8 秒。' },
    { id: 'b_double', name: '双手挥击', type: 'active', kind: 'multi', icon: '#ff8a5c', cd: 4, targets: 4, mult: 1.35, mana: 10, desc: '双手武器横扫，攻击最多 4 个敌人，每个造成 135% 伤害。' },
    { id: 'b_leap', name: '跃击', type: 'active', kind: 'leap', icon: '#ffb347', cd: 8, radius: 100, distance: 150, stopDist: 50, mult: 2.0, stun: 0.5, mana: 14, desc: '跃向目标并砸向地面，对落点周围敌人造成 200% 伤害并眩晕 0.5 秒。' },
    { id: 'b_howl', name: '威吓', type: 'active', kind: 'curse', icon: '#c94f6d', cd: 12, radius: 190, curseAmp: 0.22, duration: 7, mana: 10, desc: '发出战吼震慑敌人，7 秒内其受到的伤害提高 22%。' }
  ],
  druid: [
    { id: 'd_tornado', name: '龙卷风', type: 'active', kind: 'aoe', icon: '#63c8a0', cd: 7.5, radius: 125, mult: 1.55, stun: 0.4, mana: 18, desc: '召唤龙卷风，对范围内敌人造成 155% 伤害并眩晕 0.4 秒。' },
    { id: 'd_volcano', name: '火山爆', type: 'active', kind: 'single', icon: '#ff7648', cd: 4.5, mult: 2.7, splash: 60, splashMult: 0.55, dot: { mult: 0.25, duration: 4, element: 'fire', color: '#ff7648' }, mana: 16, desc: '地面喷发，造成 270% 伤害并点燃敌人，持续 4 秒灼烧。' },
    { id: 'd_bear', name: '熊人变化', type: 'active', kind: 'buff', icon: '#c98b3d', cd: 16, buff: { attackPct: 0.25, defensePct: 0.2, regenPct: 0.02, duration: 7 }, mana: 14, desc: '化身巨熊，7 秒内攻击力 +25%、防御 +20%，并持续回复生命。' },
    { id: 'd_nature', name: '自然专注', type: 'passive', icon: '#63c8a0', per: 0.06, stat: 'skillPowerPct', desc: '每级技能强度 +6%。' },
    { id: 'd_beast', name: '兽性', type: 'passive', icon: '#c98b3d', per: 0.02, stat: 'critPct', desc: '每级暴击率 +2%。' },
    { id: 'd_thorns', name: '荆棘', type: 'passive', icon: '#7a9b4f', per: 4, stat: 'thorns', desc: '每级荆棘伤害 +4。' },
    { id: 'd_wolf', name: '召唤狼', type: 'active', kind: 'summon', icon: '#8ea06a', cd: 16, mana: 16,
      summon: { type: 'wolf', name: '灵狼', count: 2, cap: 2, duration: 22, dmg: 0.4, range: 85, atkCd: 1.1, color: '#8ea06a', size: 8 }, desc: '召唤最多 2 只灵狼扑咬敌人，持续 22 秒。' },
    { id: 'd_summon_bear', name: '召唤熊', type: 'active', kind: 'summon', icon: '#c98b3d', cd: 22, mana: 24,
      summon: { type: 'direbear', name: '巨熊', count: 1, cap: 1, duration: 24, dmg: 0.7, range: 90, atkCd: 1.5, color: '#c98b3d', size: 13 }, desc: '召唤巨熊撕裂敌人，持续 24 秒。' },
    { id: 'd_hurricane', name: '飓风', type: 'active', kind: 'aoe', icon: '#63c8a0', cd: 8, radius: 140, mult: 1.7, slow: { amount: 0.3, duration: 2 }, mana: 20, desc: '狂暴飓风环绕自身，对范围内敌人造成 170% 伤害并减速 2 秒。' },
    { id: 'd_armageddon', name: '毁天灭地', type: 'active', kind: 'aoe', icon: '#ff7648', cd: 16, radius: 170, mult: 2.2, dot: { mult: 0.35, duration: 5, element: 'fire', color: '#ff7648' }, mana: 30, desc: '天降火雨，对大片区域敌人造成 220% 伤害并持续灼烧 5 秒。' }
  ],
  assassin: [
    { id: 'z_claw', name: '闪电爪', type: 'active', kind: 'multi', icon: '#7fd4ff', cd: 4.2, targets: 4, mult: 1.3, mana: 10, desc: '雷光连爪，攻击最多 4 个敌人，每个造成 130% 伤害。' },
    { id: 'z_phoenix', name: '凤凰击', type: 'active', kind: 'single', icon: '#ff7648', cd: 5, mult: 2.9, splash: 45, splashMult: 0.4, dot: { mult: 0.28, duration: 4, element: 'fire', color: '#ff7648' }, mana: 14, desc: '凤凰之力爆发，造成 290% 伤害并点燃周围敌人，持续 4 秒灼烧。' },
    { id: 'z_burst', name: '速度爆发', type: 'active', kind: 'buff', icon: '#7de3c3', cd: 14, buff: { dodge: 0.25, attackPct: 0.15, duration: 5 }, mana: 10, desc: '5 秒内闪避 +25%，攻击力 +15%。' },
    { id: 'z_critical', name: '致命一击', type: 'passive', icon: '#ff5c8a', per: 0.08, stat: 'critDmg', desc: '每级暴击伤害 +8%。' },
    { id: 'z_shadow', name: '影子训练', type: 'passive', icon: '#7de3c3', per: 0.02, stat: 'dodge', desc: '每级闪避率 +2%。' },
    { id: 'z_venom', name: '毒牙', type: 'passive', icon: '#63c8a0', per: 4, stat: 'dmgPois', desc: '每级毒素伤害 +4。' },
    { id: 'z_trap', name: '闪电陷阱', type: 'active', kind: 'summon', icon: '#7fd4ff', cd: 14, mana: 18,
      summon: { type: 'trap', name: '闪电陷阱', count: 2, cap: 2, duration: 18, dmg: 0.5, range: 110, atkCd: 0.8, color: '#7fd4ff', size: 8, static: true }, desc: '布置最多 2 个闪电陷阱，持续电击靠近的敌人，持续 18 秒。' },
    { id: 'z_shadowmaster', name: '影子大师', type: 'active', kind: 'summon', icon: '#7de3c3', cd: 22, mana: 22,
      summon: { type: 'shadow', name: '影子', count: 1, cap: 1, duration: 20, dmg: 0.65, range: 90, atkCd: 1.0, color: '#7de3c3', size: 9 }, desc: '召唤影子大师协同作战，持续 20 秒。' },
    { id: 'z_mind', name: '心灵爆震', type: 'active', kind: 'curse', icon: '#b06cff', cd: 10, radius: 160, curseAmp: 0.25, stun: 1.2, duration: 6, mana: 12, desc: '冲击敌人心智，眩晕 1.2 秒，并在 6 秒内使其受到的伤害提高 25%。' },
    { id: 'z_dtalon', name: '龙爪', type: 'active', kind: 'single', icon: '#ff7648', cd: 4.5, mult: 3.0, stun: 0.8, mana: 12, desc: '蓄力踢出龙爪，对目标造成 300% 伤害并眩晕 0.8 秒。' }
  ]
};

// ---------------- 难度 / 幕 / 区域 ----------------
// 参考 D2：5 幕 × 3 难度，每个区域拥有独立的等级、怪物池、底材槽位与掉落权重
const DIFFICULTIES = {
  normal: {
    key: 'normal', name: '普通', color: '#6fa8ff', tier: 0,
    reqLevel: 1, reqParagon: 0, mlvlBonus: 0,
    hpMul: 1, dmgMul: 1, goldMul: 1, xpMul: 1, dropMul: 1, dropBonus: 0, gemBonus: 0, promote: 0
  },
  nightmare: {
    key: 'nightmare', name: '噩梦', color: '#a98bff', tier: 1,
    reqLevel: 60, reqParagon: 0, mlvlBonus: 47,
    hpMul: 4.2, dmgMul: 4.6, goldMul: 4, xpMul: 4.2, dropMul: 1.5, dropBonus: 0.05, gemBonus: 2, promote: 1
  },
  hell: {
    key: 'hell', name: '地狱', color: '#ff5c3d', tier: 2,
    reqLevel: 60, reqParagon: 40, mlvlBonus: 91,
    hpMul: 16, dmgMul: 18, goldMul: 14, xpMul: 13, dropMul: 2.2, dropBonus: 0.08, gemBonus: 3, promote: 2
  }
};

const ACTS = [
  { key: 'act1', short: '第一幕', name: '第一幕 · 荒原', color: '#8d6bd6' },
  { key: 'act2', short: '第二幕', name: '第二幕 · 沙海', color: '#c98b3d' },
  { key: 'act3', short: '第三幕', name: '第三幕 · 雨林', color: '#63c8a0' },
  { key: 'act4', short: '第四幕', name: '第四幕 · 炼狱', color: '#ff7648' },
  { key: 'act5', short: '第五幕', name: '第五幕 · 王座', color: '#ff3d6e' }
];

// 每张区域都有独立掉落倾向：品质权重 + 可掉槽位 + 暗金/套装池
const AREAS = [
  { key: 'a1_moor', act: 1, name: '血沼荒原', tag: '荒原', color: '#8d6bd6', areaLevel: 1, reqLevel: 1, rooms: 8,
    desc: '泥泞与血雾笼罩的荒原，只有最低阶的魔物在此游荡。',
    pool: ['imp', 'imp', 'hound'], bossName: '血沼屠夫', loot: 'poor',
    slots: ['weapon', 'helm', 'boots', 'gloves', 'belt', 'ring1'] },
  { key: 'a1_crypt', act: 1, name: '遗忘墓穴', tag: '墓穴', color: '#8d6bd6', areaLevel: 4, reqLevel: 4, rooms: 8,
    desc: '被遗弃的家族墓穴，暗影在石棺之间低声啜泣。',
    pool: ['imp', 'hound', 'shade'], bossName: '墓穴守卫', loot: 'common',
    slots: ['helm', 'chest', 'gloves', 'belt', 'boots', 'amulet', 'ring1'] },
  { key: 'a1_barracks', act: 1, name: '铁匠营房', tag: '营房', color: '#8d6bd6', areaLevel: 7, reqLevel: 7, rooms: 8,
    desc: '荒废的军营，锈蚀的兵器堆里仍残留着杀意。',
    pool: ['imp', 'hound', 'brute'], bossName: '营房督军', loot: 'common',
    slots: ['weapon', 'offhand', 'chest', 'helm', 'gloves'] },
  { key: 'a2_desert', act: 2, name: '干涸沙海', tag: '沙海', color: '#c98b3d', areaLevel: 10, reqLevel: 10, rooms: 9,
    desc: '烈日灼烧的沙海，噬魂犬与蛮兽追逐着每一个活物。',
    pool: ['hound', 'brute', 'imp'], bossName: '沙海暴君', loot: 'magic',
    slots: ['weapon', 'offhand', 'belt', 'boots', 'ring1', 'ring2'] },
  { key: 'a2_tomb', act: 2, name: '幽深古墓', tag: '古墓', color: '#c98b3d', areaLevel: 13, reqLevel: 13, rooms: 9,
    desc: '沙海之下的王朝陵寝，陪葬品与诅咒一同沉睡。',
    pool: ['shade', 'shaman', 'hound'], bossName: '陵寝祭司', loot: 'magic',
    slots: ['amulet', 'ring1', 'ring2', 'helm', 'chest'] },
  { key: 'a2_palace', act: 2, name: '王陵地宫', tag: '地宫', color: '#c98b3d', areaLevel: 16, reqLevel: 16, rooms: 9,
    desc: '黄金与白骨堆砌的地宫，守卫者从未真正死去。',
    pool: ['brute', 'shade', 'shaman'], bossName: '王陵执政官', loot: 'rich',
    slots: ['weapon', 'offhand', 'helm', 'chest', 'amulet'] },
  { key: 'a3_jungle', act: 3, name: '腐化雨林', tag: '雨林', color: '#63c8a0', areaLevel: 19, reqLevel: 19, rooms: 9,
    desc: '藤蔓缠满尸骸，腐化萨满在雨幕中举行血祭。',
    pool: ['shaman', 'hound', 'brute'], bossName: '腐化主祭', loot: 'rich',
    slots: ['gloves', 'belt', 'boots', 'chest', 'weapon'] },
  { key: 'a3_temple', act: 3, name: '蜘蛛神殿', tag: '神殿', color: '#63c8a0', areaLevel: 22, reqLevel: 22, rooms: 9,
    desc: '蛛网覆盖的神殿深处，祭品堆成了小山。',
    pool: ['shade', 'shaman', 'brute'], bossName: '蛛后侍从', loot: 'rich',
    slots: ['amulet', 'ring1', 'ring2', 'helm', 'gloves'] },
  { key: 'a3_council', act: 3, name: '议会高塔', tag: '高塔', color: '#63c8a0', areaLevel: 25, reqLevel: 25, rooms: 9,
    desc: '高塔顶端的长老们仍在争论，脚下的城市早已化为灰烬。',
    pool: ['shaman', 'brute', 'golem'], bossName: '高塔议长', loot: 'elite',
    slots: ['weapon', 'offhand', 'helm', 'chest', 'amulet', 'ring1'] },
  { key: 'a4_river', act: 4, name: '火焰之河', tag: '火河', color: '#ff7648', areaLevel: 28, reqLevel: 28, rooms: 10,
    desc: '岩浆汇成的河流奔涌不息，火灵在热浪中起舞。',
    pool: ['brute', 'golem', 'imp'], bossName: '火河领主', loot: 'elite',
    slots: ['weapon', 'chest', 'boots', 'gloves'] },
  { key: 'a4_forge', act: 4, name: '地狱熔炉', tag: '熔炉', color: '#ff7648', areaLevel: 31, reqLevel: 31, rooms: 10,
    desc: '熔炉日夜不熄，锤声与哀嚎一同回荡。',
    pool: ['golem', 'brute', 'shaman'], bossName: '熔炉看守', loot: 'elite',
    slots: ['weapon', 'offhand', 'belt', 'gloves', 'helm'] },
  { key: 'a4_sanctuary', act: 4, name: '混沌避所', tag: '避所', color: '#ff7648', areaLevel: 34, reqLevel: 34, rooms: 10,
    desc: '混沌力量撕开的裂隙，所有怪物都带着扭曲的恶意。',
    pool: ['golem', 'shade', 'brute', 'shaman'], bossName: '混沌之影', loot: 'mythic',
    slots: ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'belt', 'boots', 'amulet', 'ring1', 'ring2'] },
  { key: 'a5_highland', act: 5, name: '血腥高地', tag: '高地', color: '#ff3d6e', areaLevel: 37, reqLevel: 37, rooms: 10,
    desc: '攻城战从未结束，高地上的旗帜浸透了血。',
    pool: ['brute', 'golem', 'hound', 'shaman'], bossName: '高地战魁', loot: 'mythic',
    slots: ['helm', 'chest', 'gloves', 'belt', 'boots'] },
  { key: 'a5_keep', act: 5, name: '世界之石要塞', tag: '要塞', color: '#ff3d6e', areaLevel: 40, reqLevel: 40, rooms: 10,
    desc: '要塞的每一块砖都在低语，守卫者早已不再是人类。',
    pool: ['golem', 'shade', 'brute'], bossName: '要塞守望者', loot: 'mythic',
    slots: ['weapon', 'offhand', 'amulet', 'ring1', 'ring2'] },
  { key: 'a5_throne', act: 5, name: '毁灭王座', tag: '王座', color: '#ff3d6e', areaLevel: 43, reqLevel: 43, rooms: 10,
    desc: '深渊的核心，王座上的存在等待着最后一位挑战者。',
    pool: ['golem', 'brute', 'shaman', 'shade', 'hound'], bossName: '毁灭之主', loot: 'mythic',
    slots: ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'belt', 'boots', 'amulet', 'ring1', 'ring2'] }
];

// 掉落品质权重表：数值为相对权重；低难度表不含套装/暗金/太古
const RARITY_TABLES = {
  poor: { common: 72, magic: 22, rare: 5.5, legendary: 0.5 },
  common: { common: 54, magic: 30, rare: 13, legendary: 3 },
  magic: { common: 40, magic: 34, rare: 20, legendary: 6 },
  rich: { common: 28, magic: 33, rare: 27, legendary: 12 },
  elite: { common: 17, magic: 31, rare: 33, legendary: 15, set: 2.6, unique: 1.4 },
  mythic: { common: 9, magic: 27, rare: 37, legendary: 18, set: 5, unique: 3.2, ancientLegendary: 0.12, ancientUnique: 0.03, ancientSet: 0.01 },
  hellish: { common: 3, magic: 21, rare: 39, legendary: 22, set: 8, unique: 5.4, ancientLegendary: 0.25, ancientUnique: 0.08, ancientSet: 0.025 }
};

const LOOT_TIER_ORDER = ['poor', 'common', 'magic', 'rich', 'elite', 'mythic', 'hellish'];

// 暗金 / 套装按幕分配：不是所有地图都会掉所有东西
const UNIQUE_POOL_BY_ACT = {
  1: ['bloodoath', 'thornring'],
  2: ['starcore', 'nightcloak'],
  3: ['embercrown', 'windstep'],
  4: ['bloodoath', 'thornring', 'starcore', 'embercrown'],
  5: ['bloodoath', 'starcore', 'thornring', 'nightcloak', 'embercrown', 'windstep']
};
const SET_POOL_BY_ACT = {
  1: ['set_bastion', 'set_ember', 'set_gale', 'set_bone', 'set_light', 'set_forest', 'set_shadow'],
  2: ['set_bastion', 'set_ember', 'set_gale', 'set_bone', 'set_light', 'set_forest', 'set_shadow'],
  3: ['set_bastion', 'set_ember', 'set_gale', 'set_bone', 'set_light', 'set_forest', 'set_shadow',
    'set_berserk', 'set_frost', 'set_hawk', 'set_plague', 'set_zeal', 'set_beast', 'set_venom'],
  4: ['set_bastion', 'set_ember', 'set_gale', 'set_bone', 'set_light', 'set_forest', 'set_shadow',
    'set_berserk', 'set_frost', 'set_hawk', 'set_plague', 'set_zeal', 'set_beast', 'set_venom'],
  5: ['set_bastion', 'set_ember', 'set_gale', 'set_bone', 'set_light', 'set_forest', 'set_shadow',
    'set_berserk', 'set_frost', 'set_hawk', 'set_plague', 'set_zeal', 'set_beast', 'set_venom',
    'set_mountain', 'set_void', 'set_wild']
};

function promoteLootTier(key, steps) {
  const idx = Math.min(LOOT_TIER_ORDER.length - 1, Math.max(0, LOOT_TIER_ORDER.indexOf(key)) + (steps || 0));
  return LOOT_TIER_ORDER[idx];
}

function buildMaps() {
  const out = [];
  const dropBase = { poor: 0.34, common: 0.37, magic: 0.4, rich: 0.43, elite: 0.47, mythic: 0.52, hellish: 0.57 };
  for (const diff of Object.values(DIFFICULTIES)) {
    for (const area of AREAS) {
      const areaLevel = area.areaLevel + diff.mlvlBonus;
      const lootKey = promoteLootTier(area.loot, diff.promote);
      const hpBase = 18 + 3.2 * Math.pow(areaLevel, 1.32);
      const hpRoom = 12 + 2.1 * Math.pow(areaLevel, 1.32);
      const dmgBase = 1.6 + 0.55 * areaLevel;
      const dmgRoom = 0.9 + 0.3 * areaLevel;
      out.push({
        key: `${diff.key}_${area.key}`,
        areaKey: area.key,
        diff: diff.key, diffName: diff.name, diffColor: diff.color, tier: diff.tier,
        act: area.act, actName: ACTS[area.act - 1].name, actShort: ACTS[area.act - 1].short,
        name: area.name, tag: `${ACTS[area.act - 1].short} · ${diff.name}`,
        color: area.color, desc: area.desc,
        reqLevel: diff.key === 'normal' ? area.reqLevel : diff.reqLevel,
        reqParagon: diff.reqParagon || 0,
        rooms: area.rooms, areaLevel,
        baseHp: Math.round(hpBase * diff.hpMul),
        hpPerRoom: Math.round(hpRoom * diff.hpMul),
        baseDmg: Math.round(dmgBase * diff.dmgMul * 10) / 10,
        dmgPerRoom: Math.round(dmgRoom * diff.dmgMul * 10) / 10,
        armorPerRoom: Math.round((0.8 + areaLevel * 0.2) * Math.sqrt(diff.dmgMul) * 10) / 10,
        goldMul: Math.round((1 + areaLevel * 0.08) * diff.goldMul * 10) / 10,
        xpMul: Math.round((0.9 + areaLevel * 0.09) * diff.xpMul * 10) / 10,
        dropMul: diff.dropMul,
        dropChance: Math.min(0.85, (dropBase[area.loot] || 0.38) + diff.dropBonus),
        gemChance: Math.min(0.35, 0.03 + area.act * 0.008 + diff.gemBonus * 0.02),
        gemMin: Math.min(5, 1 + diff.gemBonus),
        gemMax: Math.min(5, 1 + diff.gemBonus + Math.floor((area.act - 1) / 2)),
        ilvlBase: Math.max(1, areaLevel - 8), ilvlPerRoom: 1.4,
        pool: area.pool, bossName: area.bossName,
        slots: area.slots,
        rarity: RARITY_TABLES[lootKey],
        uniquePool: UNIQUE_POOL_BY_ACT[area.act] || [],
        setPool: SET_POOL_BY_ACT[area.act] || []
      });
    }
  }
  return out;
}

const MAPS = buildMaps();
const MAP_BY_KEY = Object.fromEntries(MAPS.map((m) => [m.key, m]));
const DEFAULT_MAP_KEY = MAPS[0].key;

function canEnterMap(hero, map) {
  if (!hero || !map) return { unlocked: false, reason: '地图不存在' };
  const level = Number(hero.level) || 1;
  const paragon = Number(hero.paragon_level) || 0;
  if (level < map.reqLevel) return { unlocked: false, reason: `需要等级 ${map.reqLevel}` };
  if (map.reqParagon && paragon < map.reqParagon) return { unlocked: false, reason: `需要巅峰 ${map.reqParagon}` };
  return { unlocked: true, reason: '' };
}

// ---------------- 口袋 ----------------
const POCKET_CAPACITY = [0, 5, 10, 20];
const POCKET_MAX_LEVEL = 3;
const POCKET_UPGRADE_COST = [0, 4000, 16000, 48000];

function pocketCapacity(level) {
  const lv = Math.max(0, Math.min(POCKET_MAX_LEVEL, Number(level) || 0));
  return POCKET_CAPACITY[lv];
}

// ---------------- 装备 ----------------
const SLOTS = [
  { key: 'weapon', name: '武器' },
  { key: 'offhand', name: '副手' },
  { key: 'helm', name: '头盔' },
  { key: 'chest', name: '胸甲' },
  { key: 'gloves', name: '手套' },
  { key: 'belt', name: '腰带' },
  { key: 'boots', name: '靴子' },
  { key: 'amulet', name: '项链' },
  { key: 'ring1', name: '戒指一' },
  { key: 'ring2', name: '戒指二' }
];

const EQUIP_SLOTS = SLOTS.map((s) => s.key);
const SLOT_NAME = Object.fromEntries(SLOTS.map((s) => [s.key, s.name]));
const RARITY = {
  common: { key: 'common', name: '普通', color: '#c9c9d1', mult: 1, affixes: 0, sell: 6, sockets: 0 },
  magic: { key: 'magic', name: '魔法', color: '#6fa8ff', mult: 1.15, affixes: 2, sell: 22, sockets: 1 },
  rare: { key: 'rare', name: '稀有', color: '#ffd166', mult: 1.32, affixes: 4, sell: 65, sockets: 2 },
  set: { key: 'set', name: '套装', color: '#63e08a', mult: 1.42, affixes: 3, sell: 160, sockets: 2 },
  unique: { key: 'unique', name: '暗金', color: '#ff9a3d', mult: 1.6, affixes: 4, sell: 320, sockets: 3 },
  legendary: { key: 'legendary', name: '传奇', color: '#ff5c3d', mult: 1.78, affixes: 5, sell: 700, sockets: 3 },
  ancientLegendary: { key: 'ancientLegendary', name: '太古传奇', color: '#ff3d9a', mult: 1.98, affixes: 5, sell: 1500, sockets: 4 },
  ancientUnique: { key: 'ancientUnique', name: '太古暗金', color: '#e8b923', mult: 2.3, affixes: 6, sell: 3200, sockets: 4 },
  ancientSet: { key: 'ancientSet', name: '太古套装', color: '#b06cff', mult: 2.5, affixes: 6, sell: 5200, sockets: 4 }
};

const BASES = {
  weapon: ['短剑', '战斧', '法杖', '长弓', '巨锤', '匕首'],
  offhand: ['圆盾', '魔典', '箭袋'],
  helm: ['皮帽', '铁盔', '兜帽'],
  chest: ['皮甲', '锁子甲', '长袍'],
  gloves: ['皮手套', '护手'],
  belt: ['腰带', '束带'],
  boots: ['皮靴', '战靴'],
  amulet: ['护符', '项链'],
  ring1: ['戒指', '指环'],
  ring2: ['戒指', '指环']
};

const AFFIX_POOL = {
  weapon: ['dmgPct', 'dmgFlat', 'attackRating', 'dmgFire', 'dmgCold', 'dmgLtng', 'dmgPois', 'critPct', 'critDmg', 'ias', 'lifeSteal', 'str', 'dex'],
  offhand: ['defense', 'defensePct', 'blockPct', 'life', 'resAll', 'resFire', 'resCold', 'resLtng', 'resPois', 'allStats', 'attackRating'],
  armor: ['defense', 'defensePct', 'life', 'lifePct', 'mana', 'resAll', 'resFire', 'resCold', 'resLtng', 'resPois', 'str', 'dex', 'vit', 'ias', 'fhr', 'frw', 'goldFind', 'magicFind', 'damageReduction'],
  jewelry: ['critPct', 'critDmg', 'attackRating', 'attackRatingPct', 'life', 'mana', 'resAll', 'allStats', 'lifeSteal', 'fcr', 'goldFind', 'magicFind', 'str', 'dex', 'vit', 'enr'],
  ring: ['critPct', 'critDmg', 'attackRating', 'attackRatingPct', 'life', 'mana', 'resAll', 'allStats', 'lifeSteal', 'fcr', 'goldFind', 'magicFind', 'str', 'dex', 'vit', 'enr']
};

const AFFIX_INFO = {
  str: { name: '力量', fmt: 'flat' },
  dex: { name: '敏捷', fmt: 'flat' },
  vit: { name: '体力', fmt: 'flat' },
  enr: { name: '精力', fmt: 'flat' },
  allStats: { name: '全属性', fmt: 'flat' },
  life: { name: '生命值', fmt: 'flat' },
  lifePct: { name: '生命上限', fmt: 'pct' },
  mana: { name: '法力值', fmt: 'flat' },
  manaPct: { name: '法力上限', fmt: 'pct' },
  defense: { name: '防御', fmt: 'flat' },
  defensePct: { name: '防御强化', fmt: 'pct' },
  attackRating: { name: '命中值', fmt: 'flat' },
  attackRatingPct: { name: '命中率', fmt: 'pct' },
  dmgPct: { name: '增强伤害', fmt: 'pct' },
  dmgFlat: { name: '固定伤害', fmt: 'flat' },
  dmgFire: { name: '火焰伤害', fmt: 'flat' },
  dmgCold: { name: '冰冷伤害', fmt: 'flat' },
  dmgLtng: { name: '闪电伤害', fmt: 'flat' },
  dmgPois: { name: '毒素伤害', fmt: 'flat' },
  resAll: { name: '全抗', fmt: 'pct' },
  resFire: { name: '火焰抗性', fmt: 'pct' },
  resCold: { name: '冰冷抗性', fmt: 'pct' },
  resLtng: { name: '闪电抗性', fmt: 'pct' },
  resPois: { name: '毒素抗性', fmt: 'pct' },
  blockPct: { name: '格挡率', fmt: 'pct' },
  critPct: { name: '暴击率', fmt: 'pct' },
  critDmg: { name: '暴击伤害', fmt: 'pct' },
  ias: { name: '攻击速度', fmt: 'pct' },
  fcr: { name: '施法速度', fmt: 'pct' },
  fhr: { name: '打击恢复', fmt: 'pct' },
  frw: { name: '移动速度', fmt: 'pct' },
  lifeSteal: { name: '生命偷取', fmt: 'pct' },
  manaSteal: { name: '法力偷取', fmt: 'pct' },
  thorns: { name: '荆棘', fmt: 'flat' },
  goldFind: { name: '金币获取', fmt: 'pct' },
  magicFind: { name: '魔法装备', fmt: 'pct' },
  cdReduction: { name: '冷却缩减', fmt: 'pct' },
  skillPowerPct: { name: '技能强度', fmt: 'pct' },
  dodge: { name: '闪避率', fmt: 'pct' },
  damageReduction: { name: '物理减免', fmt: 'pct' }
};

// ---------------- 宝石 / 符文 ----------------
const GEM_TYPES = {
  ruby: { key: 'ruby', name: '赤炎宝石', kind: 'gem', color: '#ff6b6b', stat: 'dmgFlat', base: 4, per: 2.2, fmt: 'flat' },
  sapphire: { key: 'sapphire', name: '碧海宝石', kind: 'gem', color: '#5aa9ff', stat: 'life', base: 26, per: 16, fmt: 'flat' },
  emerald: { key: 'emerald', name: '翠影宝石', kind: 'gem', color: '#63e08a', stat: 'critPct', base: 0.006, per: 0.004, fmt: 'pct' },
  topaz: { key: 'topaz', name: '琥珀宝石', kind: 'gem', color: '#e0b84f', stat: 'defense', base: 5, per: 3, fmt: 'flat' },
  amethyst: { key: 'amethyst', name: '紫晶宝石', kind: 'gem', color: '#a98bff', stat: 'skillPowerPct', base: 0.015, per: 0.01, fmt: 'pct' },
  diamond: { key: 'diamond', name: '金刚宝石', kind: 'gem', color: '#d8e6ff', stat: 'critDmg', base: 0.03, per: 0.025, fmt: 'pct' }
};

const RUNE_TYPES = {
  fury: { key: 'fury', name: '狂怒符文', kind: 'rune', color: '#ff8a5c', stat: 'dmgPct', base: 0.012, per: 0.009, fmt: 'pct' },
  bulwark: { key: 'bulwark', name: '壁垒符文', kind: 'rune', color: '#9fb1c7', stat: 'defensePct', base: 0.015, per: 0.011, fmt: 'pct' },
  vitality: { key: 'vitality', name: '生机符文', kind: 'rune', color: '#63e08a', stat: 'lifePct', base: 0.016, per: 0.012, fmt: 'pct' },
  haste: { key: 'haste', name: '疾速符文', kind: 'rune', color: '#ffd166', stat: 'ias', base: 0.01, per: 0.007, fmt: 'pct' },
  greed: { key: 'greed', name: '贪婪符文', kind: 'rune', color: '#e0b84f', stat: 'goldFind', base: 0.02, per: 0.016, fmt: 'pct' },
  leech: { key: 'leech', name: '汲取符文', kind: 'rune', color: '#c94f6d', stat: 'lifeSteal', base: 0.003, per: 0.0025, fmt: 'pct' }
};

const GEM_TIER_NAME = ['I', 'II', 'III', 'IV', 'V'];

// ---------------- 套装 ----------------
const SETS = {
  // 野蛮人
  set_bastion: {
    key: 'set_bastion', name: '不朽壁垒', class: 'barbarian', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { defensePct: 0.15 }, 4: { lifePct: 0.2 }, 6: { dmgPct: 0.25 } },
    desc: '2件：防御 +15% / 4件：生命 +20% / 6件：伤害 +25%'
  },
  set_berserk: {
    key: 'set_berserk', name: '狂怒战魂', class: 'barbarian', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { dmgPct: 0.12 }, 4: { lifeSteal: 0.04 }, 6: { ias: 0.2 } },
    desc: '2件：伤害 +12% / 4件：生命偷取 +4% / 6件：攻速 +20%'
  },
  set_mountain: {
    key: 'set_mountain', name: '山岳守望', class: 'barbarian', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { lifePct: 0.12 }, 4: { defensePct: 0.22 }, 6: { lifePct: 0.25 } },
    desc: '2件：生命 +12% / 4件：防御 +22% / 6件：生命 +25%'
  },
  // 法师
  set_ember: {
    key: 'set_ember', name: '星火秘仪', class: 'sorceress', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { skillPowerPct: 0.15 }, 4: { critPct: 0.05 }, 6: { cdReduction: 0.2 } },
    desc: '2件：技能强度 +15% / 4件：暴击率 +5% / 6件：冷却缩减 +20%'
  },
  set_frost: {
    key: 'set_frost', name: '霜语低鸣', class: 'sorceress', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { lifePct: 0.1 }, 4: { skillPowerPct: 0.2 }, 6: { cdReduction: 0.18 } },
    desc: '2件：生命 +10% / 4件：技能强度 +20% / 6件：冷却缩减 +18%'
  },
  set_void: {
    key: 'set_void', name: '虚空回响', class: 'sorceress', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { critPct: 0.06 }, 4: { critDmg: 0.2 }, 6: { skillPowerPct: 0.25 } },
    desc: '2件：暴击率 +6% / 4件：暴击伤害 +20% / 6件：技能强度 +25%'
  },
  // 亚马逊
  set_gale: {
    key: 'set_gale', name: '疾风猎影', class: 'amazon', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { critPct: 0.08 }, 4: { ias: 0.15 }, 6: { dmgPct: 0.3 } },
    desc: '2件：暴击率 +8% / 4件：攻速 +15% / 6件：伤害 +30%'
  },
  set_hawk: {
    key: 'set_hawk', name: '鹰眼守望', class: 'amazon', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { critDmg: 0.15 }, 4: { critPct: 0.07 }, 6: { dmgPct: 0.2 } },
    desc: '2件：暴击伤害 +15% / 4件：暴击率 +7% / 6件：伤害 +20%'
  },
  set_wild: {
    key: 'set_wild', name: '荒野行者', class: 'amazon', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { goldFind: 0.2 }, 4: { lifeSteal: 0.03 }, 6: { ias: 0.18 } },
    desc: '2件：金币获取 +20% / 4件：生命偷取 +3% / 6件：攻速 +18%'
  },
  // 死灵法师
  set_bone: {
    key: 'set_bone', name: '白骨君王', class: 'necromancer', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { skillPowerPct: 0.12 }, 4: { lifePct: 0.15 }, 6: { skillPowerPct: 0.25 } },
    desc: '2件：技能强度 +12% / 4件：生命 +15% / 6件：技能强度 +25%'
  },
  set_plague: {
    key: 'set_plague', name: '瘟疫低语', class: 'necromancer', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { lifeSteal: 0.03 }, 4: { dmgPct: 0.15 }, 6: { resAll: 0.2 } },
    desc: '2件：生命偷取 +3% / 4件：伤害 +15% / 6件：全抗 +20%'
  },
  // 圣骑士
  set_light: {
    key: 'set_light', name: '圣光庇护', class: 'paladin', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { defensePct: 0.15 }, 4: { resAll: 0.2 }, 6: { lifePct: 0.25 } },
    desc: '2件：防御 +15% / 4件：全抗 +20% / 6件：生命 +25%'
  },
  set_zeal: {
    key: 'set_zeal', name: '狂热誓约', class: 'paladin', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { ias: 0.12 }, 4: { dmgPct: 0.18 }, 6: { lifeSteal: 0.04 } },
    desc: '2件：攻速 +12% / 4件：伤害 +18% / 6件：生命偷取 +4%'
  },
  // 德鲁伊
  set_forest: {
    key: 'set_forest', name: '森林之魂', class: 'druid', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { lifePct: 0.12 }, 4: { skillPowerPct: 0.18 }, 6: { lifePct: 0.25 } },
    desc: '2件：生命 +12% / 4件：技能强度 +18% / 6件：生命 +25%'
  },
  set_beast: {
    key: 'set_beast', name: '荒野之怒', class: 'druid', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { dmgPct: 0.15 }, 4: { critPct: 0.06 }, 6: { ias: 0.18 } },
    desc: '2件：伤害 +15% / 4件：暴击率 +6% / 6件：攻速 +18%'
  },
  // 刺客
  set_shadow: {
    key: 'set_shadow', name: '暗影契约', class: 'assassin', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { critPct: 0.07 }, 4: { dodge: 0.05 }, 6: { critDmg: 0.25 } },
    desc: '2件：暴击率 +7% / 4件：闪避 +5% / 6件：暴击伤害 +25%'
  },
  set_venom: {
    key: 'set_venom', name: '毒牙之舞', class: 'assassin', color: '#63e08a',
    pieces: ['helm', 'chest', 'gloves', 'boots', 'weapon', 'ring1'],
    bonuses: { 2: { dmgPois: 20 }, 4: { lifeSteal: 0.03 }, 6: { dmgPct: 0.2 } },
    desc: '2件：毒素伤害 +20 / 4件：生命偷取 +3% / 6件：伤害 +20%'
  }
};

const SETS_BY_CLASS = {};
for (const set of Object.values(SETS)) {
  if (!SETS_BY_CLASS[set.class]) SETS_BY_CLASS[set.class] = [];
  SETS_BY_CLASS[set.class].push(set);
}

// ---------------- 暗金 ----------------
const UNIQUES = [
  { key: 'bloodoath', name: '血誓', slots: ['weapon'], affixes: { dmgPct: 0.5, lifeSteal: 0.03 }, flavor: '握柄温热，仿佛有心跳。' },
  { key: 'starcore', name: '星核', slots: ['amulet'], affixes: { skillPowerPct: 0.18, critPct: 0.05 }, flavor: '一颗不肯熄灭的星。' },
  { key: 'thornring', name: '荆棘之环', slots: ['ring1', 'ring2'], affixes: { critDmg: 0.3, dmgPct: 0.25 }, flavor: '每一道伤口都在回响。' },
  { key: 'nightcloak', name: '夜幕', slots: ['chest'], affixes: { lifePct: 0.15, dodge: 0.05 }, flavor: '影子比身体更早一步到达。' },
  { key: 'embercrown', name: '余烬之冠', slots: ['helm'], affixes: { skillPowerPct: 0.2, cdReduction: 0.08 }, flavor: '熄灭之后仍在燃烧。' },
  { key: 'windstep', name: '风痕', slots: ['boots'], affixes: { ias: 0.12, frw: 0.1 }, flavor: '它记得每一次奔跑。' }
];

// ---------------- 怪物 ----------------
const MONSTERS = {
  imp: { key: 'imp', name: '小恶魔', color: '#e06060', size: 7, hpMul: 0.8, dmgMul: 1, speed: 60, atkCd: 1.4, element: 'fire', res: { fire: 20 } },
  hound: { key: 'hound', name: '噬魂犬', color: '#e0a060', size: 6, hpMul: 0.62, dmgMul: 0.8, speed: 92, atkCd: 1.0 },
  brute: { key: 'brute', name: '蛮兽', color: '#c98b3d', size: 11, hpMul: 1.9, dmgMul: 1.55, speed: 38, atkCd: 1.8, res: { phys: 20 } },
  shade: {
    key: 'shade', name: '暗影', color: '#8d6bd6', size: 8, hpMul: 1.05, dmgMul: 1.1, speed: 46, atkCd: 1.6,
    element: 'cold', res: { cold: 40 },
    cast: { kind: 'circle', radius: 44, range: 250, warn: 1.0, cd: 4.2, dmgMul: 1.6, color: '#b49aff' }
  },
  shaman: {
    key: 'shaman', name: '腐化萨满', color: '#63c8a0', size: 9, hpMul: 1.15, dmgMul: 1.2, speed: 40, atkCd: 1.8,
    element: 'pois', res: { pois: 40 },
    cast: { kind: 'circle', radius: 58, range: 240, warn: 1.3, cd: 5.5, dmgMul: 2.2, color: '#7dffd0' }
  },
  golem: {
    key: 'golem', name: '石像鬼', color: '#7f8fa6', size: 13, hpMul: 2.7, dmgMul: 1.8, speed: 26, atkCd: 2.0,
    element: 'phys', res: { phys: 40 },
    cast: { kind: 'circle', radius: 66, range: 200, warn: 1.5, cd: 6.5, dmgMul: 2.4, color: '#b9c8dc' }
  },
  boss: {
    key: 'boss', name: '深渊领主', color: '#ff3d6e', size: 21, hpMul: 4.5, dmgMul: 1.6, speed: 34, atkCd: 1.5,
    element: 'fire', res: { phys: 30, fire: 30 },
    cast: { kind: 'circle', radius: 88, range: 310, warn: 1.4, cd: 5.0, dmgMul: 2.2, color: '#ff5c8a' }, boss: true
  }
};

const ELITE_AFFIXES = [
  { key: 'frenzy', name: '狂暴', dmgMul: 1.3 },
  { key: 'tough', name: '坚韧', hpMul: 1.6 },
  { key: 'vampiric', name: '吸血', healPct: 0.15 },
  { key: 'swift', name: '迅捷', speedMul: 1.3 }
];

const ITEM_NAMES = {
  prefix: ['锋利的', '沉重的', '幽光的', '古老的', '血染的', '风蚀的', '沉默的', '灼热的'],
  suffix: ['之怒', '之息', '之誓', '之影', '之痕', '之环', '之牙']
};

const NAME_POOL = ['夜行者', '灰烬', '孤星', '铁誓', '无灯', '苍白', '深井', '残响', '流火', '哑钟'];

// ---------------- 药水 ----------------
const POTION = {
  price: 12,
  healPct: 0.35,
  autoThreshold: 0.5,
  cooldown: 2.5,
  maxStock: 99,
  bulk: [1, 5, 10]
};

// ---------------- 佣兵 ----------------
// dmg：基于角色武器均伤的攻击系数；bonus：雇佣后常驻的属性加成
const MERCENARIES = {
  blade: {
    key: 'blade', name: '刀客', title: '佣兵 · 刀客', color: '#ff9a6b', hire: 800,
    desc: '近身缠斗，替你分担大量近战压力。',
    dmg: 0.55, atkCd: 1.15, range: 78, speed: 96,
    bonus: { goldFind: 0.12 }
  },
  ranger: {
    key: 'ranger', name: '游猎', title: '佣兵 · 游猎', color: '#69e39a', hire: 1200,
    desc: '远程点杀，优先处理远处的施法者。',
    dmg: 0.42, atkCd: 0.85, range: 230, speed: 88,
    bonus: { magicFind: 0.1 }
  },
  guard: {
    key: 'guard', name: '守卫', title: '佣兵 · 守卫', color: '#8fb8ff', hire: 1000,
    desc: '厚重护甲，提升你的最大生命与防御。',
    dmg: 0.32, atkCd: 1.6, range: 66, speed: 78,
    bonus: { lifePct: 0.1, defensePct: 0.08 }
  }
};

function mercUpgradeCost(level) {
  const lv = Math.max(1, Number(level) || 1);
  return 400 + lv * 380;
}

module.exports = {
  MAX_LEVEL, MAX_PARAGON, PARAGON_PER_LEVEL, expNeed, paragonExpNeed,
  CLASSES, STAT_ALIASES, canonicalStat, SKILLS,
  DIFFICULTIES, ACTS, AREAS, RARITY_TABLES, MAPS, MAP_BY_KEY, DEFAULT_MAP_KEY, canEnterMap,
  SLOTS, EQUIP_SLOTS, SLOT_NAME, RARITY, BASES,
  POCKET_CAPACITY, POCKET_MAX_LEVEL, POCKET_UPGRADE_COST, pocketCapacity,
  AFFIX_POOL, AFFIX_INFO, SETS, SETS_BY_CLASS, UNIQUES,
  GEM_TYPES, RUNE_TYPES, GEM_TIER_NAME,
  MONSTERS, ELITE_AFFIXES, ITEM_NAMES, NAME_POOL,
  POTION, MERCENARIES, mercUpgradeCost
};
