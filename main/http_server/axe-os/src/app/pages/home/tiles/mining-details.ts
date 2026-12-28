import type { IDashboardV2, IDashboardV2LiveShare, IDashboardV2MiningJob, IDashboardV2MiningOutput, IDashboardV2Pool, IDashboardV2ShareSample } from '../../../models/IDashboardV2';

import * as CryptoJS from 'crypto-js';

const CASHADDR_CHARS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const CASHADDR_GENERATORS = [0x98f2bc8e61n, 0x79b76d99e2n, 0xf33e5fb3c4n, 0xae2eabe2a8n, 0x1e4f43e470n];

function cashaddrPolymod(prefix: string, words: number[]): bigint {
  let checksum = 1n;
  const values = [...Array.from(prefix, c => c.charCodeAt(0) & 31), 0, ...words];
  for (const word of values) {
    const top = checksum >> 35n;
    checksum = ((checksum & 0x07ffffffffn) << 5n) ^ BigInt(word);
    CASHADDR_GENERATORS.forEach((g, i) => {
      if ((top >> BigInt(i)) & 1n) checksum ^= g;
    });
  }
  return checksum ^ 1n;
}

/**
 * Explorer-style address representation of a P2PK public key. An explicit,
 * checksummed CashAddr wallet is required to establish the encoding. This
 * does not imply a P2PKH output or prove a payout to the configured wallet.
 */
export function p2pkCashAddress(key: string, wallet: string): string | undefined {
  if (!/^(?:0[23][a-f0-9]{64}|04[a-f0-9]{128})$/i.test(key)) return undefined;
  if (wallet !== wallet.toLowerCase() && wallet !== wallet.toUpperCase()) return undefined;
  const match = /^(devault|bitcoincash):([qpzry9x8gf2tvdw0s3jn54khce6mua7l]{42,61})$/.exec(wallet.toLowerCase());
  if (!match) return undefined;
  const [, prefix, payload] = match;
  const inputWords = Array.from(payload, c => CASHADDR_CHARS.indexOf(c));
  if (cashaddrPolymod(prefix, inputWords) !== 0n) return undefined;

  const hash = CryptoJS.RIPEMD160(CryptoJS.SHA256(CryptoJS.enc.Hex.parse(key))).toString(CryptoJS.enc.Hex);
  const bytes = [0, ...Array.from({ length: 20 }, (_, i) => parseInt(hash.slice(i * 2, i * 2 + 2), 16))];
  const words: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const byte of bytes) {
    acc = ((acc << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      words.push((acc >> bits) & 31);
    }
  }
  if (bits) words.push((acc << (5 - bits)) & 31);
  const checksum = cashaddrPolymod(prefix, [...words, 0, 0, 0, 0, 0, 0, 0, 0]);
  for (let i = 7; i >= 0; i--) words.push(Number((checksum >> BigInt(i * 5)) & 31n));
  return prefix + ':' + words.map(word => CASHADDR_CHARS[word]).join('');
}

interface MiningOutputView extends IDashboardV2MiningOutput {
  p2pkAddress?: string;
}

export interface RecentShareView extends IDashboardV2ShareSample {
  zeros: string;
  shortRest: string;
}

/** Never synthesize browser history when running against an older firmware. */
function recentShareViews(share: IDashboardV2LiveShare | undefined): RecentShareView[] {
  if (!share || !Array.isArray(share.recent)) return [];
  const result: RecentShareView[] = [];
  let previous = share.verified;
  for (const sample of share.recent) {
    if (!sample || !/^[0-9a-f]{64}$/i.test(sample.hash)
      || !Number.isFinite(sample.difficulty) || sample.difficulty <= 0
      || !Number.isSafeInteger(sample.verified) || sample.verified < 1 || sample.verified >= previous
      || !Number.isFinite(sample.ageSeconds) || sample.ageSeconds < 0
      || sample.hash === share.hash || result.some(s => s.hash === sample.hash)) continue;
    const zeros = sample.hash.match(/^0+/)?.[0] ?? '';
    const rest = sample.hash.slice(zeros.length);
    result.push({
      ...sample, zeros, shortRest: rest.length > 12 ? rest.slice(0, 8) + '…' + rest.slice(-4) : rest,
    });
    previous = sample.verified;
    if (result.length === 4) break;
  }
  return result;
}

export interface MiningPoolView {
  index: number;
  pool: IDashboardV2Pool;
  address: string;
  job?: IDashboardV2MiningJob;
  share?: IDashboardV2LiveShare;
  recentShares: RecentShareView[];
  zeros: string;
  hashRest: string;
  txUpper?: number;
  txExact: boolean;
  outputs: MiningOutputView[];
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
    const job: IDashboardV2MiningJob | undefined = info.miningDetails?.jobs?.find(j => j.pool === index) ?? (fallback ? {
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
    const address = (pool.user ?? '').split('.')[0];
    const outputs = (job?.outputs ?? []).map(output => ({
      ...output,
      p2pkAddress: output.publicKey ? p2pkCashAddress(output.publicKey, address) : undefined,
    }));
    return [{
      index, pool, address, job, share, recentShares: recentShareViews(share), zeros, outputs,
      hashRest: share?.hash.slice(zeros.length) ?? '', txUpper, txExact: depth === 0, payoutPct, legacy,
    }];
  });
}
