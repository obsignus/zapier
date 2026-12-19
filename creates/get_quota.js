const { getQuota } = require('../lib/obsignus');

module.exports = {
  key: 'get_quota',
  noun: 'Quota',
  display: {
    label: 'Get Quota',
    description:
      'Returns the time stamps the API key may still make, and until when; for a test key, the test time stamps left today. Reading it is free.',
  },
  operation: {
    inputFields: [],
    perform: getQuota,
    sample: {
      mode: 'live',
      plan: 'volume',
      credits: { remaining: 41, expires_at: '2027-12-19T10:00:00Z' },
      test: { daily_limit: 50, used_today: 0, remaining_today: 50, resets_at: '2026-12-20T00:00:00Z' },
    },
    outputFields: [
      { key: 'mode', label: 'Key Mode', type: 'string' },
      { key: 'plan', label: 'Plan', type: 'string' },
      { key: 'credits__remaining', label: 'Time Stamps Left', type: 'integer' },
      { key: 'credits__expires_at', label: 'Balance Valid Until', type: 'datetime' },
      { key: 'trial__credits', label: 'Free Time Stamps', type: 'integer' },
      { key: 'trial__used', label: 'Free Time Stamps Used', type: 'integer' },
      { key: 'trial__remaining', label: 'Free Time Stamps Left', type: 'integer' },
      { key: 'trial__expires_at', label: 'Free Time Stamps Valid Until', type: 'datetime' },
      { key: 'trial__expired', label: 'Free Time Stamps Expired', type: 'boolean' },
      { key: 'test__daily_limit', label: 'Test Time Stamps a Day', type: 'integer' },
      { key: 'test__used_today', label: 'Test Time Stamps Used Today', type: 'integer' },
      { key: 'test__remaining_today', label: 'Test Time Stamps Left Today', type: 'integer' },
      { key: 'test__resets_at', label: 'Test Limit Resets At', type: 'datetime' },
    ],
  },
};
