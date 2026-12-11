# MedVault

Encrypts a medical record and hides it, reversibly, inside the patient's own scan image. The scan carries its record, the patient lends it to a doctor for a limited time, and every access goes into a signed log you can check in your own browser.

Live: https://medvault-five-pi.vercel.app (runs in the browser, no account)

## What it does

- Hides each encrypted record inside its own scan, and gives back the original scan bit for bit
- Lets a patient lend one record to a doctor for 15 minutes to a week, then locks it again
- Logs every access in a signed chain you can check in your own browser
- Proves a scan is unaltered, and breaks visibly if one pixel changes
- Opens an emergency summary from a wallet card with a QR code
- Lets patients switch doctors on their care team on and off
- Strips identifying details from DICOM files and rebuilds them exactly

## Run

```
npm install
npm run build && npm start
```

That serves the app and API on port 8080. `npm run dev` gives hot reload, and `npm run build:demo` builds the in-browser demo. In development an empty database gets demo accounts (password `medvault-demo`). In production set `MASTER_KEY`, `SESSION_SECRET` and `LOG_SIGNING_KEY`. Needs Node 22.13 or newer.

This is not medical software: don't put real patient data in it.

MIT.
