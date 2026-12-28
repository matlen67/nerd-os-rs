//! Read-only mining dashboard data. No changes to the job, pool or ASIC
//! control paths; a bounded copy of the current template is decoded by HTTP.

use std::{ops::Range, sync::Mutex};

use crate::pool::coinbase::{address_to_script_pubkey, dashboard_recipient};
use crate::util::cutil::{hex2bin, now_us};

const MAX_TEMPLATE: usize = 8192;
const MAX_OUTPUTS: usize = 8;
const MAX_SCRIPT_PREFIX: usize = 34;
const MAX_MONEY: u64 = 21_000_000 * 100_000_000;

#[derive(Clone, Debug)]
pub(crate) struct Template {
    bytes: Vec<u8>,
    extranonce: Range<usize>,
}

impl Template {
    /// Build the same split coinbase as the mining job, with a zero
    /// extranonce2. Only outputs independent of the extranonces are shown.
    pub(crate) fn new(parts: [&[u8]; 3], en2: usize, hex: bool) -> Option<Self> {
        let [prefix, en1, suffix] = parts;
        if en2 > 32 || parts.iter().any(|part| part.len() > MAX_TEMPLATE * 2) { return None; }
        let len = |part: &[u8]| {
            if hex {
                (part.len() % 2 == 0 && part.iter().all(u8::is_ascii_hexdigit))
                    .then_some(part.len() / 2)
            } else {
                Some(part.len())
            }
        };
        let start = len(prefix)?;
        let end = start.checked_add(len(en1)?)?.checked_add(en2)?;
        let total = end.checked_add(len(suffix)?)?;
        if total > MAX_TEMPLATE { return None; }
        let mut bytes = Vec::new();
        bytes.try_reserve_exact(total).ok()?;
        let append = |part: &[u8], bytes: &mut Vec<u8>| {
            if hex {
                let start = bytes.len();
                bytes.resize(start + part.len() / 2, 0);
                hex2bin(part, &mut bytes[start..]);
            } else {
                bytes.extend_from_slice(part);
            }
        };
        append(prefix, &mut bytes);
        append(en1, &mut bytes);
        bytes.resize(end, 0);
        append(suffix, &mut bytes);
        Some(Self { bytes, extranonce: start..end })
    }

    pub(crate) fn decode(&self, user: &[u8]) -> Option<Coinbase> {
        decode(&self.bytes, self.extranonce.clone(), user)
    }
}

/// Read-only snapshot of a pool's most recent usable work, not a promise that
/// a particular ASIC is working on it at this instant.
#[derive(Clone, Debug)]
pub(crate) struct Work {
    pub previous_hash: [u8; 32], // conventional explorer byte order
    pub merkle_depth: Option<usize>,
    pub template: Option<Template>,
}

#[derive(Clone, Debug)]
pub(crate) struct Output {
    pub value: u64,
    pub is_user: bool,
    pub op_return: bool,
    pub recipient: Option<String>,
    pub public_key: Option<Vec<u8>>, // exact canonical P2PK output, not a P2PKH script
    pub script_prefix: Vec<u8>,
    pub script_truncated: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct Coinbase {
    pub height: Option<u32>,
    pub tag: String,
    pub total: u64,
    pub user_total: Option<u64>,
    pub count: usize,
    pub outputs: Vec<Output>,
}

// Strict, bounded decoder for the dashboard only. The existing verification
// decoder and all of its decisions remain unchanged.
struct Reader<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let end = self.pos.checked_add(n)?;
        let value = self.bytes.get(self.pos..end)?;
        self.pos = end;
        Some(value)
    }

    fn number(&mut self, n: usize) -> Option<u64> {
        let mut bytes = [0; 8];
        bytes.get_mut(..n)?.copy_from_slice(self.take(n)?);
        Some(u64::from_le_bytes(bytes))
    }

    fn compact(&mut self) -> Option<usize> {
        let first = self.number(1)?;
        let value = match first {
            253 => { let n = self.number(2)?; if n < 253 { return None; } n },
            254 => { let n = self.number(4)?; if n < 65_536 { return None; } n },
            255 => { let n = self.number(8)?; if n < 4_294_967_296 { return None; } n },
            _ => first,
        };
        usize::try_from(value).ok()
    }
}

/// A miner tag is best-effort text, not a protocol field: select the longest
/// meaningful contiguous printable run, never joining across binary data or
/// dynamic extranonces. Ignore tiny random fragments.
fn readable_tag(script: &[u8], start: usize, extranonce: Range<usize>) -> String {
    let mut best = "";
    let mut run_start = start;
    for i in start..=script.len() {
        if i < script.len() && !extranonce.contains(&i) && (32..=126).contains(&script[i]) {
            continue;
        }
        let run = core::str::from_utf8(&script[run_start..i]).unwrap_or("").trim();
        if run.len() >= 4 && run.bytes().any(|b| b.is_ascii_alphabetic()) && run.len() > best.len() {
            best = run;
        }
        run_start = i + 1;
    }
    best.to_owned()
}

/// Recognize only exact direct-push P2PK scripts (compressed/uncompressed).
/// Keep the key rather than guessing a network address from a pool job.
fn p2pk_public_key(script: &[u8]) -> Option<&[u8]> {
    match script {
        [0x21, key @ .., 0xac] if key.len() == 33 && matches!(key[0], 0x02 | 0x03) => Some(key),
        [0x41, key @ .., 0xac] if key.len() == 65 && key[0] == 0x04 => Some(key),
        _ => None,
    }
}

fn decode(bytes: &[u8], extranonce: Range<usize>, user: &[u8]) -> Option<Coinbase> {
    let mut r = Reader { bytes, pos: 0 };
    r.take(4)?; // version
    let witness = bytes.get(4..6) == Some(&[0, 1][..]);
    if witness { r.take(2)?; }
    if r.compact()? != 1 || r.take(32)?.iter().any(|&b| b != 0)
        || r.number(4)? != u32::MAX as u64 {
        return None; // must be a coinbase input
    }
    let script_len = r.compact()?;
    if !(2..=100).contains(&script_len) { return None; }
    let script_start = r.pos;
    let script = r.take(script_len)?;
    if extranonce.start < script_start || extranonce.end > r.pos || extranonce.start > extranonce.end {
        return None; // do not interpret dynamic extranonces as output data
    }
    let height_len = *script.first()? as usize;
    let height = ((1..=4).contains(&height_len)
        && script_start + 1 + height_len <= extranonce.start)
        .then(|| {
        let h = script.get(1..=height_len)?;
        if *h.last()? & 0x80 != 0 { return None; }
        let mut b = [0; 4];
        b[..height_len].copy_from_slice(h);
        let height = u32::from_le_bytes(b);
        (height > 0).then_some(height)
    }).flatten();
    let tag = if height.is_some() {
        readable_tag(script, 1 + height_len, extranonce.start - script_start..extranonce.end - script_start)
    } else {
        String::new()
    };

    r.take(4)?; // sequence
    let count = r.compact()?;
    if count == 0 || count > bytes.len() / 9 { return None; }
    let user_script = address_to_script_pubkey(user);
    let mut total = 0u64;
    let mut user_total = 0u64;
    let mut outputs = Vec::new();
    outputs.try_reserve_exact(count.min(MAX_OUTPUTS)).ok()?;
    for _ in 0..count {
        let value = r.number(8)?;
        total = total.checked_add(value)?;
        if total > MAX_MONEY { return None; }
        let script_len = r.compact()?;
        let script = r.take(script_len)?;
        let is_user = user_script.as_deref() == Some(script);
        if is_user { user_total = user_total.checked_add(value)?; }
        if outputs.len() < MAX_OUTPUTS {
            let prefix = &script[..script.len().min(MAX_SCRIPT_PREFIX)];
            outputs.push(Output {
                value,
                is_user,
                op_return: script.first() == Some(&0x6a),
                recipient: if is_user || script.first() == Some(&0x6a) { None } else { dashboard_recipient(script, user) },
                public_key: p2pk_public_key(script).map(|key| key.to_vec()),
                script_prefix: prefix.to_vec(),
                script_truncated: prefix.len() != script.len(),
            });
        }
    }
    if witness {
        let items = r.compact()?;
        if items > bytes.len() { return None; }
        for _ in 0..items {
            let len = r.compact()?;
            r.take(len)?;
        }
    }
    r.take(4)?; // locktime
    if r.pos != bytes.len() { return None; }
    Some(Coinbase {
        height, tag, total, user_total: user_script.map(|_| user_total), count, outputs,
    })
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Share {
    pub hash: [u8; 32], // conventional explorer byte order
    pub difficulty: f64,
    pub verified: u64,
    pub timestamp_us: i64,
}

// Five real ASIC results per configured pool slot, including the live one.
const SHARE_HISTORY_LEN: usize = 5;

#[derive(Clone, Copy, Debug)]
pub(crate) struct ShareHistory {
    entries: [Option<Share>; SHARE_HISTORY_LEN],
    next: usize,
    verified: u64,
}

impl ShareHistory {
    const fn new() -> Self {
        Self { entries: [None; SHARE_HISTORY_LEN], next: 0, verified: 0 }
    }

    fn record(&mut self, hash: [u8; 32], difficulty: f64, timestamp_us: i64) {
        if !difficulty.is_finite() || difficulty <= 0.0 { return; }
        self.verified = self.verified.saturating_add(1);
        self.entries[self.next] = Some(Share {
            hash, difficulty, verified: self.verified, timestamp_us,
        });
        self.next = (self.next + 1) % SHARE_HISTORY_LEN;
    }

    /// The latest share first, then up to four previous results. No allocations.
    pub(crate) fn newest_first(&self) -> impl Iterator<Item = &Share> + '_ {
        (0..SHARE_HISTORY_LEN).filter_map(move |offset| {
            self.entries[(self.next + SHARE_HISTORY_LEN - 1 - offset) % SHARE_HISTORY_LEN].as_ref()
        })
    }
}

static SHARES: Mutex<[ShareHistory; 2]> = Mutex::new([ShareHistory::new(); 2]);

/// Records only non-duplicate local-ASIC results satisfying the existing
/// firmware threshold. The pool's accepted/rejected counters are independent.
/// The bounded RAM ring is reset on reboot, not on dashboard refresh.
pub(crate) fn record_share(pool: i32, hash: [u8; 32], difficulty: f64) {
    if !difficulty.is_finite() || difficulty <= 0.0 { return; }
    let timestamp_us = now_us();
    let mut shares = SHARES.lock().unwrap_or_else(|e| e.into_inner());
    let Some(slot) = usize::try_from(pool).ok().and_then(|p| shares.get_mut(p)) else { return; };
    slot.record(hash, difficulty, timestamp_us);
}

/// Copy the small fixed-size snapshot under the lock. HTTP serializes outside it.
pub(crate) fn shares() -> [ShareHistory; 2] {
    *SHARES.lock().unwrap_or_else(|e| e.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::cutil::to_hex;

    #[test]
    fn share_history_keeps_only_the_five_newest_in_order() {
        let mut history = ShareHistory::new();
        assert_eq!(history.newest_first().count(), 0);
        history.record([1; 32], 101.0, 1_000_000);
        assert_eq!(history.newest_first().count(), 1);
        for n in 2u8..=12 {
            history.record([n; 32], 100.0 + f64::from(n), i64::from(n) * 1_000_000);
        }
        let shares: Vec<_> = history.newest_first().collect();
        assert_eq!(shares.len(), 5);
        for (i, share) in shares.iter().enumerate() {
            let n = 12 - i as u8;
            assert_eq!(share.hash, [n; 32]);
            assert_eq!(share.difficulty, 100.0 + f64::from(n));
            assert_eq!(share.verified, u64::from(n));
            assert_eq!(share.timestamp_us, i64::from(n) * 1_000_000);
        }
    }

    #[test]
    fn share_history_is_independent_per_pool_and_ignores_invalid_difficulty() {
        let mut histories = [ShareHistory::new(); 2];
        histories[0].record([1; 32], 1000.0, 1);
        for difficulty in [0.0, -1.0, f64::NAN, f64::INFINITY] {
            histories[0].record([2; 32], difficulty, 2);
        }
        histories[1].record([3; 32], 2000.0, 3);
        histories[1].record([4; 32], 3000.0, 4);
        assert_eq!(histories[0].newest_first().map(|s| s.hash[0]).collect::<Vec<_>>(), vec![1]);
        assert_eq!(histories[0].verified, 1);
        assert_eq!(histories[1].newest_first().map(|s| s.hash[0]).collect::<Vec<_>>(), vec![4, 3]);
        assert_eq!(histories[1].verified, 2);
    }

    fn tx() -> (Vec<u8>, Range<usize>) {
        let mut tx = vec![1, 0, 0, 0, 1];
        tx.extend([0; 32]);
        tx.extend([255; 4]);
        tx.extend([6, 3, 0x40, 0x42, 0x0f, 0xaa, 0xbb]); // height 1,000,000
        let en = (tx.len() - 2)..tx.len();
        tx.extend([255; 4]);
        tx.push(2);
        tx.extend(310_000_000u64.to_le_bytes());
        tx.extend([1, 0x51]);
        tx.extend(0u64.to_le_bytes());
        tx.extend([1, 0x6a]);
        tx.extend([0; 4]);
        (tx, en)
    }

    #[test]
    fn splits_and_decodes_actual_outputs() {
        let (tx, en) = tx();
        let prefix = to_hex(&tx[..en.start]);
        let suffix = to_hex(&tx[en.end..]);
        let t = Template::new([prefix.as_bytes(), b"aa", suffix.as_bytes()], 1, true).unwrap();
        let cb = t.decode(b"pool-account").unwrap();
        assert_eq!(cb.height, Some(1_000_000));
        assert_eq!(cb.total, 310_000_000);
        assert_eq!(cb.user_total, None); // not a recognised wallet address
        assert_eq!(cb.count, 2);
        assert!(cb.outputs[1].op_return);
    }

    #[test]
    fn sums_only_outputs_matching_the_wallet() {
        let user = b"1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
        let script = address_to_script_pubkey(user).unwrap();
        let (mut tx, en) = tx();
        tx.truncate(en.end + 4 + 1); // through output count
        tx.extend(310_000_000u64.to_le_bytes());
        tx.push(script.len() as u8);
        tx.extend(&script);
        tx.extend(2_000_000u64.to_le_bytes());
        tx.extend([1, 0x51]);
        tx.extend([0; 4]);
        let cb = decode(&tx, en, user).unwrap();
        assert_eq!(cb.total, 312_000_000);
        assert_eq!(cb.user_total, Some(310_000_000));
        assert!(cb.outputs[0].is_user);
        assert!(!cb.outputs[1].is_user);
    }

    #[test]
    fn devault_block_1842033_has_readable_tag_and_p2pk_output() {
        // Explorer fixture supplied by the tester. The tx contains binary
        // merged-mining data before its final /Mining-Dutch/-SOLO tag.
        let raw = concat!(
            "01000000010000000000000000000000000000000000000000000000000000000000000000ffffffff",
            "5603711b1c0461df2f6b0afabe6d6da80e39ceb2535d884b92c91c02b3f6fed288138e3ac48b37e1352",
            "eee1d57076d000100000000000024000004507e000000c31403132f4d696e696e672d44757463682f2d534f4c4f",
            "00000000010095e73b01000000232102114e157d511bb0352de6a9406024b6ae06a9a008c462024cc92297cef3f2cd03ac00000000"
        );
        let mut bytes = vec![0; raw.len() / 2];
        hex2bin(raw.as_bytes(), &mut bytes);
        // A representative split inside the input's binary extranonce data,
        // before the tag. The original pool split is not in the explorer.
        let cb = decode(&bytes, 90..98, b"pool-account").unwrap();
        assert_eq!(cb.height, Some(1_842_033));
        assert_eq!(cb.tag, "/Mining-Dutch/-SOLO");
        assert_eq!(cb.total, 5_300_000_000);
        assert_eq!(cb.user_total, None);
        assert_eq!(cb.count, 1);
        assert_eq!(
            to_hex(cb.outputs[0].public_key.as_deref().unwrap()),
            "02114e157d511bb0352de6a9406024b6ae06a9a008c462024cc92297cef3f2cd03"
        );
        assert!(!cb.outputs[0].is_user);
        assert!(cb.outputs[0].recipient.is_none());
    }

    #[test]
    fn tag_does_not_join_binary_or_extranonce_fragments() {
        let script = b"abc\x00noise\x00/Dynamic/\x00/Pool/";
        assert_eq!(readable_tag(script, 0, 10..19), "/Pool/");
        assert_eq!(readable_tag(b"xx\x00zz\x01", 0, 0..0), "");
    }

    #[test]
    fn p2pk_requires_full_matching_script() {
        let mut script = vec![0x21, 0x02];
        script.extend([0x11; 32]);
        assert!(p2pk_public_key(&script).is_none());
        script.push(0xac);
        assert_eq!(p2pk_public_key(&script), Some(&script[1..34]));
        script.push(0x51);
        assert!(p2pk_public_key(&script).is_none());
        let mut uncompressed = vec![0x41, 0x04];
        uncompressed.extend([0x11; 64]);
        uncompressed.push(0xac);
        assert_eq!(p2pk_public_key(&uncompressed), Some(&uncompressed[1..66]));
    }

    #[test]
    fn rejects_truncated_or_dynamic_outputs() {
        let (mut tx, en) = tx();
        assert!(decode(&tx, (tx.len() - 8)..(tx.len() - 4), b"").is_none());
        tx.pop();
        assert!(decode(&tx, en, b"").is_none());
        assert!(Template::new([b"zz", b"", b""], 0, true).is_none());
        assert!(Template::new([&[0; 8193], b"", b""], 0, false).is_none());
    }
}
