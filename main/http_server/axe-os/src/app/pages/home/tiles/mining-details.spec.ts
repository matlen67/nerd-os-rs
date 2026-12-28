import { miningPoolViews, p2pkCashAddress } from './mining-details';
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
    expect(pools[0].txExact).toBeFalse();
    expect(pools[0].payoutPct).toBe(98);
    expect(pools[0].share).toBeUndefined();
    expect(pools[1].txUpper).toBe(1);
    expect(pools[1].txExact).toBeTrue();
    expect(pools[1].payoutPct).toBe(0);
    expect(pools[1].zeros.length).toBe(8);
    expect(pools[1].hashRest).toBe('a'.repeat(56));
  });

  const sample = (verified: number, nibble: string) => ({
    hash: '0000000000' + nibble.repeat(54),
    difficulty: verified * 1000,
    verified,
    ageSeconds: 100 - verified,
  });

  it('shows the four preceding genuine shares of each pool, newest first', () => {
    const d = info();
    d.miningDetails.shares = [
      { pool: 0, ...sample(20, 'a'), recent: [
        sample(19, 'b'), sample(18, 'c'), sample(17, 'd'), sample(16, 'e'),
      ] },
      { pool: 1, ...sample(9, 'f'), recent: [sample(8, '1'), sample(7, '2')] },
    ];
    const pools = miningPoolViews(d);
    expect(pools[0].share?.verified).toBe(20);
    expect(pools[0].recentShares.map(s => s.verified)).toEqual([19, 18, 17, 16]);
    expect(pools[1].recentShares.map(s => s.verified)).toEqual([8, 7]);
    expect(pools[0].recentShares[0].zeros).toBe('0000000000');
    expect(pools[0].recentShares[0].shortRest).toBe('bbbbbbbb…bbbb');
    expect(pools[0].recentShares[0].hash).toBe(sample(19, 'b').hash);
    expect(pools[0].recentShares[0].difficulty).toBe(19000);
    expect(pools[0].recentShares[0].ageSeconds).toBe(81);
    expect(d.miningDetails.shares[0].recent.length).toBe(4);
  });

  it('omits absent, invalid, duplicate and out-of-order samples and caps the list', () => {
    const d = info();
    expect(miningPoolViews(d).every(p => p.recentShares.length === 0)).toBeTrue();
    d.miningDetails.shares = [{ pool: 0, ...sample(20, 'a'), recent: [
      sample(20, 'a'),
      { ...sample(19, 'b'), hash: 'bad' },
      { ...sample(18, 'c'), difficulty: NaN },
      sample(17, 'd'), sample(18, 'e'), sample(16, 'd'),
      sample(15, 'f'), sample(14, '1'), sample(13, '2'), sample(12, '3'),
    ] }];
    expect(miningPoolViews(d)[0].recentShares.map(s => s.verified)).toEqual([17, 15, 14, 13]);
    d.stratum.pools[0].connected = false;
    expect(miningPoolViews(d).map(p => p.recentShares.length)).toEqual([0]);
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
    expect(pools[0].txExact).toBeFalse();
    expect(pools[0].payoutPct).toBeUndefined();
  });

  const dvtPubKey = '02114e157d511bb0352de6a9406024b6ae06a9a008c462024cc92297cef3f2cd03';
  const dvtAddress = 'devault:qq33l33kpe6e9teyydq49krln9az5xlhsc2t35s2t6';

  it('derives the exact explorer CashAddr from the DVT public key only with a valid explicit prefix', () => {
    expect(p2pkCashAddress(dvtPubKey, dvtAddress)).toBe(dvtAddress);
    expect(p2pkCashAddress(dvtPubKey, dvtAddress.toUpperCase())).toBe(dvtAddress);
    expect(p2pkCashAddress(dvtPubKey, 'pool-account')).toBeUndefined();
    expect(p2pkCashAddress(dvtPubKey, dvtAddress.slice(0, -1) + 'q')).toBeUndefined();
    expect(p2pkCashAddress(dvtPubKey, dvtAddress.slice(8))).toBeUndefined();
    expect(p2pkCashAddress('02abcd', dvtAddress)).toBeUndefined();
  });

  it('preserves the full P2PK key with an unknown network and does not change payout matching', () => {
    const d = info();
    d.miningDetails.jobs[0].outputs = [{
      satoshis: 5300000000, isUser: false, opReturn: false,
      publicKey: dvtPubKey, script: '21' + dvtPubKey, scriptTruncated: true,
    }];
    d.stratum.pools[0].user = 'mining-dutch-account.worker';
    let output = miningPoolViews(d)[0].outputs[0];
    expect(output.publicKey).toBe(dvtPubKey);
    expect(output.p2pkAddress).toBeUndefined();
    expect(output.isUser).toBeFalse();
    d.stratum.pools[0].user = dvtAddress + '.worker';
    output = miningPoolViews(d)[0].outputs[0];
    expect(output.p2pkAddress).toBe(dvtAddress);
    expect(output.isUser).toBeFalse();
  });
});
