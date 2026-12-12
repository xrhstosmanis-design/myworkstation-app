import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { buildLabRtspEndpoint } from './rtsp-endpoint.mjs';

const runFile = promisify(execFile);

// Run only on a dedicated LAB host with outbound traffic restricted to the
// approved camera. FFmpeg may follow redirects from an RTSP server.
export async function probeLabRtspFrame({ ip, approvedIp, ffmpegPath = 'ffmpeg' }) {
  const endpoint = buildLabRtspEndpoint(ip);
  if (ip !== approvedIp) {
    throw new Error('CAMERA_IP_NOT_APPROVED');
  }

  let frame;
  try {
    const { stdout } = await runFile(ffmpegPath, [
      '-nostdin', '-hide_banner', '-loglevel', 'error',
      '-protocol_whitelist', 'tcp', '-rtsp_transport', 'tcp', '-allowed_media_types', 'video',
      '-i', endpoint, '-map', '0:v:0', '-frames:v', '1',
      '-vf', 'scale=320:180', '-threads', '1', '-pix_fmt', 'gray',
      '-f', 'rawvideo', 'pipe:1',
    ], {
      encoding: 'buffer',
      maxBuffer: 128 * 1024,
      timeout: 8000,
      killSignal: 'SIGKILL',
      windowsHide: true,
    });
    frame = stdout;
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('FFMPEG_NOT_FOUND');
    if (error.killed) throw new Error('RTSP_PROBE_TIMEOUT');
    throw new Error('RTSP_FRAME_UNAVAILABLE');
  }

  if (frame.length !== 320 * 180) {
    throw new Error('RTSP_FRAME_UNAVAILABLE');
  }
  return frame;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await probeLabRtspFrame({
      ip: process.argv[2],
      approvedIp: process.env.MWS_LAB_APPROVED_CAMERA_IP,
      ffmpegPath: process.env.MWS_LAB_FFMPEG_PATH,
    });
    console.log('RTSP_FRAME_PASS');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
