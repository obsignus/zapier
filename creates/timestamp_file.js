const { timestampFile } = require('../lib/obsignus');

module.exports = {
  key: 'timestamp_file',
  noun: 'Time Stamp',
  display: {
    label: 'Time-Stamp File',
    description:
      'Gives a file a qualified electronic time stamp, proof that it existed exactly as it is at the date and time of the run. By default only its SHA-256 hash is sent.',
  },
  operation: {
    inputFields: [
      {
        key: 'file',
        label: 'File',
        required: true,
        type: 'file',
        helpText:
          'The file to time-stamp: map a file from an earlier step or paste a public URL. Any type and size: Zapier computes its SHA-256 hash, and only the hash and the file name are sent to Obsignus.',
      },
      {
        key: 'timestamped_pdf',
        label: 'Time-Stamped PDF',
        required: false,
        type: 'boolean',
        default: 'false',
        helpText:
          'True: send the PDF itself, of up to 25 MB, so that it comes back with the time stamp inside it. False: only the hash of the file is sent.',
      },
      {
        key: 'language',
        label: 'Attestation Language',
        required: false,
        choices: { en: 'English', fr: 'French' },
        helpText: 'The language of attestation.txt in the proof bundle. Empty: the language of your Obsignus account.',
      },
    ],
    perform: timestampFile,
    sample: {
      file: 'https://zapier-dev-files.s3.amazonaws.com/cli-platform/example/obsignus-ts_d4020c7a05bb1d7c5a71.zip',
      file_name: 'obsignus-ts_d4020c7a05bb1d7c5a71.zip',
      timestamp_id: 'ts_d4020c7a05bb1d7c5a71',
      time: '2026-12-19T10:00:00Z',
      level: 'RFC3161',
      format: 'tsr',
      test: false,
      sent: 'hash',
      document_name: 'devis.pdf',
      sha256: '9f2c1b7e8a3d4c5b6a7f8e9d0c1b2a3f4e5d6c7b8a9f0e1d2c3b4a5f6e7d8c9b',
      contents: 'devis.pdf.tsr, timestamp.tsr, certificates.pem, SHA256SUMS, attestation.txt, journal.json',
      mode: 'live',
      quota_remaining: 41,
      quota_limit: 42,
      quota_used: 1,
      quota_reset: '2027-12-19T10:00:00Z',
      note: null,
    },
    outputFields: [
      { key: 'file', label: 'Proof Bundle', type: 'file' },
      { key: 'file_name', label: 'Proof Bundle Name', type: 'string' },
      { key: 'timestamp_id', label: 'Time Stamp ID', type: 'string' },
      { key: 'time', label: 'Time (UTC)', type: 'datetime' },
      { key: 'level', label: 'Level', type: 'string' },
      { key: 'format', label: 'Format', type: 'string' },
      { key: 'test', label: 'Test Time Stamp', type: 'boolean' },
      { key: 'sent', label: 'Sent', type: 'string' },
      { key: 'document_name', label: 'Document Name', type: 'string' },
      { key: 'sha256', label: 'SHA-256 Hash', type: 'string' },
      { key: 'contents', label: 'Bundle Contents', type: 'string' },
      { key: 'mode', label: 'Key Mode', type: 'string' },
      { key: 'quota_remaining', label: 'Time Stamps Left', type: 'integer' },
      { key: 'quota_limit', label: 'Time Stamps Available', type: 'integer' },
      { key: 'quota_used', label: 'Time Stamps Used', type: 'integer' },
      { key: 'quota_reset', label: 'End of Current Period', type: 'datetime' },
      { key: 'note', label: 'Note', type: 'string' },
    ],
  },
};
