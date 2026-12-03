'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

function findHtmlFiles(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) return findHtmlFiles(fullPath);
        return entry.isFile() && entry.name.endsWith('.html') ? [fullPath] : [];
    });
}

test('retired ambient assets are deleted', () => {
    assert.equal(fs.existsSync(path.join(PUBLIC_DIR, 'ambient-3d.js')), false);
    assert.equal(fs.existsSync(path.join(PUBLIC_DIR, 'ambient-3d.css')), false);
});

test('public HTML pages do not load or reference the ambient canvas', () => {
    const htmlFiles = findHtmlFiles(PUBLIC_DIR);
    assert.ok(htmlFiles.length > 0, 'Expected public HTML pages to be present');

    for (const filePath of htmlFiles) {
        const content = fs.readFileSync(filePath, 'utf8');
        assert.doesNotMatch(
            content,
            /ambient-3d\\.(?:js|css)|starry-ambient/,
            path.relative(PUBLIC_DIR, filePath) + ' still references the retired visual layer'
        );
    }
});

test('the homepage and dashboard use the shared Starry design system', () => {
    const homepage = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
    const dashboard = fs.readFileSync(path.join(PUBLIC_DIR, 'dashboard.html'), 'utf8');
    const music = fs.readFileSync(path.join(PUBLIC_DIR, 'music.html'), 'utf8');

    for (const [name, content] of [['homepage', homepage], ['dashboard', dashboard], ['music page', music]]) {
        assert.match(content, /starry-design\\.css/, name + ' must load the shared design system');
    }
});

test('legacy landing and workspace styles contain no animated holographic grid or canvas hooks', () => {
    const landingCss = fs.readFileSync(path.join(PUBLIC_DIR, 'landing.css'), 'utf8');
    const workspaceCss = fs.readFileSync(path.join(PUBLIC_DIR, 'workspace.css'), 'utf8');

    for (const [name, content] of [['landing.css', landingCss], ['workspace.css', workspaceCss]]) {
        assert.doesNotMatch(content, /#starry-ambient|jarvis-grid/i, name + ' retains obsolete ambient styles');
    }
});
