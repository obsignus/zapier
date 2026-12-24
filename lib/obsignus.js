// What the actions do: time-stamp a file by its hash or as a PDF, verify a time stamp,
// read the quota. The same behaviour as the Obsignus MCP server and n8n node.
const { createHash } = require('node:crypto');
const FormData = require('form-data');

const files = require('./files');
const { API_BASE, apiError } = require('../middleware');
const { ZipError, entries, isEncryptedPdf, isPdf, isTimestampToken, isZip, openBundle, openEnvelope, read } = require('./zip');

// The largest file the API accepts, to time-stamp inside or to verify.
const MAX_FILE_BYTES = 25 * 1024 * 1024;
// A proof bundle weighs what its time-stamped PDF weighs, with its proof. Beyond this, a
// file is no proof of Obsignus, or it is a bundle kept with a large file: it is not
// downloaded.
const MAX_PROOF_BYTES = 2 * MAX_FILE_BYTES + 1024 * 1024;

// Zapier gives a step 30 seconds in all: downloading the file, time-stamping it and
// storing the bundle share 27 of them, so the step stops before Zapier cuts it. The
// variable only exists so the tests do not wait 27 seconds.
const budgetMs = () => Number(process.env.OBSIGNUS_BUDGET_MS) || 27_000;

const TEST_NOTE = 'This is a test time stamp, made with a test API key: it has no value as proof.';

const megabytes = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

class OutOfTime extends Error {}

function isTimeout(error) {
  return Boolean(
    error &&
      (error instanceof OutOfTime ||
        error.type === 'request-timeout' ||
        error.name === 'AbortError' ||
        error.name === 'TimeoutError' ||
        /timeout/i.test(String(error.message))),
  );
}

function remaining(deadline) {
  const ms = deadline - Date.now();
  if (ms <= 0) throw new OutOfTime();
  return ms;
}

/** The file name from a Content-Disposition header, preferring its UTF-8 form. */
function fileNameFromDisposition(disposition) {
  if (!disposition) return undefined;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1]);
    } catch {
      // Badly encoded: fall back to the plain name below.
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  return plain ? plain[1].trim() : undefined;
}

function fileNameFromUrl(url) {
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop();
    return last ? decodeURIComponent(last) : undefined;
  } catch {
    return undefined;
  }
}

/** The URL of a file field: a file from an earlier step, or a public address. */
function fileUrl(z, value, label) {
  const url = String((Array.isArray(value) ? value[0] : value) ?? '').trim();
  if (!url) throw new z.errors.HaltedError(`The ${label} field is empty: map a file.`);
  if (!/^https?:\/\//i.test(url)) {
    throw new z.errors.HaltedError(`The ${label} field must hold a file from an earlier step, or the public URL of a file.`);
  }
  return url;
}

/**
 * Downloads a file. With `hash`, reads it as a stream and keeps only its SHA-256 hash and
 * size: a file of any size. Otherwise keeps its bytes, refused beyond `maxBytes`.
 */
async function download(z, url, deadline, { label, hash = false, maxBytes = Infinity }) {
  const response = await z.request({
    url,
    method: 'GET',
    raw: true,
    skipThrowForStatus: true,
    timeout: remaining(deadline),
  });
  if (response.status >= 400) {
    throw new z.errors.HaltedError(
      `The ${label} could not be downloaded from ${new URL(url).host} (HTTP ${response.status}). Nothing was sent to Obsignus.`,
    );
  }
  const name = fileNameFromDisposition(response.headers.get('content-disposition')) || fileNameFromUrl(url) || undefined;
  const digest = createHash('sha256');
  const chunks = [];
  let size = 0;
  // The timeout of the request does not cover a body read as a stream: the deadline does.
  const timer = setTimeout(() => response.body.destroy(new OutOfTime()), remaining(deadline));
  try {
    for await (const chunk of response.body) {
      size += chunk.length;
      if (hash) digest.update(chunk);
      else if (size > maxBytes) return { name, size, tooLarge: true };
      else chunks.push(chunk);
    }
  } finally {
    clearTimeout(timer);
  }
  if (hash) return { name, size, sha256: digest.digest('hex') };
  const bytes = Buffer.concat(chunks);
  return { name, size, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function failure(z, bundle, response, messages) {
  let body;
  try {
    body = typeof response.json === 'function' ? await response.json() : response.data;
  } catch {
    body = undefined;
  }
  return apiError(z, bundle, response.status, body, response.headers, messages);
}

/** A request to the API that handles its own errors. */
async function call(z, bundle, deadline, { method, path, form, raw = false, messages }) {
  const response = await z.request({
    url: `${API_BASE}${path}`,
    method,
    ...(form ? { body: form } : {}),
    raw,
    skipThrowForStatus: true,
    timeout: remaining(deadline),
  });
  if (response.status !== 200) throw await failure(z, bundle, response, messages);
  return response;
}

// The name the API gives the bundle in Content-Disposition, kept when it is a plain file name.
function bundleName(headers, id) {
  const given = /filename="([^"/\\]+)"/.exec(headers.get('content-disposition') || '')?.[1];
  if (given && /^[\w.-]+\.zip$/.test(given)) return given;
  return /^[\w-]+$/.test(id || '') ? `obsignus-${id}.zip` : 'obsignus-timestamp.zip';
}

// The X-Quota headers: what the key may still time-stamp, and when that changes.
function quotaOf(headers) {
  const count = (name) => {
    const value = headers.get(name);
    return value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
  };
  return {
    quota_remaining: count('x-quota-remaining'),
    quota_limit: count('x-quota-limit'),
    quota_used: count('x-quota-used'),
    quota_reset: headers.get('x-quota-reset') || null,
  };
}

// The journal of the bundle, and its entries. A bundle that cannot be read is still the
// proof: it is returned as it came, and the headers tell the rest.
function describeBundle(bundle) {
  try {
    const list = entries(bundle);
    const journalEntry = list.find((entry) => entry.name === 'journal.json');
    const journal = journalEntry ? JSON.parse(read(bundle, journalEntry).toString('utf8')) : {};
    return { contents: list.map((entry) => entry.name), journal: journal && typeof journal === 'object' ? journal : {} };
  } catch {
    return { contents: null, journal: {} };
  }
}

/** A yes/no field: true as Zapier sends it, or a mapped value such as "true" or "yes". */
const isTrue = (value) => value === true || /^(true|yes|on|1)$/i.test(String(value ?? '').trim());

const timedOut = (z, sent) =>
  new z.errors.HaltedError(
    sent
      ? "Obsignus did not answer within Zapier's 30-second limit. The time stamp may have been made and counted: check the quota of the API key with the Get Quota action before you replay this run."
      : "The file could not be downloaded within Zapier's 30-second limit. Nothing was sent to Obsignus.",
  );

async function timestampFile(z, bundle) {
  const { inputData } = bundle;
  const url = fileUrl(z, inputData.file, 'File');
  const sendPdf = isTrue(inputData.timestamped_pdf);
  const language = String(inputData.language ?? '').trim().toLowerCase();
  const deadline = Date.now() + budgetMs();
  const insteadByHash = 'Time-stamp it by its hash instead, with Time-Stamped PDF set to False. Nothing was sent to Obsignus.';
  let sent = false;
  try {
    const file = await download(z, url, deadline, { label: 'file', hash: !sendPdf, maxBytes: MAX_FILE_BYTES });
    const name = file.name;
    if (file.tooLarge) {
      throw new z.errors.HaltedError(
        `${name || 'The file'} weighs more than the 25 MB Obsignus accepts for a PDF to time-stamp inside. Time-stamp it by its hash instead, with Time-Stamped PDF set to False: a hash has no size limit. Nothing was sent to Obsignus.`,
      );
    }
    if (file.size === 0) {
      throw new z.errors.HaltedError(`${name || 'The file'} is empty: there is nothing to time-stamp. Nothing was sent to Obsignus.`);
    }
    if (sendPdf && !isPdf(file.bytes)) {
      throw new z.errors.HaltedError(`${name || 'The file'} is not a PDF: only a PDF comes back with the time stamp inside it. ${insteadByHash}`);
    }
    if (sendPdf && isEncryptedPdf(file.bytes)) {
      throw new z.errors.HaltedError(
        `${name || 'The PDF'} is protected with a password, so Obsignus cannot put the time stamp inside it. ${insteadByHash}`,
      );
    }

    const form = new FormData();
    if (sendPdf) {
      form.append('file', file.bytes, { filename: name || 'document.pdf', contentType: 'application/pdf' });
    } else {
      form.append('sha256', file.sha256);
      // Without a name, the bundle calls the file "document".
      if (name) form.append('filename', name);
    }
    if (language) form.append('lang', language);

    sent = true;
    const response = await call(z, bundle, deadline, { method: 'POST', path: '/timestamp', form, raw: true });
    const proof = await response.buffer();
    const { headers } = response;
    const id = headers.get('x-seal-id') || undefined;
    const fileName = bundleName(headers, id);
    const { contents, journal } = describeBundle(proof);
    const stamped = Array.isArray(journal.events) ? journal.events.find((event) => event && event.event === 'timestamped') : undefined;
    const format = headers.get('x-seal-format') || journal.format || null;
    const test = (headers.get('x-obsignus-mode') || journal.mode) === 'test';
    const notes = [];
    if (sendPdf && format === 'asics') {
      notes.push(
        `Obsignus could not put the time stamp inside this PDF (a PDF certified against any change, or one it cannot read): the bundle holds ${name || 'document.pdf'}.asics, an envelope that keeps the PDF unchanged with its time-stamp token.`,
      );
    }
    if (test) notes.push(TEST_NOTE);
    const stashed = await files.stash(z, proof, fileName, 'application/zip');

    return {
      file: stashed,
      file_name: fileName,
      timestamp_id: id || journal.seal_id || null,
      time: (stamped && stamped.at) || null,
      level: headers.get('x-seal-level') || journal.level || null,
      format,
      test,
      sent: sendPdf ? 'file' : 'hash',
      document_name: name || null,
      sha256: file.sha256,
      contents: contents ? contents.join(', ') : null,
      mode: headers.get('x-obsignus-mode') || journal.mode || null,
      ...quotaOf(headers),
      note: notes.length ? notes.join(' ') : null,
    };
  } catch (error) {
    if (isTimeout(error)) throw timedOut(z, sent);
    throw error;
  }
}

// What Verify found in the Proof field, and what it sends for it.
const kindOf = (bytes) => {
  if (isZip(bytes)) return 'zip';
  if (isPdf(bytes)) return 'pdf';
  if (isTimestampToken(bytes)) return 'token';
  return 'other';
};

const sha256Bytes = (bytes) => createHash('sha256').update(bytes).digest('hex');
const baseName = (name) => String(name).replace(/\\/g, '/').split('/').pop();

async function verifyTimestamp(z, bundle) {
  const { inputData } = bundle;
  const proofUrl = fileUrl(z, inputData.proof, 'Proof');
  const documentValue = Array.isArray(inputData.document) ? inputData.document[0] : inputData.document;
  const hasDocument = String(documentValue ?? '').trim() !== '';
  const deadline = Date.now() + budgetMs();
  try {
    const proof = await download(z, proofUrl, deadline, { label: 'proof', maxBytes: MAX_PROOF_BYTES });
    const name = proof.name || 'The proof';
    if (proof.tooLarge) {
      throw new z.errors.HaltedError(
        `${name} weighs more than ${megabytes(MAX_PROOF_BYTES)}, which is more than a proof bundle, a time-stamped PDF, an .asics envelope or a .tsr proof of Obsignus. If it is a proof bundle that also holds a large file, unzip it, then map its .tsr proof in the Proof field and that file in the Document field.`,
      );
    }
    const bytes = proof.bytes;

    // The file the proof time-stamps: only its hash is sent.
    const documentHash = async () => {
      const document = await download(z, fileUrl(z, documentValue, 'Document'), deadline, { label: 'document', hash: true });
      return { document: document.name || 'the document', sha256: document.sha256 };
    };
    const send = async (form, checked) => {
      const response = await call(z, bundle, deadline, { method: 'POST', path: '/verify', form });
      return { ...response.data, checked };
    };
    // A time-stamped PDF, sent itself: its time stamp is inside it.
    const sendPdf = async (pdf, pdfName, checked) => {
      if (pdf.length > MAX_FILE_BYTES) {
        throw new z.errors.HaltedError(`${pdfName} weighs ${megabytes(pdf.length)}, more than the 25 MB Obsignus verifies.`);
      }
      const form = new FormData();
      form.append('file', pdf, { filename: pdfName, contentType: 'application/pdf' });
      const note = hasDocument
        ? `${pdfName} carries its time stamp inside it and is verified on its own: the Document field was not used.`
        : null;
      return send(form, { document: pdfName, ...checked, sent: 'file', note });
    };
    // A time-stamp token, with the hash of the file it covers: the file itself is not sent.
    const sendHash = async (token, tokenName, sha256, checked) => {
      const form = new FormData();
      form.append('signature', token, { filename: tokenName, contentType: 'application/octet-stream' });
      form.append('sha256', sha256);
      return send(form, { ...checked, sent: 'hash', note: null });
    };

    const proofName = proof.name || 'proof';
    const kind = kindOf(bytes);
    if (kind === 'pdf') return sendPdf(bytes, proofName, { input: proofName, kind: 'pdf' });
    if (kind === 'token') {
      if (!hasDocument) {
        throw new z.errors.HaltedError(
          `${name} is a time-stamp proof: map the file it time-stamps in the Document field. Only the hash of that file is sent.`,
        );
      }
      const { document, sha256 } = await documentHash();
      return sendHash(bytes, proofName, sha256, { input: proofName, kind: 'token', document });
    }
    if (kind !== 'zip') {
      throw new z.errors.HaltedError(
        `${name} is not a proof bundle, a time-stamped PDF, an .asics envelope or a .tsr proof. To check a file, map its proof in the Proof field and the file in the Document field.`,
      );
    }

    let opened;
    let envelope;
    try {
      opened = openBundle(bytes);
      if (!opened) envelope = openEnvelope(bytes);
    } catch (error) {
      if (!(error instanceof ZipError)) throw error;
      throw new z.errors.HaltedError(`${name} cannot be opened: ${error.message} Map it as it was received.`);
    }

    if (envelope) {
      const checked = { input: proofName, kind: 'envelope' };
      const tokenName = `${envelope.file.name}.tst`;
      if (hasDocument) {
        const { document, sha256 } = await documentHash();
        return sendHash(envelope.token, tokenName, sha256, { ...checked, document });
      }
      return sendHash(envelope.token, tokenName, sha256Bytes(envelope.file.bytes), {
        ...checked,
        document: `${envelope.file.name}, in the envelope`,
      });
    }
    if (!opened) {
      throw new z.errors.HaltedError(`${name} is a ZIP archive, but not an Obsignus proof bundle or an .asics envelope.`);
    }

    // A proof bundle: what it holds decides what is checked.
    const checked = { input: proofName, kind: 'bundle' };
    const { object, token, journal } = opened;
    const original =
      journal.document && typeof journal.document.name === 'string' && journal.document.name
        ? baseName(journal.document.name)
        : undefined;
    const objectKind = kindOf(object.bytes);
    if (objectKind === 'pdf') return sendPdf(object.bytes, object.name, { ...checked, document: `${object.name}, in the bundle` });
    if (objectKind === 'zip') {
      let inner;
      try {
        inner = openEnvelope(object.bytes);
      } catch (error) {
        if (!(error instanceof ZipError)) throw error;
      }
      if (!inner) {
        throw new z.errors.HaltedError(`The envelope ${object.name} in ${name} cannot be read, or holds no time-stamp token.`);
      }
      const tokenName = `${inner.file.name}.tsr`;
      if (hasDocument) {
        const { document, sha256 } = await documentHash();
        return sendHash(token, tokenName, sha256, { ...checked, document });
      }
      return sendHash(token, tokenName, sha256Bytes(inner.file.bytes), {
        ...checked,
        document: `${inner.file.name}, in the envelope ${object.name}`,
      });
    }
    if (objectKind === 'token') {
      // The file kept with its proof: its hash is computed here, as for any other file.
      if (!hasDocument && opened.file) {
        let kept;
        try {
          kept = read(bytes, opened.file.entry);
        } catch (error) {
          if (!(error instanceof ZipError)) throw error;
          throw new z.errors.HaltedError(
            `The file in this proof bundle cannot be read: ${error.message} Map ${opened.file.name} in the Document field. Only its SHA-256 hash is sent.`,
          );
        }
        return sendHash(object.bytes, object.name, sha256Bytes(kept), {
          ...checked,
          document: `${opened.file.name}, in the bundle`,
        });
      }
      if (!hasDocument) {
        const fileName = original || object.name.replace(/\.tsr$/i, '');
        throw new z.errors.HaltedError(
          `This proof bundle time-stamps ${fileName} by its hash: map ${fileName} in the Document field. Only its SHA-256 hash is sent.`,
        );
      }
      const { document, sha256 } = await documentHash();
      return sendHash(object.bytes, object.name, sha256, { ...checked, document });
    }
    throw new z.errors.HaltedError(`${name} holds ${object.name}, which is not a time-stamp proof this action can check.`);
  } catch (error) {
    if (isTimeout(error)) {
      throw new z.errors.HaltedError(
        "The verification did not finish within Zapier's 30-second limit. Verifying is free: replay this run.",
      );
    }
    throw error;
  }
}

async function getQuota(z, bundle) {
  const response = await call(z, bundle, Date.now() + budgetMs(), { method: 'GET', path: '/quota' });
  return response.data;
}

module.exports = { timestampFile, verifyTimestamp, getQuota, fileNameFromDisposition, TEST_NOTE };
