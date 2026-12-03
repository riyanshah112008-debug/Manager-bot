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
            /ambient-3d\.(?:js|css)|starry-ambient/,
            path.relative(PUBLIC_DIR, filePath) + ' still references the retired visual layer'
        );
    }
});

test('the homepage and dashboard use the shared Starry design system', () => {
    const homepage = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
    const dashboard = fs.readFileSync(path.join(PUBLIC_DIR, 'dashboard.html'), 'utf8');
    const music = fs.readFileSync(path.join(PUBLIC_DIR, 'music.html'), 'utf8');

    for (const [name, content] of [['homepage', homepage], ['dashboard', dashboard], ['music page', music]]) {
        assert.match(content, /starry-design\.css/, name + ' must load the shared design system');
    }
});

test('dashboard runtime uses an accessible mobile navigation drawer and never injects the retired canvas', () => {
    const workspace = fs.readFileSync(path.join(PUBLIC_DIR, 'workspace.js'), 'utf8');
    const design = fs.readFileSync(path.join(PUBLIC_DIR, 'starry-design.css'), 'utf8');

    assert.doesNotMatch(workspace, /<canvas id="starry-ambient"/, 'dashboard runtime must not inject the retired ambient canvas');
    assert.match(workspace, /id="sidebarToggle"/, 'dashboard shell must expose a mobile navigation toggle');
    assert.match(workspace, /id="sidebarBackdrop"/, 'dashboard shell must expose a dismissible navigation backdrop');
    assert.match(workspace, /setSidebarOpen/, 'dashboard shell must wire drawer open and close behavior');
    assert.match(design, /\.sidebar\.is-open/, 'shared design system must style the open mobile drawer');
    assert.match(design, /sidebar-backdrop/, 'shared design system must style the drawer backdrop');
});

test('phone database uses the shared Starry design system', () => {
    const phoneDatabase = fs.readFileSync(path.join(PUBLIC_DIR, 'phone-database.html'), 'utf8');
    assert.match(phoneDatabase, /starry-design\\.css/, 'phone database must load the shared design system');
    assert.match(phoneDatabase, /--accent|var\\(--accent\\)/, 'phone database controls must use the shared accent tokens');
});

test('legacy landing and workspace styles contain no animated holographic grid or canvas hooks', () => {
    const landingCss = fs.readFileSync(path.join(PUBLIC_DIR, 'landing.css'), 'utf8');
    const workspaceCss = fs.readFileSync(path.join(PUBLIC_DIR, 'workspace.css'), 'utf8');

    for (const [name, content] of [['landing.css', landingCss], ['workspace.css', workspaceCss]]) {
        assert.doesNotMatch(content, /#starry-ambient|jarvis-grid/i, name + ' retains obsolete ambient styles');
    }
});
