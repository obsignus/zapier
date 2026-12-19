const { verifyTimestamp } = require('../lib/obsignus');

module.exports = {
  key: 'verify_timestamp',
  noun: 'Time Stamp',
  display: {
    label: 'Verify Time Stamp',
    description:
      'Checks a proof bundle, a time-stamped PDF, an .asics envelope or a .tsr proof: whether the file is unchanged, since when, and whether the time stamp is qualified.',
  },
  operation: {
    inputFields: [
      {
        key: 'proof',
        label: 'Proof',
        required: true,
        type: 'file',
        helpText:
          'What to verify: an Obsignus proof bundle (.zip) as it is, without unzipping it, a time-stamped PDF, an .asics envelope or a .tsr proof.',
      },
      {
        key: 'document',
        label: 'Document',
        required: false,
        type: 'file',
        helpText:
          'For a proof bundle of a hash or a .tsr proof: the file it time-stamps. Zapier computes its SHA-256 hash, and only the hash is sent.',
      },
    ],
    perform: verifyTimestamp,
    sample: {
      signed: false,
      verdict: 'intact',
      proof: 'timestamp',
      format: 'tsr',
      reason: null,
      file: { name: 'devis.pdf', size: 48213, sha256: '9f2c1b7e8a3d4c5b6a7f8e9d0c1b2a3f4e5d6c7b8a9f0e1d2c3b4a5f6e7d8c9b' },
      timestamps: [{ verdict: 'intact', time: '2026-12-19T10:00:00Z', valid: true, qualified: true, test: false }],
      checked: { input: 'obsignus-ts_d4020c7a05bb1d7c5a71.zip', kind: 'bundle', document: 'devis.pdf', sent: 'hash', note: null },
    },
    outputFields: [
      { key: 'verdict', label: 'Verdict', type: 'string' },
      { key: 'proof', label: 'Proof', type: 'string' },
      { key: 'format', label: 'Format', type: 'string' },
      { key: 'reason', label: 'Reason', type: 'string' },
      { key: 'file__name', label: 'File Name', type: 'string' },
      { key: 'file__sha256', label: 'File SHA-256 Hash', type: 'string' },
      { key: 'timestamps[]time', label: 'Time Stamp Time (UTC)', type: 'datetime' },
      { key: 'timestamps[]qualified', label: 'Time Stamp Qualified', type: 'boolean' },
      { key: 'timestamps[]test', label: 'Test Time Stamp', type: 'boolean' },
      { key: 'checked__kind', label: 'Checked Kind', type: 'string' },
      { key: 'checked__document', label: 'Checked Document', type: 'string' },
      { key: 'checked__sent', label: 'Sent', type: 'string' },
      { key: 'checked__note', label: 'Note', type: 'string' },
    ],
  },
};
