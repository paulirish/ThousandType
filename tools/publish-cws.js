'use strict';

const fs = require('node:fs');

const CWS_API_BASE = 'https://chromewebstore.googleapis.com';
const DEFAULT_POLL_INTERVAL_MS = 3000;
const DEFAULT_MAX_POLLS = 20;

async function readJsonResponse(response, step) {
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text };
    }
  }
  if (!response.ok) {
    throw new Error(`CWS ${step} failed (HTTP ${response.status}): ${text || response.statusText}`);
  }
  return body || {};
}

async function publishToCws({
  zipPath,
  publisherId,
  extensionId,
  accessToken,
  publishType = 'DEFAULT_PUBLISH',
  fetchImpl = globalThis.fetch,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  maxPolls = DEFAULT_MAX_POLLS,
}) {
  if (!zipPath) throw new Error('Missing zipPath');
  if (!publisherId) throw new Error('Missing CWS_PUBLISHER_ID');
  if (!extensionId) throw new Error('Missing CWS_EXTENSION_ID');
  if (!accessToken) throw new Error('Missing CWS_ACCESS_TOKEN');

  const itemPath = `publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(extensionId)}`;
  const authHeader = { Authorization: `Bearer ${accessToken}` };
  const zipBytes = fs.readFileSync(zipPath);

  const uploadRes = await fetchImpl(`${CWS_API_BASE}/upload/v2/${itemPath}:upload`, {
    method: 'POST',
    headers: { ...authHeader, 'Content-Type': 'application/zip' },
    body: zipBytes,
  });
  const uploadData = await readJsonResponse(uploadRes, 'upload');

  let uploadState = uploadData.uploadState;
  if (uploadState === 'FAILED') {
    throw new Error(`CWS upload failed: ${JSON.stringify(uploadData)}`);
  }

  for (let attempt = 0; uploadState === 'IN_PROGRESS' && attempt < maxPolls; attempt += 1) {
    await sleepImpl(pollIntervalMs);
    const statusRes = await fetchImpl(`${CWS_API_BASE}/v2/${itemPath}:fetchStatus`, {
      method: 'GET',
      headers: authHeader,
    });
    const statusData = await readJsonResponse(statusRes, 'fetchStatus');
    uploadState = statusData.lastAsyncUploadState;
    if (uploadState === 'FAILED') {
      throw new Error(`CWS async upload processing failed: ${JSON.stringify(statusData)}`);
    }
  }

  if (uploadState !== 'SUCCEEDED') {
    throw new Error(`CWS upload did not succeed (state: ${uploadState ?? 'UNSPECIFIED'})`);
  }

  const publishRes = await fetchImpl(`${CWS_API_BASE}/v2/${itemPath}:publish`, {
    method: 'POST',
    headers: { ...authHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify({ publishType }),
  });
  const publishData = await readJsonResponse(publishRes, 'publish');

  return { uploadData, publishData };
}

if (require.main === module) {
  const zipPath = process.argv[2] || 'dist/thousandtype-extension.zip';
  publishToCws({
    zipPath,
    publisherId: process.env.CWS_PUBLISHER_ID,
    extensionId: process.env.CWS_EXTENSION_ID,
    accessToken: process.env.CWS_ACCESS_TOKEN,
    publishType: process.env.CWS_PUBLISH_TYPE || 'DEFAULT_PUBLISH',
  })
    .then(({ publishData }) => {
      console.log('Published to Chrome Web Store:', JSON.stringify(publishData));
    })
    .catch((err) => {
      console.error(err.message || err);
      process.exit(1);
    });
}

module.exports = { publishToCws };
