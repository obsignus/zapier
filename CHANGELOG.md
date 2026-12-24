# Changelog

## Unreleased

- Verify Time Stamp (create/verify_timestamp) checks a proof bundle that also holds the file it time-stamps, next to its proof (devis.pdf and devis.pdf.tsr), such as the examples of the Obsignus website or a folder zipped again with the file. It said that such an archive was not a proof bundle. The hash of the file is computed in the Zap, and the file is not sent to Obsignus; Checked Document says that the file is the one in the bundle. A file mapped in the Document field goes first.
- An archive too large to be a proof bundle gets a message that says how to check a bundle kept with a large file.
- File names with accents are read correctly in an archive that does not declare them as UTF-8, such as one made by the Finder of macOS.

## 1.0.0

First version of the Zapier integration of the Obsignus API.

- Time-Stamp File (create/timestamp_file) gives a file of any type and size a qualified electronic time stamp by its SHA-256 hash, computed in the Zap, and returns the proof bundle as a file. With Time-Stamped PDF, a PDF of up to 25 MB comes back with the time stamp inside it.
- Verify Time Stamp (create/verify_timestamp) checks a proof bundle as it is, a time-stamped PDF, an .asics envelope or a .tsr proof with its file.
- Get Quota (create/get_quota) returns the time stamps the API key may still make.
