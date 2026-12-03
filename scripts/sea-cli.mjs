#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { access, chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const distDirectory = path.join(projectRoot, 'dist');
const bundlePath = path.join(distDirectory, 'tl.mjs');
const resourceName = 'NODE_SEA_BLOB';
const sentinelFuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const platformTargets = {
  win32: { x64: 'tl-win32-x64.exe' },
  linux: { x64: 'tl-linux-x64', arm64: 'tl-linux-arm64' },
  darwin: { x64: 'tl-darwin-x64', arm64: 'tl-darwin-arm64' },
};

const outputName = platformTargets[process.platform]?.[process.arch];
if (!outputName) {
  throw new Error(`Unsupported SEA target: ${process.platform}-${process.arch}`);
}

const nodeMajorVersion = Number.parseInt(process.versions.node.split('.')[0], 10);
if (nodeMajorVersion < 22) {
  throw new Error(`Node SEA build requires Node.js 22 or later, found ${process.versions.node}`);
}

const { inject } = createRequire(import.meta.url)('postject');
await mkdir(distDirectory, { recursive: true });
await access(bundlePath);

const stagingDirectory = await mkdtemp(path.join(distDirectory, '.sea-'));
const bootstrapPath = path.join(stagingDirectory, 'sea-bootstrap.cjs');
const blobPath = path.join(stagingDirectory, 'sea-prep.blob');
const configPath = path.join(stagingDirectory, 'sea-config.json');
const stagedExecutablePath = path.join(stagingDirectory, outputName);
const executablePath = path.join(distDirectory, outputName);

try {
  await writeFile(bootstrapPath, `
const { getAsset } = require('node:sea');

async function start() {
  const bundle = getAsset('tl.mjs', 'utf8');
  const bundleUrl = 'data:text/javascript;base64,' + Buffer.from(bundle, 'utf8').toString('base64');
  const cli = await import(bundleUrl);
  if (typeof cli.main !== 'function') {
    throw new TypeError('SEA bundle must export main(args)');
  }
  const exitCode = await cli.main(process.argv.slice(2));
  if (Number.isInteger(exitCode)) process.exitCode = exitCode;
}

start().catch((error) => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});
`, 'utf8');

  await writeFile(configPath, JSON.stringify({
    main: bootstrapPath,
    output: blobPath,
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
    assets: { 'tl.mjs': bundlePath },
  }, null, 2), 'utf8');

  run(process.execPath, ['--experimental-sea-config', configPath]);
  await copyFile(process.execPath, stagedExecutablePath);
  if (process.platform !== 'win32') await chmod(stagedExecutablePath, 0o755);

  if (process.platform === 'darwin') {
    run('codesign', ['--remove-signature', stagedExecutablePath]);
  } else if (process.platform === 'win32') {
    removeWindowsSignatureIfAvailable(stagedExecutablePath);
  }

  const blob = await readFile(blobPath);
  await inject(stagedExecutablePath, resourceName, blob, {
    sentinelFuse,
    machoSegmentName: 'NODE_SEA',
  });

  if (process.platform === 'darwin') {
    run('codesign', ['--sign', '-', stagedExecutablePath]);
  }

  await rename(stagedExecutablePath, executablePath);
  console.log(`Built ${path.relative(projectRoot, executablePath)}`);
} finally {
  await rm(stagingDirectory, { recursive: true, force: true });
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    stdio: 'inherit',
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    const signal = result.signal ? `, signal ${result.signal}` : '';
    throw new Error(`${command} exited with status ${result.status}${signal}`);
  }
}

function removeWindowsSignatureIfAvailable(targetPath) {
  const result = spawnSync('signtool.exe', ['remove', '/s', targetPath], {
    cwd: projectRoot,
    stdio: 'ignore',
  });

  if (result.error?.code === 'ENOENT') {
    console.warn('signtool.exe was not found. Skipping optional Windows signature removal.');
  } else if (result.error || result.status !== 0) {
    console.warn('signtool could not remove a Windows signature. Continuing because signature removal is optional on Windows.');
  }
}
