import { connect } from 'node:net';

/**
 * Minimal clamd client (INSTREAM protocol). clamd has no authentication, so it
 * must only listen on localhost / a private network next to the scan worker.
 */
export type ScanVerdict = { result: 'clean' } | { result: 'infected'; signature: string } | { result: 'error'; detail: string };

export type Scanner = { scan(data: Uint8Array): Promise<ScanVerdict>; ping(): Promise<boolean> };

const CHUNK = 1024 * 1024;

function talk(host: string, port: number, write: (send: (b: Uint8Array) => void) => void, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    const parts: Buffer[] = [];
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('clamd timeout')));
    socket.on('connect', () => write((b) => socket.write(b)));
    socket.on('data', (d) => parts.push(d));
    socket.on('error', reject);
    socket.on('close', () => resolve(Buffer.concat(parts).toString('utf8').replace(/\0+$/, '').trim()));
  });
}

export function clamdScanner(host = '127.0.0.1', port = 3310, timeoutMs = 120_000): Scanner {
  return {
    async ping() {
      try {
        return (await talk(host, port, (send) => send(Buffer.from('zPING\0')), 5000)) === 'PONG';
      } catch {
        return false;
      }
    },
    async scan(data) {
      try {
        const reply = await talk(host, port, (send) => {
          send(Buffer.from('zINSTREAM\0'));
          for (let i = 0; i < data.length; i += CHUNK) {
            const chunk = data.subarray(i, Math.min(i + CHUNK, data.length));
            const len = Buffer.alloc(4);
            len.writeUInt32BE(chunk.length);
            send(len);
            send(chunk);
          }
          send(Buffer.alloc(4)); // zero-length chunk = end of stream
        }, timeoutMs);
        if (/^stream: OK$/.test(reply)) return { result: 'clean' };
        const found = /^stream: (.+) FOUND$/.exec(reply);
        if (found) return { result: 'infected', signature: found[1] };
        return { result: 'error', detail: reply || 'empty reply from clamd' };
      } catch (e) {
        return { result: 'error', detail: e instanceof Error ? e.message : String(e) };
      }
    },
  };
}
