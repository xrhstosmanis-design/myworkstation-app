// LAB-only pure endpoint builder. No network requests or production integration.
import { isIP } from 'node:net';

export function buildLabRtspEndpoint(ip, port = 554) {
  if (typeof ip !== 'string' || isIP(ip) !== 4) throw new Error('INVALID_IPV4');
  const [a,b] = ip.split('.').map(Number);
  if (!(a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168))) {
    throw new Error('PRIVATE_IPV4_REQUIRED');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('INVALID_PORT');
  return `rtsp://${ip}:${port}/`;
}
// Before any network use, connector must additionally verify the IP belongs
// to the explicitly authorized store subnet. Never accept arbitrary URLs.
