import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const rootPath = fileURLToPath(root);
const dist = new URL('dist/', root);
const license = await readFile(new URL('LICENSE', root), 'utf8');
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const licenseBanner = [
  '/*!',
  ' * Source: https://github.com/YatsukiRenka/tl-idle-helper',
  ...license.trimEnd().split(/\r?\n/).map((line) => line ? ` * ${line}` : ' *'),
  ' */',
].join('\n');

// esbuild's CommonJS modules still need require for Node built-ins in both ESM files.
const requireBanner = `import { createRequire, isBuiltin } from 'node:module';
const requireBuiltin = createRequire(process.execPath);
function require(specifier) {
  if (!isBuiltin(specifier)) throw new Error('Unexpected external module: ' + specifier);
  return requireBuiltin(specifier);
}`;

// Ink's development-only paths use an optional package and filesystem metadata.
const inkProduction = {
  name: 'ink-production',
  setup(builder) {
    builder.onLoad({ filter: /[/\\]ink[/\\]build[/\\]reconciler\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const contents = source.replaceAll("process.env['DEV'] === 'true'", 'false');
      return { contents, loader: 'js', resolveDir: dirname(path) };
    });
  },
};

async function bundle(entryPoint, define, banner, plugins = []) {
  const { metafile, outputFiles } = await build({
    absWorkingDir: rootPath,
    entryPoints: [entryPoint],
    target: 'node22',
    platform: 'node',
    format: 'esm',
    bundle: true,
    minifySyntax: true,
    write: false,
    metafile: true,
    banner: { js: banner },
    define: {
      // ws uses its bundled implementation without optional native add-ons.
      'process.env.WS_NO_BUFFER_UTIL': 'true',
      'process.env.WS_NO_UTF_8_VALIDATE': 'true',
      ...define,
    },
    plugins,
  });

  for (const output of Object.values(metafile.outputs)) {
    for (const dependency of output.imports) {
      if (dependency.external && !isBuiltin(dependency.path)) {
        throw new Error(`${entryPoint} has an external dependency: ${dependency.path}`);
      }
    }
  }
  if (outputFiles.length !== 1) throw new Error(`${entryPoint} must bundle to one file`);
  return { code: outputFiles[0].text, inputs: Object.keys(metafile.inputs) };
}

async function dependencyNotices(inputs) {
  const directories = new Set(inputs.flatMap((input) =>
    input.replaceAll('\\', '/').match(/^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/)?.[0] ?? []));
  const notices = [];
  for (const directory of [...directories].sort()) {
    const path = resolve(rootPath, directory);
    const name = basename(path);
    const files = (await readdir(path)).filter((file) => /^(?:licen[cs]e|notice|copying)(?:[.-]|$)/i.test(file));
    for (const file of files.sort()) {
      notices.push(`${directory}/${file}\n${(await readFile(join(path, file), 'utf8')).trim()}`);
    }
    if (!files.length && name === 'yoga-layout') {
      // Yoga 3.2.1's npm tarball omits the upstream MIT license file.
      const yogaLicense = license.replace(/(?:^Copyright[^\n]*\n)+/m, 'Copyright (c) Facebook, Inc. and its affiliates.\n');
      notices.push(`${directory}\n${yogaLicense.trim()}`);
    }
  }
  return `\n/*! Bundled dependency notices\n${notices.join('\n\n').replaceAll('*/', '* /')}\n*/\n`;
}

const worker = await bundle('src/node/worker.mjs', {}, requireBanner);
const workerUrl = `data:text/javascript;base64,${Buffer.from(worker.code).toString('base64')}`;

const cli = await bundle('src/cli/main.mjs', {
  __TL_CLI_VERSION__: JSON.stringify(version),
  __TL_CLI_WORKER_URL__: JSON.stringify(workerUrl),
  'process.env.NODE_ENV': '"production"',
}, `${licenseBanner}\n${requireBanner}`, [inkProduction]);

const notices = await dependencyNotices([...worker.inputs, ...cli.inputs]);
await mkdir(dist, { recursive: true });
const stagingFile = new URL(`.tl-${randomUUID()}.mjs`, dist);
try {
  await writeFile(stagingFile, cli.code + notices, { mode: 0o755 });
  await rename(stagingFile, new URL('tl.mjs', dist));
} finally {
  await rm(stagingFile, { force: true });
}
