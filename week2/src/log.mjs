import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.LOG_DIR || path.join(process.cwd(), 'logs');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `run-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);

export function log(kind, data) {
  const line = JSON.stringify({ t: new Date().toISOString(), kind, ...data });
  fs.appendFileSync(file, line + '\n');
  if (process.env.QUIET !== '1') {
    const short = line.length > 400 ? line.slice(0, 400) + '…' : line;
    console.log(short);
  }
}
export const logFile = file;
export const logDir = dir;
