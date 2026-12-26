import type { IDashboardV2, IDashboardV2LiveShare, IDashboardV2MiningJob, IDashboardV2Pool } from '../../../models/IDashboardV2';

export interface MiningPoolView {
  index: number;
  pool: IDashboardV2Pool;
  address: string;
  job?: IDashboardV2MiningJob;
  share?: IDashboardV2LiveShare;
  zeros: string;
  hashRest: string;
  txUpper?: number;
  payoutPct?: number;
  /** Old firmware only exposes the last decoded coinbase. */
  legacy: boolean;
}

export function miningPoolViews(info: IDashboardV2): MiningPoolView[] {
  if (info.system.shutdown || (info.system.miningState && info.system.miningState !== 'running')) return [];
  return (info.stratum.pools ?? []).flatMap((pool, index) => {
    if (!pool.active || !pool.connected || pool.verifyBlocked) return [];
    const legacy = !info.miningDetails;
    const fallback = legacy ? info.coinbase?.blockHeaders?.find(h => h.pool === index) : undefined;
    const job = info.miningDetails?.jobs?.find(j => j.pool === index) ?? (fallback ? {
      pool: index, blockHeight: fallback.blockHeight, scriptSig: fallback.scriptSig,
      totalSatoshis: fallback.coinbaseValueTotalSatoshis,
      userSatoshis: fallback.coinbaseValueUserSatoshis,
    } : undefined);
    const candidate = info.miningDetails?.shares?.find(s => s.pool === index);
    const share = candidate && /^[0-9a-f]{64}$/i.test(candidate.hash) ? candidate : undefined;
    const zeros = share?.hash.match(/^0+/)?.[0] ?? '';
    const depth = job?.merkleDepth;
    const txUpper = depth !== undefined && Number.isInteger(depth) && depth >= 0 && depth <= 32
      ? 2 ** depth : undefined;
    const total = job?.totalSatoshis;
    const amount = job?.userSatoshis;
    const payoutPct = typeof total === 'number' && total > 0 && typeof amount === 'number'
      && amount >= 0 && amount <= total ? amount / total * 100 : undefined;
    return [{
      index, pool, address: (pool.user ?? '').split('.')[0], job, share, zeros,
      hashRest: share?.hash.slice(zeros.length) ?? '', txUpper, payoutPct, legacy,
    }];
  });
}
