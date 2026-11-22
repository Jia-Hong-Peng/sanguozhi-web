import { describe, expect, it } from 'vitest';
import { balance as cfg, seasonalEvents } from '@sgz/data';
import {
  activeEvents,
  antiSnipe,
  auctionListingFee,
  auctionMinBid,
  auctionSaleSplit,
  dailyReward,
  eventMultipliers,
  guildBonus,
  guildCapacity,
  guildLevel,
  nextStreak,
} from './index';

describe('拍賣數學', () => {
  it('最低出價:沒人出價是起標價,之後至少加 5% 且至少加 1', () => {
    expect(auctionMinBid(1000, 0, cfg)).toBe(1000);
    expect(auctionMinBid(1000, 1000, cfg)).toBe(1050);
    expect(auctionMinBid(10, 10, cfg)).toBe(11);
    expect(auctionMinBid(1, 1, cfg)).toBe(2);
  });

  it('手續費與賣家所得加起來等於成交價,且都不是負數', () => {
    for (const p of [1, 7, 100, 999, 123456]) {
      const s = auctionSaleSplit(p, cfg);
      expect(s.fee + s.sellerGets).toBe(p);
      expect(s.fee).toBeGreaterThanOrEqual(0);
      expect(s.sellerGets).toBeGreaterThan(0);
    }
    expect(auctionListingFee(1, cfg)).toBe(1);
    expect(auctionListingFee(1000, cfg)).toBe(20);
  });

  it('反狙擊:結標前的時間窗內延長,超過次數不再延長', () => {
    const w = cfg.auction.antiSnipeMinutes * 60_000;
    expect(antiSnipe(10_000_000, 0, 0, cfg).extended).toBe(false);
    expect(antiSnipe(10_000_000, 10_000_000 - w + 1, 0, cfg)).toEqual({ endsAt: 10_000_000 + w, extended: true });
    expect(antiSnipe(10_000_000, 10_000_000 - 1, cfg.auction.antiSnipeMaxExtends, cfg).extended).toBe(false);
  });
});

describe('公會數學', () => {
  it('公會等級隨累計捐獻上升,有上限', () => {
    expect(guildLevel(0, cfg)).toBe(1);
    expect(guildLevel(cfg.guild.levelDonation - 1, cfg)).toBe(1);
    expect(guildLevel(cfg.guild.levelDonation, cfg)).toBe(2);
    expect(guildLevel(1e12, cfg)).toBe(cfg.guild.maxLevel);
    let prev = 0;
    for (let d = 0; d < 400_000; d += 5000) {
      const lv = guildLevel(d, cfg);
      expect(lv).toBeGreaterThanOrEqual(prev);
      prev = lv;
    }
  });

  it('加成與人數上限隨等級增加,1 級沒有加成', () => {
    expect(guildBonus(1, cfg)).toEqual({ gold: 0, exp: 0 });
    expect(guildBonus(5, cfg).gold).toBeCloseTo(0.04);
    expect(guildCapacity(1, cfg)).toBe(cfg.guild.baseMembers);
    expect(guildCapacity(3, cfg)).toBe(cfg.guild.baseMembers + 2 * cfg.guild.membersPerLevel);
  });
});

describe('簽到與活動', () => {
  it('連續簽到加成有上限,第 7 天給玉石', () => {
    const d1 = dailyReward(10, 1, cfg);
    const d7 = dailyReward(10, 7, cfg);
    const d8 = dailyReward(10, 8, cfg);
    expect(d7.gold).toBeGreaterThan(d1.gold);
    expect(d8.gold).toBe(d7.gold);
    expect(d1.jade).toBe(0);
    expect(d7.jade).toBe(cfg.daily.jadeAmount);
    expect(dailyReward(10, 14, cfg).jade).toBe(cfg.daily.jadeAmount);
  });

  it('連續天數:第一次是 1,間隔不久就加 1,太久歸零', () => {
    const h = 3_600_000;
    expect(nextStreak(0, null, 0, cfg)).toBe(1);
    expect(nextStreak(3, 0, 25 * h, cfg)).toBe(4);
    expect(nextStreak(3, 0, 49 * h, cfg)).toBe(1);
  });

  it('活動依月份啟動,同月多個活動倍率相乘', () => {
    expect(activeEvents(seasonalEvents, 1).map((e) => e.id)).toEqual(['new_year']);
    expect(activeEvents(seasonalEvents, 2)).toEqual([]);
    expect(eventMultipliers(seasonalEvents, 2)).toEqual({ gold: 1, exp: 1, drop: 1 });
    const two = [
      { id: 'a', name: 'a', description: '', months: [5], goldMult: 1.5, expMult: 1, dropMult: 1 },
      { id: 'b', name: 'b', description: '', months: [5], goldMult: 2, expMult: 1.1, dropMult: 1 },
    ];
    expect(eventMultipliers(two, 5).gold).toBeCloseTo(3);
  });

  it('活動倍率保守:每個活動的倍率在 1–1.3 之間', () => {
    for (const e of seasonalEvents) {
      for (const m of [e.goldMult, e.expMult, e.dropMult]) {
        expect(m).toBeGreaterThanOrEqual(1);
        expect(m).toBeLessThanOrEqual(1.3);
      }
    }
  });
});
