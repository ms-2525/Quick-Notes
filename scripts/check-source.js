const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const sourceRoots = ['main.js', 'preload.js', 'src', 'test', 'scripts'];
const ignored = new Set(['app.bundle.js', 'tiptap-editor.bundle.js']);

function collect(target) {
    const absolute = path.join(root, target);
    const stats = fs.statSync(absolute);
    if (stats.isFile()) return absolute.endsWith('.js') && !ignored.has(path.basename(absolute))
        ? [absolute]
        : [];
    return fs.readdirSync(absolute, { withFileTypes: true }).flatMap(entry => {
        const child = path.join(target, entry.name);
        return entry.isDirectory() ? collect(child) : collect(child);
    });
}

const files = sourceRoots.flatMap(collect);
for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status || 1);
}
console.log(`Syntax checked ${files.length} maintained JavaScript files.`);
