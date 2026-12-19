const { version } = require('./package.json');
const { version: platformVersion } = require('zapier-platform-core');

const authentication = require('./authentication');
const { includeApiKey, handleErrors } = require('./middleware');
const timestampFile = require('./creates/timestamp_file');
const verifyTimestamp = require('./creates/verify_timestamp');
const getQuota = require('./creates/get_quota');

module.exports = {
  version,
  platformVersion,

  // Empty values reach perform() as they are: each action reports a missing file itself.
  flags: { cleanInputData: false },

  authentication,
  beforeRequest: [includeApiKey],
  afterResponse: [handleErrors],

  triggers: {},
  searches: {},
  creates: {
    [timestampFile.key]: timestampFile,
    [verifyTimestamp.key]: verifyTimestamp,
    [getQuota.key]: getQuota,
  },
  resources: {},
};
