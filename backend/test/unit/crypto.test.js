import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { CONFIG } from '../../src/config/env.js';
import {
  DecryptionError,
  checkPw,
  decrypt,
  encrypt,
  hashCode,
  hashPw,
  maskAadhaar,
  maskPan,
  sameHash,
} from '../../src/services/crypto.service.js';

CONFIG.dataKey = crypto.randomBytes(32).toString('hex');

test('AES-256-GCM encrypt/decrypt round-trip', () => {
  const plain = 'ABCDE1234F';
  const enc = encrypt(plain);
  assert.notEqual(enc, plain);
  assert.equal(enc.split(':').length, 3);
  assert.equal(decrypt(enc), plain);
  assert.equal(encrypt(''), '');
  assert.equal(decrypt(''), '');
});

test('decrypt throws DecryptionError on tampered ciphertext or bad format', () => {
  const enc = encrypt('123412341234');
  const parts = enc.split(':');
  const tampered = `${parts[0]}:${parts[1]}:${parts[2].slice(0, -2)}00`;
  assert.throws(() => decrypt(tampered), DecryptionError);
  assert.throws(() => decrypt('not-a-valid-blob'), DecryptionError);
  assert.throws(() => decrypt('aa:bb:cc'), DecryptionError);
});

test('masking helpers', () => {
  assert.equal(maskAadhaar('123412341234'), 'XXXX XXXX 1234');
  assert.equal(maskPan('ABCDE1234F'), 'ABXXXXX34F');
});

test('async scrypt hashPw/checkPw works and handles malformed hashes safely', async () => {
  const hash = await hashPw('SuperSecret#99');
  assert.equal(await checkPw('SuperSecret#99', hash), true);
  assert.equal(await checkPw('WrongPassword', hash), false);
  assert.equal(await checkPw('anything', 'malformed'), false);
  assert.equal(await checkPw('anything', 'salt:nothex'), false);
  assert.equal(await checkPw('anything', null), false);
});

test('OTP hashCode and timing-safe sameHash', () => {
  const h1 = hashCode('a@example.com', '123456');
  const h2 = hashCode('a@example.com', '123456');
  const h3 = hashCode('a@example.com', '654321');
  assert.equal(sameHash(h1, h2), true);
  assert.equal(sameHash(h1, h3), false);
  assert.equal(sameHash(h1, 'short'), false);
});
