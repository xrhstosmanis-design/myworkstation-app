import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
import {readActivation} from '../../services/automatic-report-activation.js';
import {deny} from './errors.js';

// A dedicated key and restore epoch must come from outside database backups.
// A supported restore must rotate the epoch before exposing this connector.
// This helper does not provision keys, activate runtime, or perform a restore.
export function createDelegationCrypto({key, restoreEpoch}) {
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(key) ||
      typeof restoreEpoch !== 'string' || !/^[A-Za-z0-9_-]{22,128}$/.test(restoreEpoch)) throw Error('Dedicated delegation key and restore epoch required');
  const secret = Buffer.from(key, 'base64url');
  if (secret.length !== 32 || secret.toString('base64url') !== key) throw Error('Invalid delegation key');
  const aad = Buffer.from('mws-chatgpt-delegation:v1:' + restoreEpoch);
  return {
    seal(value) {
      const plaintext = Buffer.from(JSON.stringify(value));
      if (plaintext.length > 32768) deny('invalid_request', 400);
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', secret, iv);
      cipher.setAAD(aad);
      const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      return 'v1.' + Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
    },
    open(value) {
      if (typeof value !== 'string' || value.length > 44000 || !/^v1\.[A-Za-z0-9_-]+$/.test(value)) deny('invalid_token', 401);
      try {
        const bytes = Buffer.from(value.slice(3), 'base64url');
        if (bytes.length < 29 || bytes.toString('base64url') !== value.slice(3)) deny('invalid_token', 401);
        const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12));
        decipher.setAAD(aad); decipher.setAuthTag(bytes.subarray(12, 28));
        return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
      } catch {deny('invalid_token', 401);}
    },
  };
}

// Reuse the supported restore command's existing external control. It rotates
// before any restore process, again afterward, and requires zero live instances.
// This does not enable automatic reports or alter their activation settings.
export function delegationCryptoFromEnvironment(env) {
  const control = readActivation(env);
  if (!control.valid) throw Error('Verified external restore control required');
  return createDelegationCrypto({key: env.CHATGPT_WORKSTATION_DELEGATION_KEY, restoreEpoch: control.epoch});
}
