module.exports = {
  type: 'custom',
  fields: [
    {
      key: 'apiKey',
      label: 'API key',
      required: true,
      type: 'password',
      helpText:
        'Create a key in the API tab of your [Obsignus dashboard](https://obsignus.com/dashboard/). A live key starts with `obs_live_`; a test key, which starts with `obs_test_`, makes free test time stamps with no value as proof.',
    },
  ],
  // Reading the quota uses no time stamp: a key that reads it can time-stamp.
  test: {
    url: 'https://api.obsignus.com/v1/quota',
    method: 'GET',
  },
};
