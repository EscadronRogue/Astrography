/**
 * @file Quick checks of the files themselves: syntax, imports, unused files, ids and vendored libraries.
 * What the code does is tested in `tests/`, and the page in a real browser by `browserSmoke.mjs`.
 */
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const failures = [];
const show = path => relative(root, path);
const read = path => readFileSync(path, 'utf8');

function walk(directory) {
  return readdirSync(directory).flatMap(entry => {
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const sourceFiles = walk(join(root, 'src')).filter(file => file.endsWith('.js'));
const nodeFiles = [...walk(join(root, 'scripts')), ...walk(join(root, 'tests'))].filter(file => file.endsWith('.mjs'));
const styleFiles = walk(join(root, 'styles'));
const cssFiles = styleFiles.filter(file => file.endsWith('.css'));
const html = read(join(root, 'index.html'));

/** Every line of a file that matches, except comments. */
function forbid(files, pattern, message) {
  files.forEach(file => read(file).split('\n').forEach((line, index) => {
    if (!/^\s*(\*|\/\/|\/\*)/.test(line) && pattern.test(line)) {
      failures.push(`${show(file)}:${index + 1}: ${message}`);
    }
  }));
}

async function checkSyntax() {
  const files = [...sourceFiles, ...nodeFiles];
  const run = promisify(execFile);
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let file = files.pop(); file; file = files.pop()) {
      await run(process.execPath, ['--check', file]).catch(error => failures.push(`${show(file)}: ${error.stderr}`));
    }
  }));
}

function getImports(file) {
  const text = read(file);
  const patterns = [
    /(?:import|export)\s+(?:[^'"]+\s+from\s+)?['"]([^'"]+)['"]/g,
    /import\(\s*['"]([^'"]+)['"]\s*\)/g,
    /new\s+URL\(\s*['"]([^'"]+\.js)['"]\s*,\s*import\.meta\.url\s*\)/g
  ];
  return patterns.flatMap(pattern => [...text.matchAll(pattern)])
    .map(match => match[1])
    .filter(path => path.startsWith('.'))
    .map(path => resolve(dirname(file), path));
}

function checkImports() {
  [...sourceFiles, ...nodeFiles].forEach(file => getImports(file).forEach(path => {
    if (!existsSync(path)) failures.push(`${show(file)}: imports ${show(path)}, which does not exist`);
  }));

  // Names that are imported although the other module does not export them. The page would not start.
  const isExported = (text, name) => (
    new RegExp(`^export (?:async )?(?:function\\*?|const|let|class) ${name}\\b`, 'm').test(text) || new RegExp(`^export \\{[^}]*\\b${name}\\b`, 'm').test(text) || /^export \*/m.test(text)
  );
  [...sourceFiles, ...nodeFiles].forEach(file => {
    [...read(file).matchAll(/import\s*\{([^}]+)\}\s*from\s*'(\.[^']+\.m?js)'/g)].forEach(([, names, path]) => {
      const target = resolve(dirname(file), path);
      if (!existsSync(target) || show(target).includes('vendor')) return;
      names.split(',').map(name => name.trim().split(/\s+as\s+/)[0]).filter(Boolean)
        .filter(name => !isExported(read(target), name))
        .forEach(name => failures.push(`${show(file)}: imports ${name}, which ${show(target)} does not export`));
    });
  });

  const used = new Set();
  const visit = file => {
    if (used.has(file) || !existsSync(file)) return;
    used.add(file);
    if (file.endsWith('.js') && file.startsWith(join(root, 'src'))) getImports(file).forEach(visit);
  };
  visit(join(root, 'src', 'main.js'));
  sourceFiles.filter(file => !used.has(file)).forEach(file => failures.push(`${show(file)}: is not used by the page`));

  // Exported names that nothing imports, neither the app nor a test.
  const texts = new Map([...sourceFiles, ...nodeFiles].map(file => [file, read(file)]));
  sourceFiles.filter(file => !show(file).startsWith(join('src', 'vendor'))).forEach(file => {
    [...texts.get(file).matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)].forEach(([, name]) => {
      const uses = [...texts].reduce((sum, [, text]) => sum + (text.match(new RegExp(`\\b${name}\\b`, 'g'))?.length ?? 0), 0);
      if (uses < 2) failures.push(`${show(file)}: ${name} is not used`);
    });
  });
}

function checkStyles() {
  const text = [html, ...cssFiles.map(read)].join('\n');
  cssFiles.forEach(file => {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    if (css.split('{').length !== css.split('}').length) failures.push(`${show(file)}: braces do not match`);
    [...css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map(match => match[1]).filter(url => !/^(data:|#)/.test(url)).forEach(url => {
      if (!existsSync(resolve(dirname(file), url))) failures.push(`${show(file)}: ${url} does not exist`);
    });
  });
  styleFiles.filter(file => ['.css', '.woff2'].includes(extname(file)) && !text.includes(basename(file)))
    .forEach(file => failures.push(`${show(file)}: is not used`));
}

function checkHtml() {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  ids.filter((id, index) => ids.indexOf(id) !== index).forEach(id => failures.push(`index.html: the id ${id} is there twice`));

  [...html.matchAll(/\s(?:for|aria-controls|data-needs)="([^"]+)"/g)].map(match => match[1]).forEach(id => {
    if (!ids.includes(id)) failures.push(`index.html: refers to ${id}, which does not exist`);
  });
  const created = sourceFiles.map(read).join('\n');
  // Settings are listed by id, and amounts consist of a slider and a number.
  const settings = read(join(root, 'src/features/filters/state/settings.js'));
  const isSetting = id => settings.includes(`'${id.replace(/-(slider|number)$/, '')}'`) || settings.includes(`'${id.replace(/-reading$/, '')}'`);
  sourceFiles.forEach(file => {
    [...read(file).matchAll(/getElementById\('([^']+)'\)/g)].map(match => match[1]).forEach(id => {
      if (!ids.includes(id) && !isSetting(id) && !created.includes(`.id = '${id}'`)) failures.push(`${show(file)}: #${id} does not exist`);
    });
  });

  [...html.matchAll(/\s(?:href|src)="([^"#]+)"/g)].map(match => match[1]).forEach(path => {
    if (/^(https?:)?\/\//.test(path)) {
      if (/<(?:script|link)[^>]*$/.test(html.slice(0, html.indexOf(`"${path}"`)))) failures.push(`index.html: loads ${path} from another site`);
    } else if (!existsSync(join(root, path))) failures.push(`index.html: ${path} does not exist`);
  });
  if (html.includes('node_modules')) failures.push('index.html: node_modules is not published');
}

function checkConventions() {
  const app = sourceFiles.filter(file => !show(file).startsWith(join('src', 'vendor')));
  const except = name => app.filter(file => basename(file) !== name);
  forbid(app, /\bconsole\.|\balert\(/, 'use logger.js or userNotifications.js');
  forbid(except('storageUtils.js'), /\b(local|session)Storage\b/, 'use storageUtils.js, storage can be blocked');
  forbid(except('renderScheduler.js'), /\b(request|cancel)AnimationFrame\(/, 'use renderScheduler.js');
  forbid(app, /https?:\/\/[^'"]*\.(js|css|woff2?)\b/, 'the app must not depend on other sites');
}

function checkLibraries() {
  const { dependencies } = JSON.parse(read(join(root, 'package.json')));
  Object.entries(dependencies).forEach(([name, version]) => {
    if (!/^\d/.test(version)) failures.push(`package.json: ${name} needs an exact version, because its files are copied to vendor/`);
    if (!existsSync(join(root, 'vendor', name))) failures.push(`vendor/${name}: is missing, run npm run vendor:sync`);
  });
}

await checkSyntax();
checkImports();
checkStyles();
checkHtml();
checkConventions();
checkLibraries();

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log(`Checked ${sourceFiles.length} modules, ${cssFiles.length} style sheets and index.html.`);
