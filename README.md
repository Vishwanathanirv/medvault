# MedVault

Lock a medical record inside your own scan. It runs entirely in the browser: this page sends no data anywhere, stores nothing and puts nothing in the address.

- **Hide.** A record (allergies, medicines, conditions, contacts, lab files) is compressed, encrypted with a key from your passphrase, protected with error correction, and written into the scan as one-level changes to scattered, textured samples. The result is a lossless PNG.
- **Two layers.** The full vault opens with the passphrase. An optional emergency layer opens with a 6-digit PIN and holds only blood group, severe allergies and contacts. Three recovery codes can rebuild the vault key; any two work.
- **Check.** The page shows the original, the vault, the changed samples at 100 times and each bit plane, with PSNR, SSIM and two detection tests measured on the picture you made.
- **Read.** PNG, JPEG and DICOM go in. DICOM header names are not carried into the picture.

Scans in the app are drawn by code. No real patient scan is bundled, and the figures were measured on those only. The picture is altered, so it must not be used for diagnosis. Before the download is offered, the app opens the saved picture again with the same key.

## Limits

Sending the picture as a photo, recompressing it, changing sample values, or printing it destroys the record. Send it as a file. The 6-digit PIN can be guessed if the file is stolen. This is a personal record carrier, not a hospital record system and not certified for HIPAA. Measured figures and checked limits are on the `/rigor` page, written by `npm run rigor`.

## Crypto

Argon2id (full vault 64 MB, 3 passes; emergency 128 MB, 4 passes), HKDF-SHA256, XChaCha20-Poly1305 with the header as associated data, Reed-Solomon (255,223), a keyed ChaCha20 shuffle, and plus-or-minus-one matching that keeps every sample inside its group of four. Libraries: `@noble/hashes`, `@noble/ciphers`.

## Run

```
npm ci
npm run dev
npm test
npm run rigor
```

The engine is in `packages/core`, the app in `apps/web`.
