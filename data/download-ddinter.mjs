/* global console, fetch, process */
import { existsSync, mkdirSync, createWriteStream } from 'fs';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(__dirname, '.cache', 'ddinter');

const CODES = ['A', 'B', 'D', 'H', 'L', 'P', 'R', 'V'];

async function downloadAll() {
  if (!existsSync(CACHE_DIR)) {
    mkdirSync(CACHE_DIR, { recursive: true });
  }

  for (const code of CODES) {
    const dest = path.join(CACHE_DIR, `ddinter_downloads_code_${code}.csv`);
    if (existsSync(dest)) {
      console.log(`[skip] Code ${code} already downloaded`);
      continue;
    }
    const url = `https://ddinter2.scbdd.com/static/media/download/ddinter_downloads_code_${code}.csv`;
    console.log(`Downloading ${url}...`);
    const res = await fetch(url, {
      headers: { 'User-Agent': 'MentionedHealth/1.0 (Voice Health Companion)' }
    });
    if (!res.ok) {
      throw new Error(`Failed to download ${url}: ${res.status} ${res.statusText}`);
    }
    const fileStream = createWriteStream(dest);
    await pipeline(Readable.fromWeb(res.body), fileStream);
    console.log(`Saved ${dest}`);
  }
  console.log('All DDInter CSVs downloaded successfully.');
}

downloadAll().catch(err => {
  console.error(err);
  process.exit(1);
});
