import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLabRtspEndpoint } from './rtsp-endpoint.mjs';
test('private camera endpoint', () => {
  assert.equal(buildLabRtspEndpoint('192.168.1.46'), 'rtsp://192.168.1.46:554/');
});
test('reject public and malformed endpoints', () => {
  for (const ip of ['8.8.8.8','127.0.0.1','169.254.1.1','192.168.1.46/path','192.168.1.46@8.8.8.8','::1']) {
    assert.throws(() => buildLabRtspEndpoint(ip));
  }
});
test('reject invalid ports', () => {
  for (const port of [0,65536,'554',1.5]) assert.throws(() => buildLabRtspEndpoint('192.168.1.46',port));
});
