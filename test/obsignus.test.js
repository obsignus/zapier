const { createHash } = require('node:crypto');
const { PassThrough } = require('node:stream');

const zapier = require('zapier-platform-core');

const App = require('../index');
const files = require('../lib/files');
const { USER_AGENT } = require('../middleware');
const { ID, PDF, QUOTA, QUOTA_HEADERS, REPORT, TIME, TOKEN, TSR, makeBundle, makeEnvelope, makeZip } = require('./helpers');

const appTester = zapier.createAppTester(App);
const API = 'https://api.obsignus.com';
const SOURCE = 'https://files.example.com';
const KEY = 'obs_test_0123456789';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const bundleFor = (inputData, meta = {}) => ({ authData: { apiKey: KEY }, inputData, meta });
const perform = (key) => App.creates[key].operation.perform;
const run = (key, inputData, meta) => appTester(perform(key), bundleFor(inputData, meta));
const failure = (key, inputData) =>
  run(key, inputData).then(
    () => {
      throw new Error('no error');
    },
    (e) => e,
  );
// The message the user reads: Zapier's tester adds what happened below it, and an AppError
// carries it in JSON.
function said(error) {
  const first = String(error.message).split('\n')[0];
  try {
    return JSON.parse(first).message;
  } catch {
    return first;
  }
}

// The source host must never see the Obsignus key.
const source = () => nock(SOURCE, { badheaders: ['authorization'] });
const api = () =>
  nock(API, { reqheaders: { authorization: `Bearer ${KEY}`, 'user-agent': (ua) => ua.includes(USER_AGENT) } });
const serve = (path, body, name) =>
  source()
    .get(path)
    .reply(200, body, name ? { 'Content-Disposition': `attachment; filename="${name}"` } : {});

// The parts of a multipart body, as the fake API reads them.
// Nock gives a body that is not UTF-8 in hexadecimal.
function parts(body) {
  const bytes = Buffer.isBuffer(body)
    ? body
    : /^(?:[0-9a-f]{2})+$/.test(body) && body.startsWith('2d2d')
      ? Buffer.from(body, 'hex')
      : Buffer.from(String(body), 'utf8');
  const text = bytes.toString('latin1');
  const boundary = text.slice(2, text.indexOf('\r\n'));
  return text
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => {
      const [head, ...rest] = part.replace(/^\r\n/, '').split('\r\n\r\n');
      const content = rest.join('\r\n\r\n').replace(/\r\n$/, '');
      return {
        name: /name="([^"]+)"/.exec(head)[1],
        filename: /filename="([^"]+)"/.exec(head)?.[1],
        content: Buffer.from(content, 'latin1'),
      };
    });
}
const fields = (body) =>
  Object.fromEntries(parts(body).filter((part) => !part.filename).map((part) => [part.name, part.content.toString()]));

function stamped({ object = 'devis.pdf.tsr', content = TSR, document = 'devis.pdf', format = 'tsr', mode = 'live' } = {}) {
  return [
    200,
    makeBundle({ object, content, document, format, mode }),
    {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="obsignus-${ID}.zip"`,
      'X-Seal-Id': ID,
      'X-Seal-Level': { tsr: 'RFC3161', pdf: 'PAdES-DTS-LT', asics: 'ASiC-S-TST' }[format],
      'X-Seal-Format': format,
      ...QUOTA_HEADERS,
      'x-obsignus-mode': mode,
    },
  ];
}

// Nock is an ES module, which Jest cannot require() under Node.js 22.
let nock;
let stash;
beforeAll(async () => {
  ({ default: nock } = await import('nock'));
  nock.disableNetConnect();
});
beforeEach(() => {
  stash = jest.spyOn(files, 'stash').mockImplementation(async (z, buffer, fileName) => `https://stash.example/${fileName}`);
});
afterEach(() => {
  nock.abortPendingRequests();
  nock.cleanAll();
  jest.restoreAllMocks();
  delete process.env.OBSIGNUS_BUDGET_MS;
});
afterAll(() => nock.enableNetConnect());

describe('Time-Stamp File', () => {
  it('sends only the hash and the name of the file, and stores the proof bundle in Zapier', async () => {
    serve('/docs/devis', PDF, 'devis.pdf');
    let sent;
    api()
      .post('/v1/timestamp', (body) => {
        sent = body;
        return true;
      })
      .reply(...stamped());

    const result = await run('timestamp_file', { file: `${SOURCE}/docs/devis` });

    expect(fields(sent)).toEqual({ sha256: sha256(PDF), filename: 'devis.pdf' });
    expect(parts(sent).some((part) => part.filename)).toBe(false);
    expect(result).toEqual({
      file: `https://stash.example/obsignus-${ID}.zip`,
      file_name: `obsignus-${ID}.zip`,
      timestamp_id: ID,
      time: TIME,
      level: 'RFC3161',
      format: 'tsr',
      test: false,
      sent: 'hash',
      document_name: 'devis.pdf',
      sha256: sha256(PDF),
      contents: 'devis.pdf.tsr, timestamp.tsr, certificates.pem, SHA256SUMS, attestation.txt, journal.json',
      mode: 'live',
      quota_remaining: 41,
      quota_limit: 41,
      quota_used: 0,
      quota_reset: '2027-12-18T10:00:00Z',
      note: null,
    });
    const [, buffer, fileName, type] = stash.mock.calls[0];
    expect(buffer.readUInt32LE(0)).toBe(0x04034b50);
    expect([fileName, type]).toEqual([`obsignus-${ID}.zip`, 'application/zip']);
    expect(nock.isDone()).toBe(true);
  });

  it('hashes a large file as it downloads, whatever its size', async () => {
    const big = Buffer.alloc(8 * 1024 * 1024 + 3, 'v');
    serve('/video.mp4', big);
    let sent;
    api()
      .post('/v1/timestamp', (body) => {
        sent = body;
        return true;
      })
      .reply(...stamped({ object: 'video.mp4.tsr', document: 'video.mp4' }));

    const result = await run('timestamp_file', { file: `${SOURCE}/video.mp4` });

    expect(fields(sent)).toEqual({ sha256: sha256(big), filename: 'video.mp4' });
    expect(result.sha256).toBe(sha256(big));
  });

  it('passes the language of the attestation only when it is chosen', async () => {
    let sent;
    serve('/a.txt', 'a');
    api()
      .post('/v1/timestamp', (body) => {
        sent = body;
        return true;
      })
      .reply(...stamped());
    await run('timestamp_file', { file: `${SOURCE}/a.txt`, language: 'fr' });
    expect(fields(sent).lang).toBe('fr');

    serve('/a.txt', 'a');
    api()
      .post('/v1/timestamp', (body) => {
        sent = body;
        return true;
      })
      .reply(...stamped());
    await run('timestamp_file', { file: `${SOURCE}/a.txt`, language: '' });
    expect(fields(sent).lang).toBeUndefined();
  });

  it('sends the PDF itself with Time-Stamped PDF, and gets it back time-stamped inside', async () => {
    serve('/devis.pdf', PDF, 'devis.pdf');
    let sent;
    api()
      .post('/v1/timestamp', (body) => {
        sent = body;
        return true;
      })
      .reply(...stamped({ object: 'devis-timestamped.pdf', content: PDF, format: 'pdf' }));

    const result = await run('timestamp_file', { file: `${SOURCE}/devis.pdf`, timestamped_pdf: 'true' });

    const [file] = parts(sent);
    expect([file.name, file.filename]).toEqual(['file', 'devis.pdf']);
    expect(file.content.equals(PDF)).toBe(true);
    expect(fields(sent)).toEqual({});
    expect(result.sent).toBe('file');
    expect(result.level).toBe('PAdES-DTS-LT');
  });

  it('refuses before any call a file that is not a PDF, a protected PDF, one over 25 MB or an empty one', async () => {
    const encrypted = Buffer.from('%PDF-1.7\ntrailer << /Root 1 0 R /Encrypt 5 0 R >>\n%%EOF\n');
    const cases = [
      ['/a.docx', 'PK not a pdf', /a\.docx is not a PDF.*Time-Stamped PDF set to False\. Nothing was sent/],
      ['/b.pdf', encrypted, /b\.pdf is protected with a password/],
      ['/c.pdf', Buffer.alloc(25 * 1024 * 1024 + 1), /c\.pdf weighs more than the 25 MB.*a hash has no size limit/],
      ['/d.pdf', '', /d\.pdf is empty/],
    ];
    for (const [path, body, message] of cases) {
      serve(path, body);
      const error = await failure('timestamp_file', { file: `${SOURCE}${path}`, timestamped_pdf: true });
      expect(error.name).toBe('HaltedError');
      expect(said(error)).toMatch(message);
    }
    expect(nock.isDone()).toBe(true);
  });

  it('says that a test time stamp has no value as proof', async () => {
    serve('/a.txt', 'a', 'a.txt');
    api().post('/v1/timestamp').reply(...stamped({ mode: 'test' }));

    const result = await run('timestamp_file', { file: `${SOURCE}/a.txt` });

    expect(result.test).toBe(true);
    expect(result.mode).toBe('test');
    expect(result.note).toBe('This is a test time stamp, made with a test API key: it has no value as proof.');
  });

  it('says when a PDF came back in an envelope instead', async () => {
    serve('/devis.pdf', PDF, 'devis.pdf');
    api()
      .post('/v1/timestamp')
      .reply(...stamped({ object: 'devis.pdf.asics', content: makeEnvelope('devis.pdf', PDF), format: 'asics' }));

    const result = await run('timestamp_file', { file: `${SOURCE}/devis.pdf`, timestamped_pdf: true });

    expect(result.format).toBe('asics');
    expect(result.note).toMatch(/could not put the time stamp inside this PDF.*devis\.pdf\.asics/);
  });

  it('stops the run when the file cannot be downloaded, and never sends the key there', async () => {
    source().get('/missing.pdf').reply(404, 'Not found');

    const error = await failure('timestamp_file', { file: `${SOURCE}/missing.pdf` });

    expect(error.name).toBe('HaltedError');
    expect(said(error)).toBe('The file could not be downloaded from files.example.com (HTTP 404). Nothing was sent to Obsignus.');
  });

  it('asks for a file when the field is empty or holds no address', async () => {
    expect(said(await failure('timestamp_file', { file: '' }))).toBe('The File field is empty: map a file.');
    expect(said(await failure('timestamp_file', { file: 'devis.pdf' }))).toMatch(/must hold a file from an earlier step/);
  });

  it("stops before Zapier's 30-second limit, and says the time stamp may have been counted", async () => {
    process.env.OBSIGNUS_BUDGET_MS = '300';
    serve('/a.txt', 'a');
    api().post('/v1/timestamp').delay(1000).reply(...stamped());

    const error = await failure('timestamp_file', { file: `${SOURCE}/a.txt` });

    expect(error.name).toBe('HaltedError');
    expect(said(error)).toMatch(/may have been made and counted: check the quota/);
  });
  it('stops a download that stalls, before anything is sent', async () => {
    process.env.OBSIGNUS_BUDGET_MS = '300';
    // The headers and a first piece arrive at once, then nothing more.
    const body = new PassThrough();
    body.write('first piece');
    source().get('/slow.bin').reply(200, () => body);

    const error = await failure('timestamp_file', { file: `${SOURCE}/slow.bin` });
    body.destroy();

    expect(error.name).toBe('HaltedError');
    expect(said(error)).toBe("The file could not be downloaded within Zapier's 30-second limit. Nothing was sent to Obsignus.");
  });
});

describe('Obsignus errors', () => {
  const stampWith = (status, body, headers) => {
    serve('/a.txt', 'a');
    api().post('/v1/timestamp').reply(status, body, headers);
    return failure('timestamp_file', { file: `${SOURCE}/a.txt` });
  };

  it('fails with a link to the packs when the balance is used up', async () => {
    const error = await stampWith(402, { error: 'no_seals_left', pricing_url: 'https://obsignus.com/fr/tarifs/' });

    expect(error.name).toBe('AppError');
    expect(said(error)).toMatch(/has no time stamp left\. Buy a pack to continue: https:\/\/obsignus\.com\/fr\/tarifs\//);
  });

  it('names the pricing page of Obsignus only', async () => {
    const error = await stampWith(402, { error: 'trial_exhausted', pricing_url: 'https://evil.example/pay' });

    expect(said(error)).toMatch(/Buy a pack to continue: https:\/\/obsignus\.com\/pricing\/$/);
  });

  it('retries after Retry-After when the key is rate-limited', async () => {
    const error = await stampWith(429, { error: 'rate_limited' }, { 'Retry-After': '2' });

    expect(error.name).toBe('ThrottledError');
    expect(JSON.parse(String(error.message).split('\n')[0]).delay).toBe(2);
  });

  it('halts the run when a test key has made its time stamps of the day', async () => {
    const error = await stampWith(429, { error: 'test_daily_limit', limit: 50, reset_at: '2026-12-20T00:00:00Z' });

    expect(error.name).toBe('HaltedError');
    expect(said(error)).toBe(
      'This test key has made all its test time stamps for today (50 a day). It can time-stamp again after midnight UTC (2026-12-20T00:00:00Z).',
    );
  });

  it('does not retry a failure of the time-stamping service', async () => {
    const error = await stampWith(503, { error: 'timestamp_unavailable' });

    expect(error.name).toBe('AppError');
    expect(said(error)).toBe('The time-stamping service is temporarily unavailable. Nothing was counted: replay this run in a few minutes.');
  });

  it('asks the user to reconnect when the key is revoked', async () => {
    const error = await stampWith(401, { error: 'invalid_api_key' });

    expect(error.name).toBe('ExpiredAuthError');
    expect(said(error)).toMatch(/API tab of your Obsignus dashboard \(https:\/\/obsignus\.com\/dashboard\/\) and reconnect/);
  });

  it('tells an unknown code with the message of the API', async () => {
    const error = await stampWith(400, { error: 'something_new', message: 'Something new went wrong.' });

    expect(said(error)).toBe('Obsignus refused the request (something_new). Something new went wrong.');
  });
});

describe('Verify Time Stamp', () => {
  const verifyWith = (inputData) => {
    let sent;
    api()
      .post('/v1/verify', (body) => {
        sent = body;
        return true;
      })
      .reply(200, REPORT);
    return run('verify_timestamp', inputData).then((result) => ({ result, sent }));
  };

  it('checks a bundle of a hash with the hash of the file, never the file', async () => {
    const document = Buffer.from('the contract, as signed');
    serve('/bundle.zip', makeBundle({ object: 'contract.txt.tsr', content: TSR, document: 'contract.txt', format: 'tsr' }), 'obsignus-ts_1.zip');
    serve('/contract.txt', document, 'contract.txt');

    const { result, sent } = await verifyWith({ proof: `${SOURCE}/bundle.zip`, document: `${SOURCE}/contract.txt` });

    expect(fields(sent)).toEqual({ sha256: sha256(document) });
    const [signature] = parts(sent).filter((part) => part.filename);
    expect([signature.name, signature.filename]).toEqual(['signature', 'contract.txt.tsr']);
    expect(signature.content.equals(TSR)).toBe(true);
    expect(result).toEqual({
      ...REPORT,
      checked: { input: 'obsignus-ts_1.zip', kind: 'bundle', document: 'contract.txt', sent: 'hash', note: null },
    });
  });

  describe('a bundle that also holds its file', () => {
    const contract = Buffer.from('the contract, as signed');
    const bundleWith = (kept, more) =>
      makeBundle({ object: 'contract.txt.tsr', content: TSR, document: 'contract.txt', format: 'tsr', kept, ...more });

    it('is checked as it is, with the hash of that file', async () => {
      serve('/bundle.zip', bundleWith({ 'contract.txt': contract }), 'contract.zip');

      const { result, sent } = await verifyWith({ proof: `${SOURCE}/bundle.zip` });

      // The file itself is never sent: its hash and the token only.
      expect(fields(sent)).toEqual({ sha256: sha256(contract) });
      const signatures = parts(sent).filter((part) => part.filename);
      expect(signatures.map((part) => [part.name, part.filename])).toEqual([['signature', 'contract.txt.tsr']]);
      expect(signatures[0].content.equals(TSR)).toBe(true);
      expect(result.checked).toEqual({
        input: 'contract.zip',
        kind: 'bundle',
        document: 'contract.txt, in the bundle',
        sent: 'hash',
        note: null,
      });
    });

    it('gives way to the Document field', async () => {
      const other = Buffer.from('another copy');
      serve('/bundle.zip', bundleWith({ 'contract.txt': contract }));
      serve('/contract.txt', other, 'contract.txt');

      const { result, sent } = await verifyWith({ proof: `${SOURCE}/bundle.zip`, document: `${SOURCE}/contract.txt` });

      expect(fields(sent)).toEqual({ sha256: sha256(other) });
      expect(result.checked.document).toBe('contract.txt');
    });

    it('comes out as changed when its file changed', async () => {
      const changed = Buffer.from('the contract, as changed');
      serve('/bundle.zip', bundleWith({ 'contract.txt': changed }));
      // The API as it judges a hash: intact for the file time-stamped, not for another one.
      let sent;
      api()
        .post('/v1/verify', (body) => {
          sent = fields(body);
          return true;
        })
        .reply(200, () =>
          sent.sha256 === sha256(contract) ? REPORT : { ...REPORT, verdict: 'invalid', reason: 'digest_mismatch' },
        );

      const result = await run('verify_timestamp', { proof: `${SOURCE}/bundle.zip` });

      expect([result.verdict, result.reason, result.checked.document]).toEqual([
        'invalid',
        'digest_mismatch',
        'contract.txt, in the bundle',
      ]);
    });

    it('is recognised once zipped again, whatever wrote the names', async () => {
      // The proof is named by Obsignus, which composes the accents, closes up the blanks and
      // cuts a long name to 120 characters, its extension kept.
      const original = 'devis  e\u0301te\u0301.pdf';
      const long = `${'a'.repeat(130)}.pdf`;
      const cases = [
        [original, { object: 'devis \u00e9t\u00e9.pdf.tsr', folder: 'site/' }],
        [original, { object: 'devis \u00e9t\u00e9.pdf.tsr', folder: 'site/', utf8Flag: false }],
        [long, { object: `${'a'.repeat(116)}.pdf.tsr` }],
      ];
      for (const [name, more] of cases) {
        serve('/bundle.zip', bundleWith({ [name]: PDF }, more));
        const { result, sent } = await verifyWith({ proof: `${SOURCE}/bundle.zip` });
        expect(result.checked.document).toBe(`${name}, in the bundle`);
        expect(fields(sent)).toEqual({ sha256: sha256(PDF) });
      }
    });

    it('is refused when its two files are not a file and its proof', async () => {
      for (const kept of [{ 'invoice.txt': contract }, { 'contract.txt': contract, 'notes.txt': 'x' }]) {
        serve('/bundle.zip', bundleWith(kept), 'bundle.zip');
        const error = await failure('verify_timestamp', { proof: `${SOURCE}/bundle.zip` });
        expect(error.name).toBe('HaltedError');
        expect(said(error)).toBe('bundle.zip is a ZIP archive, but not an Obsignus proof bundle or an .asics envelope.');
      }
    });

    it('asks for its file when it cannot be read there', async () => {
      const bundle = bundleWith({ 'contract.txt': contract });
      // The file is the first entry: its method becomes one that no one reads here (LZMA).
      bundle.writeUInt16LE(14, bundle.indexOf(Buffer.from('504b0102', 'hex')) + 10);
      serve('/bundle.zip', bundle);

      const error = await failure('verify_timestamp', { proof: `${SOURCE}/bundle.zip` });

      expect(error.name).toBe('HaltedError');
      expect(said(error)).toBe(
        'The file in this proof bundle cannot be read: contract.txt uses a compression method this action does not read. Map contract.txt in the Document field. Only its SHA-256 hash is sent.',
      );
    });
  });

  it('asks for the file of a bundle of a hash, by its name', async () => {
    serve('/bundle.zip', makeBundle({ object: 'contract.txt.tsr', content: TSR, document: 'contract.txt', format: 'tsr' }));

    const error = await failure('verify_timestamp', { proof: `${SOURCE}/bundle.zip` });

    expect(error.name).toBe('HaltedError');
    expect(said(error)).toBe(
      'This proof bundle time-stamps contract.txt by its hash: map contract.txt in the Document field. Only its SHA-256 hash is sent.',
    );
  });

  it('sends the time-stamped PDF of a bundle, and leaves the Document field aside', async () => {
    const timestamped = Buffer.concat([PDF, Buffer.from('% time-stamped\n')]);
    serve('/bundle.zip', makeBundle({ object: 'devis-timestamped.pdf', content: timestamped, document: 'devis.pdf', format: 'pdf' }), 'b.zip');

    const { result, sent } = await verifyWith({ proof: `${SOURCE}/bundle.zip`, document: `${SOURCE}/devis.pdf` });

    const [file] = parts(sent);
    expect([file.name, file.filename]).toEqual(['file', 'devis-timestamped.pdf']);
    expect(file.content.equals(timestamped)).toBe(true);
    expect(result.checked).toEqual({
      input: 'b.zip',
      kind: 'bundle',
      document: 'devis-timestamped.pdf, in the bundle',
      sent: 'file',
      note: 'devis-timestamped.pdf carries its time stamp inside it and is verified on its own: the Document field was not used.',
    });
  });

  it('checks a bundle of an envelope with the hash of the file inside', async () => {
    const inside = Buffer.from('a spreadsheet');
    serve(
      '/bundle.zip',
      makeBundle({ object: 'budget.xlsx.asics', content: makeEnvelope('budget.xlsx', inside), document: 'budget.xlsx', format: 'asics' }),
    );

    const { result, sent } = await verifyWith({ proof: `${SOURCE}/bundle.zip` });

    expect(fields(sent)).toEqual({ sha256: sha256(inside) });
    expect(parts(sent).find((part) => part.filename).filename).toBe('budget.xlsx.tsr');
    expect(result.checked.document).toBe('budget.xlsx, in the envelope budget.xlsx.asics');
  });

  it('checks an .asics envelope alone by the hash of the file it holds', async () => {
    const inside = Buffer.from('a contract');
    serve('/contract.odt.asics', makeEnvelope('contract.odt', inside), 'contract.odt.asics');

    const { result, sent } = await verifyWith({ proof: `${SOURCE}/contract.odt.asics` });

    expect(fields(sent)).toEqual({ sha256: sha256(inside) });
    const signature = parts(sent).find((part) => part.filename);
    expect(signature.filename).toBe('contract.odt.tst');
    expect(signature.content.equals(TOKEN)).toBe(true);
    expect(result.checked.kind).toBe('envelope');
  });

  it('sends a time-stamped PDF alone, and a .tsr proof with the hash of its file', async () => {
    serve('/devis-timestamped.pdf', PDF, 'devis-timestamped.pdf');
    const pdf = await verifyWith({ proof: `${SOURCE}/devis-timestamped.pdf` });
    expect(parts(pdf.sent)[0].name).toBe('file');
    expect(pdf.result.checked.kind).toBe('pdf');

    const document = Buffer.from('minutes of the meeting');
    serve('/minutes.txt.tsr', TSR, 'minutes.txt.tsr');
    serve('/minutes.txt', document, 'minutes.txt');
    const tsr = await verifyWith({ proof: `${SOURCE}/minutes.txt.tsr`, document: `${SOURCE}/minutes.txt` });
    expect(fields(tsr.sent)).toEqual({ sha256: sha256(document) });
    expect(tsr.result.checked).toEqual({ input: 'minutes.txt.tsr', kind: 'token', document: 'minutes.txt', sent: 'hash', note: null });

    serve('/minutes.txt.tsr', TSR, 'minutes.txt.tsr');
    const error = await failure('verify_timestamp', { proof: `${SOURCE}/minutes.txt.tsr` });
    expect(said(error)).toMatch(/minutes\.txt\.tsr is a time-stamp proof: map the file it time-stamps in the Document field/);
  });

  it('refuses what is no proof, before any call to Obsignus', async () => {
    const damaged = makeBundle({ object: 'a.tsr', content: TSR, document: 'a', format: 'tsr' });
    damaged.fill(0, damaged.length - 22);
    const cases = [
      ['/notes.txt', 'plain text', /notes\.txt is not a proof bundle/],
      ['/photos.zip', makeZip({ 'a.jpg': 'JPEG', 'b.jpg': 'JPEG' }), /photos\.zip is a ZIP archive, but not an Obsignus proof bundle/],
      ['/broken.zip', damaged, /broken\.zip cannot be opened/],
      ['/video.zip', Buffer.alloc(51 * 1024 * 1024 + 1), /video\.zip weighs more than 51\.0 MB.*unzip it, then map its \.tsr proof/],
    ];
    for (const [path, body, message] of cases) {
      serve(path, body);
      const error = await failure('verify_timestamp', { proof: `${SOURCE}${path}` });
      expect(error.name).toBe('HaltedError');
      expect(said(error)).toMatch(message);
    }
  });

  it('words the refusals of the API', async () => {
    serve('/minutes.txt.tsr', TSR, 'minutes.txt.tsr');
    serve('/minutes.txt', 'x', 'minutes.txt');
    api().post('/v1/verify').reply(400, { error: 'signature_unreadable', message: 'The signature cannot be read.' });

    const error = await failure('verify_timestamp', { proof: `${SOURCE}/minutes.txt.tsr`, document: `${SOURCE}/minutes.txt` });

    expect(error.name).toBe('HaltedError');
    expect(said(error)).toBe('The time-stamp proof cannot be read: map the .tsr file as it was received.');
  });
});

describe('Get Quota', () => {
  it('returns the balance of the key as the API gives it', async () => {
    api().get('/v1/quota').reply(200, QUOTA);

    expect(await run('get_quota', {})).toEqual(QUOTA);
  });
});

describe('Connection', () => {
  it('tests the key by reading the quota, which uses no time stamp', async () => {
    api().get('/v1/quota').reply(200, QUOTA);

    await appTester(App.authentication.test, bundleFor({}));

    expect(nock.isDone()).toBe(true);
  });

  it('says that a rejected key is invalid, without asking to reconnect during the test', async () => {
    api().get('/v1/quota').reply(401, { error: 'invalid_api_key' });

    const error = await appTester(App.authentication.test, bundleFor({}, { isTestingAuth: true })).catch((e) => e);

    expect(error.name).toBe('AppError');
    expect(said(error)).toMatch(/invalid or has been revoked/);
  });
});
