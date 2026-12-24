# Obsignus for Zapier

The Zapier integration of the [Obsignus API](https://obsignus.com/api/): it gives files a qualified electronic time stamp, from a qualified trust service provider under the EU eIDAS regulation, and verifies time stamps. By default only the SHA-256 hash of a file is sent to Obsignus, computed in the Zap: the document itself never reaches Obsignus.

A time stamp proves that a file existed, exactly as it is, at a given date and time. It is not a signature: it does not say who wrote or approved the file.

## Actions

| Action | What it does |
| --- | --- |
| Time-Stamp File | Gives a file of any type and size a qualified electronic time stamp by its SHA-256 hash, and returns the proof bundle. With **Time-Stamped PDF** set to True, sends a PDF of up to 25 MB instead, which comes back with the time stamp inside it |
| Verify Time Stamp | Checks a proof bundle as it is, without unzipping it, a time-stamped PDF, an `.asics` envelope or a `.tsr` proof with its file: whether the file is unchanged, since when, and whether the time stamp is qualified |
| Get Quota | The time stamps the API key may still make, and until when; for a test key, the test time stamps left today |

Time-Stamp File downloads the mapped file, computes its SHA-256 hash as it downloads, and sends the hash and the file name to `POST https://api.obsignus.com/v1/timestamp`. It stores the proof bundle, `obsignus-ts_<id>.zip`, as a Zapier file for the next steps, and returns its identifier, date and time, level and format, the hash, and the quota left. For `devis.pdf`, the bundle holds `devis.pdf.tsr`, the time-stamp token of the hash (or `devis-timestamped.pdf` with **Time-Stamped PDF**), with `timestamp.tsr`, `certificates.pem`, `SHA256SUMS`, `attestation.txt` and `journal.json`. Keep the bundle with the file: together, they prove that the file existed at that date and time. **Attestation Language** writes `attestation.txt` in English or French; left empty, in the language of your Obsignus account.

Verify Time Stamp takes the bundle as it is, in the **Proof** field. A bundle of a hash, or a `.tsr` proof, also needs the file it time-stamps, in the **Document** field: only its hash is sent, with the token. When the bundle also holds that file, next to its proof, the **Document** field can stay empty: the hash is computed in the Zap. A file mapped there is the one checked. A time-stamped PDF carries its time stamp inside it, so it is sent itself. An `.asics` envelope is opened in the Zap, and only its token and the hash of the file inside are sent. It returns the report of `POST /v1/verify`: `verdict` (`intact`, `modified`, `invalid` or `unsigned`), the `timestamps` found with their date and time, whether each one is qualified and whether it is a test one, and `checked`, which says what the action read and what it sent.

## Connection

1. Create an account on [obsignus.com](https://obsignus.com/api/): an email address is all it takes, with no password and no card.
2. Create an API key in your [dashboard](https://obsignus.com/dashboard/), in the **API** tab (**API keys** once you have one). A test key, which starts with `obs_test_`, is free: it makes up to 50 test time stamps a day, which have no value as proof. A live key, which starts with `obs_live_`, makes qualified time stamps, taken from the packs of your account. Obsignus shows a key only once, when it is created.
3. In Zapier, connect Obsignus and paste the key. The connection is tested against `GET /v1/quota`, which uses no time stamp. The key is only sent to `api.obsignus.com`, never to the hosts the files come from.

## How it behaves

- Each time stamp uses one from the balance of the API key. A refused request and a failure on the side of Obsignus count for nothing. Verify Time Stamp and Get Quota are free.
- A test time stamp says so in its output, with `test` set to true and a note: it has no value as proof. When a test key has made its 50 test time stamps of the day, the run stops until midnight UTC.
- A revoked key turns the Zap off and asks the user to reconnect. A balance used up or expired fails the run with a link to the packs.
- The API accepts 10 requests per second per API key: when it asks to slow down, Zapier retries after the `Retry-After` delay. Obsignus also uses 429 for the daily limit of a test key, so Zapier's automatic retry of 429 responses is turned off for the API and each code is handled on its own. A time stamp that failed in any other way is not retried.
- A file the action cannot use stops the run without turning the Zap off: with **Time-Stamped PDF**, a file that is not a PDF, a PDF protected with a password or one over 25 MB, before anything is sent; for Verify Time Stamp, a file that is no proof of Obsignus, or a bundle of a hash without its file.
- Zapier gives a step 30 seconds. Downloading the file, time-stamping it and storing the bundle share 27 of them; past that, the run stops with an explanation. When Obsignus did not answer in time, the time stamp may have been made and counted: Get Quota tells, before you replay the run.

Every request carries `User-Agent: zapier-obsignus/<version>`. Mention it when you contact support: it tells your requests apart in the logs of the API. The full reference is in the [API documentation](https://obsignus.com/docs/).

## Development

```bash
npm install
npm test
npx zapier-platform validate
npx zapier-platform push
```

The integration runs on Node.js 22 in Zapier. `branding/logo-512.png` is the logo uploaded in the Zapier Platform UI.

To release a version: set it in `package.json` and give it a section in `CHANGELOG.md`, commit, then run `npx zapier-platform push`, `npx zapier-platform promote <version>` and `npx zapier-platform migrate <previous> <version>`. The commit that was pushed then gets a tag named after the version, and a GitHub release whose notes are that section of `CHANGELOG.md`.

## Support

Write to [contact@obsignus.com](mailto:contact@obsignus.com), or open an issue in this repository.

## Licence

MIT
