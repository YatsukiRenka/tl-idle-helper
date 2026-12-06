// CLI self-update. npm, the bare tl.mjs and the executables all run the same tl.mjs bundle, so an update is that
// bundle of a newer `cli-v*` GitHub release, checked against the release's SHA256SUMS and kept in <home>/updates.
// Every start hands over to the newest kept bundle; the TUI hands over in the same process after a download.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const RELEASES_URL = 'https://api.github.com/repos/YatsukiRenka/tl-idle-helper/releases?per_page=30';
export const UPDATE_RESTART = 'update-restart';
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const CHECK_TIMEOUT_MS = 15000, DOWNLOAD_TIMEOUT_MS = 180000;
const HEADERS = { 'user-agent': 'tl-idle-helper-cli' };
const BUNDLE_NAME = /^tl-(\d+\.\d+\.\d+)\.mjs$/;
const RELEASE_TAG = /^cli-v(\d+\.\d+\.\d+)$/;

export function compareVersions(left, right) {
  const a = String(left).split('.').map(Number), b = String(right).split('.').map(Number);
  for (let index = 0; index < 3; index++) {
    const difference = (a[index] || 0) - (b[index] || 0);
    if (difference) return difference;
  }
  return 0;
}

export function updatesDirectory(home) {
  return path.join(home, 'updates');
}

function releaseNotes(body) {
  return String(body || '').replace(/\r\n/g, '\n').split(/\n## 下载/)[0].trim();
}

// The newest CLI release above `currentVersion`, or null.
export async function latestRelease(currentVersion, { fetch = globalThis.fetch } = {}) {
  const response = await fetch(RELEASES_URL, {
    headers: { ...HEADERS, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`检查更新失败：HTTP ${response.status}`);
  const releases = await response.json();
  let best = null;
  for (const release of Array.isArray(releases) ? releases : []) {
    const version = RELEASE_TAG.exec(release?.tag_name || '')?.[1];
    if (!version || release.draft || release.prerelease) continue;
    const asset = (name) => release.assets?.find((entry) => entry?.name === name)?.browser_download_url;
    if (!asset('tl.mjs') || !asset('SHA256SUMS')) continue;
    if (best && compareVersions(version, best.version) <= 0) continue;
    best = { version, notes: releaseNotes(release.body), bundleUrl: asset('tl.mjs'), sumsUrl: asset('SHA256SUMS') };
  }
  return best && compareVersions(best.version, currentVersion) > 0 ? best : null;
}

// A bundle counts only when it exports `main` and the version its file name promises.
export async function loadBundle(file, version) {
  const module = await import(pathToFileURL(file).href);
  if (typeof module.main !== 'function' || module.version !== version) throw new Error('文件不是 CLI ' + version);
  return module;
}

async function keptBundles(home) {
  let names;
  try {
    names = await readdir(updatesDirectory(home));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return names.flatMap((name) => {
    const version = BUNDLE_NAME.exec(name)?.[1];
    return version ? [{ version, file: path.join(updatesDirectory(home), name) }] : [];
  }).sort((left, right) => compareVersions(right.version, left.version));
}

async function removeBundles(bundles) {
  for (const bundle of bundles) await rm(bundle.file, { force: true });
}

export async function downloadUpdate(home, release, { fetch = globalThis.fetch, load = loadBundle } = {}) {
  const get = async (url) => {
    const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`下载更新失败：HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  };
  const sums = (await get(release.sumsUrl)).toString('utf8').split(/\r?\n/);
  const expected = sums.map((line) => /^([0-9a-f]{64}) [ *]?(\S+)$/i.exec(line.trim()))
    .find((match) => match?.[2] === 'tl.mjs')?.[1].toLowerCase();
  if (!expected) throw new Error('下载更新失败：校验文件里没有 tl.mjs');
  const bytes = await get(release.bundleUrl);
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('下载更新失败：文件校验不一致');
  const directory = updatesDirectory(home);
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `tl-${release.version}.mjs`);
  const staging = path.join(directory, `.tl-${randomUUID()}.mjs`);
  try {
    await writeFile(staging, bytes);
    await rename(staging, file);
  } finally {
    await rm(staging, { force: true });
  }
  try {
    await load(file, release.version);
  } catch (error) {
    await rm(file, { force: true });
    throw new Error(`新版本无法加载：${error.message}`);
  }
  await removeBundles((await keptBundles(home)).filter((bundle) => compareVersions(bundle.version, release.version) < 0));
  return file;
}

// The newest kept bundle above `currentVersion`, loaded; kept bundles below it are removed (one of the same version
// may be the running bundle itself). A bundle that does not load is renamed to *.bad and null comes back, so this
// version runs on.
export async function newerBundle(home, currentVersion, { load = loadBundle, onError = () => {} } = {}) {
  const bundles = await keptBundles(home);
  await removeBundles(bundles.filter((bundle) => compareVersions(bundle.version, currentVersion) < 0));
  const next = bundles.find((bundle) => compareVersions(bundle.version, currentVersion) > 0);
  if (!next) return null;
  try {
    return await load(next.file, next.version);
  } catch (error) {
    await rename(next.file, `${next.file}.bad`).catch(() => rm(next.file, { force: true }));
    onError(`CLI ${next.version} 无法加载，继续使用 ${currentVersion}：${error.message}`);
    return null;
  }
}

export function createUpdater(home, currentVersion, { fetch = globalThis.fetch } = {}) {
  return {
    currentVersion,
    check: () => latestRelease(currentVersion, { fetch }),
    download: (release) => downloadUpdate(home, release, { fetch }),
  };
}
