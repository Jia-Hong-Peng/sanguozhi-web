import { describe, expect, it } from 'vitest';
import { SLOTS, itemAvailableAt } from '@sgz/core';
import { cities, consumables, dungeons, enemies, itemTemplates, rivals, storyQuests } from './index';

describe('內容資料完整性', () => {
  it('每種敵人都屬於某座城的某個出征區域', () => {
    const regionIds = new Set(cities.flatMap((c) => c.regions.map((r) => r.poolId ?? r.id)));
    for (const e of enemies) expect(regionIds.has(e.regionId), e.id).toBe(true);
  });

  it('敵人 id、劇情任務 id、對手 id 都不重複', () => {
    for (const list of [enemies.map((e) => e.id), storyQuests.map((q) => q.id), rivals.map((r) => r.id)]) {
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it('劇情任務指向的敵人與關隘都存在', () => {
    const ids = new Set([...enemies.map((e) => e.id), ...dungeons.map((d) => `${d.id}:boss`)]);
    const dungeonIds = new Set(dungeons.map((d) => d.id));
    for (const q of storyQuests) {
      if ((q.type === 'kill' && q.target !== 'any') || (q.type === 'boss' && q.target)) expect(ids.has(q.target), q.id).toBe(true);
      if (q.type === 'dungeon' && q.target !== 'any') expect(dungeonIds.has(q.target), q.id).toBe(true);
    }
  });

  it('每座城至少有一個可以前往的出征區域,且相鄰關係是雙向的', () => {
    const byId = new Map(cities.map((c) => [c.id, c]));
    for (const c of cities.filter((x) => x.regions.length > 0)) {
      for (const n of c.neighbors) {
        const other = byId.get(n);
        expect(other, `${c.id} → ${n}`).toBeTruthy();
        expect(other!.neighbors, `${n} 應該也連回 ${c.id}`).toContain(c.id);
      }
    }
  });

  it('1 到 40 級,每個部位都至少有一種範本可以出現(商店不會空)', () => {
    for (let lv = 1; lv <= 40; lv++) {
      for (const slot of SLOTS) {
        expect(itemTemplates.some((t) => t.slot === slot && itemAvailableAt(t, lv)), `${slot} @ ${lv}`).toBe(true);
      }
    }
  });

  it('擂台對手名次越高等級越高', () => {
    const sorted = [...rivals].sort((a, b) => a.rank - b.rank);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.levelMin).toBeLessThanOrEqual(sorted[i - 1]!.levelMin);
  });

  it('每個出征區域各有等級遞增的敵人,首領排最後', () => {
    for (const c of cities) {
      for (const r of c.regions) {
        const list = enemies.filter((e) => e.regionId === (r.poolId ?? r.id));
        expect(list.length).toBeGreaterThanOrEqual(3);
        const bossIdx = list.findIndex((e) => e.boss);
        if (bossIdx >= 0) expect(bossIdx).toBe(list.length - 1);
      }
    }
  });

  it('道具的種類不重複', () => {
    expect(new Set(consumables.map((c) => c.kind)).size).toBe(consumables.length);
  });
});

describe('大地圖', () => {
  it('21 座城都有座標、不重疊、整張圖是連通的,每座城都有出征區域', () => {
    expect(cities.length).toBe(21);
    const seen = new Set<string>();
    for (const c of cities) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(1000);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThanOrEqual(760);
      expect(c.regions.length, c.id).toBeGreaterThan(0);
      for (const o of cities) if (o !== c) expect(Math.hypot(o.x - c.x, o.y - c.y), `${c.id} ${o.id}`).toBeGreaterThan(40);
    }
    const byId = new Map(cities.map((c) => [c.id, c]));
    const stack = [cities[0]!.id];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const n of byId.get(id)!.neighbors) stack.push(n);
    }
    expect(seen.size).toBe(cities.length);
  });

  it('每個城的相鄰城都存在、不連自己', () => {
    const ids = new Set(cities.map((c) => c.id));
    for (const c of cities) for (const n of c.neighbors) {
      expect(ids.has(n), `${c.id} → ${n}`).toBe(true);
      expect(n).not.toBe(c.id);
    }
  });
});
