import { miningPoolViews } from './mining-details';
import type { IDashboardV2 } from '../../../models/IDashboardV2';

describe('Modern mining details', () => {
  const info = (): IDashboardV2 => ({
    system: { shutdown: false, miningState: 'running' },
    stratum: { pools: [
      { active: true, connected: true, host: 'primary', user: 'address.worker' },
      { active: true, connected: true, host: 'secondary', user: 'other.worker' },
    ] },
    coinbase: { blockHeaders: [] },
    miningDetails: {
      jobs: [
        { pool: 0, blockHeight: 123, merkleDepth: 11, totalSatoshis: 100, userSatoshis: 98 },
        { pool: 1, blockHeight: 456, merkleDepth: 0, totalSatoshis: 250, userSatoshis: 0 },
      ],
      shares: [
        { pool: 1, hash: '00000000' + 'a'.repeat(56), difficulty: 1000, verified: 123, ageSeconds: 1 },
      ],
    },
  }) as IDashboardV2;

  it('keeps dual-pool jobs, payout and locally verified hashes separate', () => {
    const pools = miningPoolViews(info());
    expect(pools.length).toBe(2);
    expect(pools[0].address).toBe('address');
    expect(pools[0].txUpper).toBe(2048);
    expect(pools[0].payoutPct).toBe(98);
    expect(pools[0].share).toBeUndefined();
    expect(pools[1].txUpper).toBe(1);
    expect(pools[1].payoutPct).toBe(0);
    expect(pools[1].zeros.length).toBe(8);
    expect(pools[1].hashRest).toBe('a'.repeat(56));
  });

  it('does not present disconnected, blocked or paused pools as mining', () => {
    const d = info();
    d.stratum.pools[0].connected = false;
    expect(miningPoolViews(d).map(p => p.index)).toEqual([1]);
    d.stratum.pools[1].verifyBlocked = 'blocked';
    expect(miningPoolViews(d)).toEqual([]);
    const paused = info();
    paused.system.miningState = 'paused';
    expect(miningPoolViews(paused)).toEqual([]);
  });

  it('does not invent unavailable hashes or exact transaction counts on older firmware', () => {
    const d = info();
    delete d.miningDetails;
    d.coinbase.blockHeaders = [{ pool: 0, blockHeight: 789, networkDifficulty: 5000 }];
    const pools = miningPoolViews(d);
    expect(pools[0].legacy).toBeTrue();
    expect(pools[0].job?.blockHeight).toBe(789);
    expect(pools[0].share).toBeUndefined();
    expect(pools[0].txUpper).toBeUndefined();
    expect(pools[0].payoutPct).toBeUndefined();
  });
});
