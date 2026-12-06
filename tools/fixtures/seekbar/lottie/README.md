Lottie fixtures for `tools/check_seekbar.py --selftest`.

Copied unchanged from the Hilody app, `test/plugins/fixtures/lottie/*.json`, at app commit `0a250bb4` (PR #204, branch `feat/seekbar-plugins-lottie`). The app's Dart test and this checker read the same files, so the rules cannot drift silently. `valid_vinyl.json` must pass (recolor `label`); every other file is refused with the reason listed in `LOTTIE_FIXTURE_REASONS` in the checker. `dup_layers` and `dup_ty_rp` repeat an object key: the app re-encodes them, the checker refuses them as `duplicate-key`.
