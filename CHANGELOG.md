# Changelog

## 1.0.0

First version of the Zapier integration of the Obsignus API.

- Time-Stamp File (create/timestamp_file) gives a file of any type and size a qualified electronic time stamp by its SHA-256 hash, computed in the Zap, and returns the proof bundle as a file. With Time-Stamped PDF, a PDF of up to 25 MB comes back with the time stamp inside it.
- Verify Time Stamp (create/verify_timestamp) checks a proof bundle as it is, even when it also holds the file it time-stamps, a time-stamped PDF, an .asics envelope or a .tsr proof with its file.
- Get Quota (create/get_quota) returns the time stamps the API key may still make.
