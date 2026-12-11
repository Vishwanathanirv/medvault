# MedVault

Encrypts a medical record and hides it, reversibly, inside the patient's own scan image. The scan carries its record, the patient lends it to a doctor for a limited time, and every access goes into a signed log you can check in your own browser.

Live: https://medvault-five-pi.vercel.app (runs in the browser, no account)

## Run

```
npm install
npm run build && npm start
```

That serves the app and API on port 8080. `npm run dev` gives hot reload, and `npm run build:demo` builds the in-browser demo. In development an empty database gets demo accounts (password `medvault-demo`). In production set `MASTER_KEY`, `SESSION_SECRET` and `LOG_SIGNING_KEY`. Needs Node 22.13 or newer.

## Limits

- The server holds the master key, so lending and consent are enforced by the server, not by the patient's own key. In the browser demo everything lives in your browser's storage. Fine for a sandbox, not for real records.
- Sample scans are real, openly licensed images. Sources and licences are in `samples/README.md`.
- This is not medical software. Don't put real patient data in it.

MIT.
