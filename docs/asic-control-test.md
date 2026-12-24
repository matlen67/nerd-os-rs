# Experimental per-ASIC core control (NerdQAxe++, BM1370)

This test branch keeps the Modern theme and uses one checkbox per ASIC. It
does not persist changes to NVS. A reboot or the existing mining pause/resume
cycle resets the ASIC chain and restores all chips. The last requested active
chip cannot be unchecked; use the existing global pause for zero active chips.

The BM1370 init path already writes core register 2 (CORE_EN) with 0xAA via
register 0x3C. The test uses an addressed write of the documented reset value
0x00 to request disabling and 0xAA to request re-enabling. This is a hypothesis,
not a validated runtime disable command. No PLL, voltage, address, UART baud,
pool job distribution or fan settings are changed. See:
- https://docs.rs/bm13xx-asic/latest/bm13xx_asic/core_register/struct.CoreEnableV2.html
- https://docs.rs/bm1370/latest/src/bm1370/lib.rs.html (reset / core setup)

The checkboxes show requests, not ASIC confirmations. Counter samples stay
independent: a chip can still hash despite an off request. If either counter
stops answering, Modern shows missing measurements instead of a fabricated
zero; the existing overall firmware hashrate may retain old readings.
The expected target is based on the number of requested-on chips, not a
measurement. The private dashboard POST uses the existing network and OTP
checks; no additional periodic requests, NVS keys or public automation API.

## Hardware test (not yet verified)

1. Flash this branch on a single NerdQAxe++ test miner with recovery access.
   Start at an existing stable, conservative configuration. Keep all normal
   temperature/overcurrent protection enabled. Wait for steady hash rates.
2. Uncheck ASIC 4. Wait at least 30 seconds; record each ASIC's valid and
   error hash rate, temperature, power and pool shares. If ASIC 4 still hashes
   or other chips stop reporting, the experiment has not succeeded.
3. Recheck ASIC 4. Verify its measured hash rate returns; don't proceed if
   recovery fails or there is an unexpected fault.
4. Only if step 2 and 3 pass, repeat on ASIC 1, 2 and 3 individually and
   then test combinations with three, two and one chip requested on.
5. Check browser reload, Mining Pause/Resume and reboot. All four should
   be selected again after a chain reset. If an ASIC or chain becomes
   non-responsive, use the normal pause/resume or reboot to restore it.
