# Vendored dsh-ops guidance

The files `batching-guidance.js`, `shell-file-work.js`, `LICENSE`, the package's `prompts/batching-guidance.md`, and `test/fixtures/ops-ptc-0.5.11.patch.yml` originate from `dsh-ops@0.5.11`, https://github.com/T-Auto/dsh-ops.

Copyright (c) 2026 T-Auto and the dsh-ops contributors. Distributed under the MIT license in this directory.

`shell-file-work.js`, `LICENSE`, `prompts/batching-guidance.md`, and `test/fixtures/ops-ptc-0.5.11.patch.yml` are retained verbatim.
`batching-guidance.js` differs from upstream `lib/ptc/batching-guidance.js` only in replacing the single `../policy.js` import with the equivalent local `ops_` prefix constant (`` const publicToolName = (rawName) => `ops_${rawName}`; ``), avoiding vendoring private `lib` modules or the schema catalogue.

- Upstream `lib/ptc/batching-guidance.js` SHA-256: `41d37b1ef789c3f9ebd36ed4655c28011ea252b85bcc1fb5eab7836b32edfdd0`
- Vendored `vendor/dsh-ops/batching-guidance.js` SHA-256: `b5a2d645b6d7afa1cddc2ad58478c29bd8a176511289f1117f95416834fb44fc`

The preset-specific lifecycle adapter is maintained in this package, using the public DSH events and `dsh-ops/prompt-injection` API; it does not import private `dsh-ops/lib/*` modules.
