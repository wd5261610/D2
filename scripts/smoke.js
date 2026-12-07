'use strict';

// 自检：地图战斗 + 装备/宝石镶嵌/赌博商店/交易行闭环（使用独立测试账号，结束后清理）
const db = require('../server/db');
const service = require('../server/service');
const { computeStats, generateItem, itemView, generateGem, rollMapRarity } = require('../server/items');
const { Run } = require('../server/engine');
const { MAP_BY_KEY } = require('../server/data');

const log = (...a) => console.log(...a);

async function main() {
  await db.initSchema();
  const devA = 'smoke_a_' + Date.now().toString(36);
  const devB = 'smoke_b_' + Date.now().toString(36);
  const accA = await db.findOrCreateAccount(devA);
  const accB = await db.findOrCreateAccount(devB);
  let heroA = await db.createHero(accA.id, '自检勇士', 'barbarian');
  let heroB = await db.createHero(accB.id, '自检买家', 'amazon');

  // 技能点
  heroA = await db.getHeroById(heroA.id);
  let r = await service.allocateSkill(heroA, 'b_whirl');
  if (r.error) throw new Error('技能加点失败: ' + r.error);
  heroA = await db.getHeroById(heroA.id);

  // 两件装备（含随机孔位）
  const it1 = generateItem({ ilvl: 2, slot: 'weapon', rarity: 'rare', classKey: 'barbarian' });
  const it2 = generateItem({ ilvl: 2, slot: 'chest', rarity: 'set', classKey: 'barbarian' });
  if (it1.sockets < 1) throw new Error('稀有装备应至少 1 个孔');
  const dbIt1 = await db.insertItem(heroA.id, it1);
  const dbIt2 = await db.insertItem(heroA.id, it2);
  r = await db.equipItem(dbIt1.id, heroA.id);
  if (r.error) throw new Error('装备失败: ' + r.error);
  r = await db.equipItem(dbIt2.id, heroA.id);
  if (r.error) throw new Error('装备失败: ' + r.error);

  // 背包规则：穿戴后必须离开背包
  let bag = await db.loadItems(heroA.id, 'bag');
  if (bag.some((i) => i.id === dbIt1.id || i.id === dbIt2.id)) throw new Error('穿戴装备仍在背包中');
  let equipped = await db.loadEquipped(heroA.id);
  if (equipped.length !== 2) throw new Error('装备位数量异常: ' + equipped.length);
  log('[bag] 穿戴后背包已移除，装备位 =', equipped.length);

  // 替换装备：旧装备必须回到背包
  const swapItem = await db.insertItem(heroA.id, generateItem({ ilvl: 2, slot: 'weapon', rarity: 'rare', classKey: 'barbarian' }));
  const swapEquip = await db.equipItem(swapItem.id, heroA.id);
  if (swapEquip.error) throw new Error('替换装备失败: ' + swapEquip.error);
  if (!(await db.loadItems(heroA.id, 'bag')).some((i) => i.id === dbIt1.id)) throw new Error('被替换的装备未回到背包');
  log('[bag] 替换下的旧装备已回到背包');

  // 宝石镶嵌 / 摘除
  const gem = await db.insertGem(heroA.id, generateGem({ tier: 3, kind: 'gem' }));
  equipped = await db.loadEquipped(heroA.id);
  const targetItem = equipped.find((i) => i.sockets > 0);
  if (!targetItem) throw new Error('测试装备缺少孔位');
  r = await db.socketGem(heroA.id, gem.id, targetItem.id, 0);
  if (r.error) throw new Error('镶嵌失败: ' + r.error);
  let afterSocket = await db.getItem(targetItem.id);
  if (!afterSocket.gems[0] || afterSocket.gems[0].name !== gem.name) throw new Error('镶嵌结果异常');
  if ((await db.loadGems(heroA.id)).some((g) => g.id === gem.id)) throw new Error('镶嵌后宝石仍在背包');
  r = await db.unsocketGem(heroA.id, targetItem.id, 0);
  if (r.error) throw new Error('摘除失败: ' + r.error);
  if (!(await db.loadGems(heroA.id)).length) throw new Error('摘除后宝石未回到背包');
  log('[gem] 镶嵌 / 摘除闭环通过');

  // 宝石 / 符文一键出售
  const gemSell = await db.sellGemsBulk(heroA.id, 'all');
  if (gemSell.error) throw new Error('宝石出售失败: ' + gemSell.error);
  if ((await db.loadGems(heroA.id)).length) throw new Error('宝石出售后仍有残留');
  log(`[gem-sell] 出售 ${gemSell.count} 颗，+${gemSell.gold} 金币`);

  // 60 级前屏蔽套装 / 暗金 / 太古
  for (let i = 0; i < 400; i++) {
    const rar = rollMapRarity(MAP_BY_KEY.normal_a5_throne, 59, 0);
    if (rar === 'set' || rar === 'unique' || rar.startsWith('ancient')) {
      throw new Error('60 级前掉落了高稀有度: ' + rar);
    }
  }
  log('[gate] 60 级前不会掉落套装 / 暗金 / 太古');

  // 口袋：升级 / 存入 / 取出
  await db.updateHero(heroA.id, { gold: 20000 });
  heroA = await db.getHeroById(heroA.id);
  const pocketUp = await service.upgradePocket(heroA);
  if (pocketUp.error) throw new Error('口袋升级失败: ' + pocketUp.error);
  const pocketTarget = await db.insertItem(heroA.id, generateItem({ ilvl: 2, slot: 'helm', rarity: 'magic', classKey: 'barbarian' }));
  const pDep = await db.pocketDeposit(heroA.id, [pocketTarget.id]);
  if (pDep.error) throw new Error('放入口袋失败: ' + pDep.error);
  if (!(await db.loadPocket(heroA.id)).some((i) => i.id === pocketTarget.id)) throw new Error('口袋中找不到装备');
  const pWd = await db.pocketWithdraw(heroA.id, [pocketTarget.id]);
  if (pWd.error) throw new Error('取出口袋失败: ' + pWd.error);
  if (!(await db.loadItems(heroA.id, 'bag')).some((i) => i.id === pocketTarget.id)) throw new Error('取出后装备不在背包');
  log(`[pocket] 升级至 ${pocketUp.level} 级（${pocketUp.capacity} 格）/ 存入取出通过`);

  // 满级转巅峰
  await db.updateHero(heroA.id, { level: 60, exp: 0, paragon_level: 0, paragon_exp: 0 });
  heroA = await db.getHeroById(heroA.id);
  equipped = await db.loadEquipped(heroA.id);
  const stats = computeStats(heroA, equipped, heroA.skills);
  log(`[stats] hp=${stats.maxHp} 伤害=${stats.damageMin}-${stats.damageMax} 防御=${stats.defense} 命中=${stats.attackRating} 格挡=${stats.block}% 四维=${stats.attrs.str}/${stats.attrs.dex}/${stats.attrs.vit}/${stats.attrs.enr} 巅峰=${stats.paragonLevel}`);

  let ended = null;
  const run = new Run({
    hero: heroA, stats, ranks: { ...heroA.skills }, equipped, map: MAP_BY_KEY.normal_a1_moor,
    getStats: () => computeStats(heroA, equipped, heroA.skills),
    onEnd: (res) => { ended = res; }
  });
  const maxTicks = 4200; // 3.5 分钟模拟
  for (let i = 0; i < maxTicks && !ended; i++) run.tick(0.05);
  if (!ended) run.finish('retreat');
  log(`[run] ${ended.reason} ${ended.mapName} room=${ended.room}/${ended.maxRooms} kills=${ended.kills} gold=${ended.goldGained} loot=${ended.loot.length} gems=${ended.gems.length} 巅峰+${ended.paragonGained}`);
  if (ended.paragonGained < 1) throw new Error('满级后经验未转化为巅峰');

  const summary = await service.finalizeRun(heroA, ended);
  log(`[finalize] gold=${summary.goldGained} loot=${summary.loot.length} gems=${summary.gems.length} overflow=${summary.overflow}`);

  const payload = await service.heroPayload(await db.getHeroById(heroA.id));
  log(`[state] bag=${payload.bag.length} gems=${payload.gems.length} gold=${payload.gold} paragon=${payload.paragonLevel} maps=${payload.maps.filter((m) => m.unlocked).length}/${payload.maps.length} shop=${payload.shop.items.length}`);
  if (payload.bag.length < 1) throw new Error('掉落未入包');
  if (!payload.shop || !Array.isArray(payload.shop.items) || !payload.shop.items.length) throw new Error('商店为空');

  // 赌博商店刷新
  await db.updateHero(heroA.id, { gold: 5000 });
  heroA = await db.getHeroById(heroA.id);
  const before = await service.getShop(heroA);
  const ref = await service.refreshShop(heroA);
  if (ref.error) throw new Error('商店刷新失败: ' + ref.error);
  if (ref.cost !== before.refreshCost) throw new Error('刷新费用异常');
  log(`[shop] 刷新费用 ${ref.cost}，下一次 ${ref.nextCost}`);

  // 商店购买
  heroA = await db.getHeroById(heroA.id);
  const shop = await service.getShop(heroA);
  const buy = await service.buyShop(heroA, shop.items[0].key);
  if (buy.error) throw new Error('商店购买失败: ' + buy.error);
  log(`[shop] bought ${buy.item.name} price=${shop.items[0].price}`);

  // 出售（宝石返还）
  const sellTarget = (await db.loadItems(heroA.id, 'bag')).find((i) => !i.equipped);
  const gemsBefore = (await db.loadGems(heroA.id)).length;
  const sell = await db.sellItem(sellTarget.id, heroA.id);
  if (sell.error) throw new Error('出售失败: ' + sell.error);
  log(`[sell] +${sell.price} 返还宝石 ${sell.gemsReturned}`);

  // 仓库：存入 / 取出 / 仓库出售
  const stashTarget = (await db.loadItems(heroA.id, 'bag')).find((i) => !i.equipped);
  if (!stashTarget) throw new Error('仓库测试缺少装备');
  const dep = await db.stashDeposit(heroA.id, [stashTarget.id]);
  if (dep.error) throw new Error('存入仓库失败: ' + dep.error);
  if (!(await db.loadStash(heroA.id)).some((i) => i.id === stashTarget.id)) throw new Error('存入后仓库中找不到装备');
  if ((await db.loadItems(heroA.id, 'bag')).some((i) => i.id === stashTarget.id)) throw new Error('存入后装备仍在背包');
  const wd = await db.stashWithdraw(heroA.id, [stashTarget.id]);
  if (wd.error) throw new Error('从仓库取出失败: ' + wd.error);
  if (!(await db.loadItems(heroA.id, 'bag')).some((i) => i.id === stashTarget.id)) throw new Error('取出后装备不在背包');
  await db.stashDeposit(heroA.id, [stashTarget.id]);
  const stashSell = await db.stashSell(heroA.id, [stashTarget.id]);
  if (stashSell.error) throw new Error('仓库出售失败: ' + stashSell.error);
  if ((await db.loadStash(heroA.id)).some((i) => i.id === stashTarget.id)) throw new Error('仓库出售后装备仍在仓库');
  log(`[stash] 存入 / 取出 / 仓库出售 +${stashSell.gold} 通过`);

  // 交易行：A 上架，B 购买
  const listItem = (await db.loadItems(heroA.id, 'bag')).find((i) => !i.equipped);
  const listed = await db.listAuction(heroA.id, listItem.id, 200);
  if (listed.error) throw new Error('上架失败: ' + listed.error);
  await db.updateHero(heroB.id, { gold: 1000 });
  const bought = await db.buyAuction(heroB.id, listed.auctionId);
  if (bought.error) throw new Error('购买失败: ' + bought.error);
  const seller = await db.getHeroById(heroA.id);
  const buyer = await db.getHeroById(heroB.id);
  log(`[auction] sellerGold=${seller.gold} buyerGold=${buyer.gold} tax=${bought.tax}`);
  if (buyer.gold !== 800) throw new Error('买家扣款异常');

  // 清理测试数据
  const ids = [heroA.id, heroB.id];
  await db.pool.query('DELETE FROM auctions WHERE seller_hero_id IN (?)', [ids]);
  await db.pool.query('DELETE FROM items WHERE hero_id IN (?)', [ids]);
  await db.pool.query('DELETE FROM gems WHERE hero_id IN (?)', [ids]);
  await db.pool.query('DELETE FROM heroes WHERE id IN (?)', [ids]);
  await db.pool.query('DELETE FROM accounts WHERE id IN (?)', [[accA.id, accB.id]]);
  log('[cleanup] ok');
  log('SMOKE PASS');
  await db.pool.end();
}

main().catch(async (e) => {
  console.error('SMOKE FAIL', e);
  try { await db.pool.end(); } catch (err) { /* ignore */ }
  process.exit(1);
});
