// Saves the CV as a PDF on this machine: `npm run cv:pdf`.
// The published /cv page is view-only and doesn't print; the dev server's copy does.
// The PDF is git-ignored so it never reaches the public repo or the site.
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { dev } from 'astro';

const chrome = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((p) => p && existsSync(p));
if (!chrome) throw new Error('Google Chrome not found; set CHROME_PATH to its executable.');

const out = resolve('Emmanuel-Esplin-CV.pdf');
const profile = mkdtempSync(join(tmpdir(), 'cv-pdf-'));
const server = await dev({ logLevel: 'error', devToolbar: { enabled: false }, server: { host: '127.0.0.1', port: 4387 } });
try {
  const url = `http://127.0.0.1:${server.address.port}/cv`;
  // Fail here rather than save a PDF of an error page.
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  // Async, because the dev server in this same process has to answer Chrome.
  await promisify(execFile)(
    chrome,
    ['--headless=new', `--user-data-dir=${profile}`, '--no-pdf-header-footer', '--virtual-time-budget=5000', `--print-to-pdf=${out}`, url],
    { timeout: 60_000 },
  );
  console.log(`Saved ${out}`);
} finally {
  await server.stop();
  rmSync(profile, { recursive: true, force: true });
}
process.exit(0);
