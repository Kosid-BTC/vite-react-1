# Approved UI V4 visual authority fingerprints

Only the two originals locked in the 2026-09-20 conversation are authoritative (Library IDs `libfile_c6e93128754081919581bba7b947b47b` and `libfile_132cb5d89084819195666882aad11e2f`). The historical 96×64 PNG derivatives are informational; they do not establish authenticated Preview or Production visual parity.

| Authority | Conversation filename | Original SHA-256 | Original dimensions | Fingerprint SHA-256 |
| --- | --- | --- | --- | --- |
| Main dashboard | `0D291464-3F4B-4AD2-B7BE-C5409EC56B4F(6).jpeg` | `db7bbd69b7646d4a81156c6c6b01d83a4f107302fd94fb3601ff02994f8fa2c6` | 1536×1024 | `90b73f693ed67d83ecb23968664cb8415a6263b85f1bb444b51c50bc9088bc16` |
| Performance/dashboard variant | `4C6D6E63-535F-4E43-BD88-FD10F31624DC(4).jpeg` | `609493e33900606862e9e73c413ddf2b9d10b32600a957b20d58351a9d56d738` | 1536×1024 | `8f734280f4d09bf4cd6ef28f11f94f89e4c2bf57706dec1e25a5cc817b8b4acc` |

Derivation: RGB image resized to 96×64 using bilinear resampling. The current fixture workflow instead uses the JSON manifest's 24×16 grayscale/blur fingerprint method. Reproduction from the original files with the pinned Sharp version remains required; the preserved historical arrays are not newly certified. Fixture captures and structure checks are diagnostic only. Mandatory authenticated exact-SHA Preview and live Production captures remain separate fail-closed acceptance gates. The perceptual comparison intentionally tolerates truthful `UNAVAILABLE`/`UNVERIFIED` data states; it must never be used to justify fabricated metrics.
