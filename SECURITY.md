# Security

## Report a vulnerability

Use **Report a vulnerability** on the repository's Security tab (GitHub private reporting). Please do not open a public issue for a security problem.

## Scope

The cryptography and image code in `packages/core/`, the server in `apps/api/`, the browser app and demo in `apps/web/`, and the hosting headers in `vercel.json`. Only the latest commit on `main` is supported.

**MedVault is a portfolio project. Do not store real patient data in it.** A real deployment would need a professional security and compliance review.

## Threat model

| Asset | Who might attack it | How | Defence |
| --- | --- | --- | --- |
| Record contents | Anyone who gets the stored scan or the database | Reading the hidden record | AES-256-GCM with a random nonce and one key per record, loan and card; ciphertexts are bound to their context with associated data; record titles are sealed too |
| Another patient's data | A signed-in patient, doctor or admin | Reading or acting outside their role | Patients see their own data, doctors only consenting patients or a record on loan, admins no clinical data; refusals return 404 and are logged; ids are validated as UUIDs |
| Passwords | Someone with the database, or a login guesser | Offline cracking, online guessing, finding which emails exist | scrypt (N = 2^15, r = 8, p = 1), constant-time compare, a dummy hash for unknown emails, 10 logins a minute per address |
| Sessions | A hostile website | Cross-site requests with the user's cookie | Signed, http-only, SameSite=Strict cookies, a CSRF header check, and a strict Content Security Policy with no inline script |
| Keys and secrets | Someone who reads the environment or disk | Missing or default keys | In production the server refuses to start without `MASTER_KEY` and `SESSION_SECRET`, each 32 bytes; demo users are off in production unless `DEMO_SEED=on` |
| The access history | The server operator, or an attacker who gets in | Rewriting who looked at what | Every access, loan, refusal and break-glass opening is a block in a SHA-256 chain and a leaf of an RFC 9162 Merkle tree whose head is signed with Ed25519; patients check it in their own browser |
| Emergency cards | Someone who finds or copies a card | Guessing the code | 100 bits of entropy, stretched with scrypt; 10 attempts a minute; each opening is logged where the patient can see it |
| The scan's pixels | Anyone altering a stored scan | Changing it without notice | The browser restores the scan and checks its fingerprint against the one sealed into the signed log when the record was made |
| The API | Anyone who can reach it | Floods, oversized bodies, spoofed client address | Per-route rate limits, 256 KB JSON bodies (30 MB only on upload and verify), `X-Forwarded-For` believed only for the hops set in `TRUST_PROXY` |

## What this does not protect against

- A compromised server. It holds the master key, so lending and consent are enforced by the server and made tamper-evident by the log, not enforced by the patient's own key.
- The browser demo being private. In the demo everything, including the key, lives in your browser's storage. It is a sandbox.
- Revoking a session early. Sessions are stateless tokens that last 8 hours.
- Real clinical use: no regulatory certification, no external audit, no key rotation tooling, no backups of the master key.
- A lost `MASTER_KEY`. Losing it makes every record unreadable.

## Known limits

- The pixel-hiding method needs room. A small, noisy, high-bit-depth image pays for capacity in distortion; the measurements show this openly.
- The log's signing key must stay stable: changing it makes every browser that pinned the old key warn its user.
- `TRUST_PROXY` defaults to 1 hop. Set it to 0 if the API is not behind a proxy.

## Dependencies

Cryptography comes from the audited `@noble` libraries, plus `jose` for session tokens. GitHub Dependabot alerts are on and none are open. The lockfile is committed.
