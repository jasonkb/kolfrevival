// Bundle Kolf into a single self-contained HTML page: dist/kolf.html
// (also used as the claude.ai Artifact source).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as esbuild from 'esbuild';
import { INTRO_SIGN } from '../personal/contact.mjs';
import { favicon } from '../personal/favicon.mjs';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
execFileSync('node', [path.join(root, 'tools/gen-assets.mjs')], { stdio: 'inherit' });
const res = await esbuild.build({
	entryPoints: [path.join(root, 'src/app/main.js')],
	bundle: true, format: 'iife', minify: true, write: false, target: ['es2020'], legalComments: 'none',
});
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(path.join(root, 'src/app/style.css'), 'utf8');
const html = `<title>Kolf</title>
<style>${css}</style>
<!--
  Kolf 1.1.1 (KDE 3.5) — browser edition.
  (c) 2002-2005 Jason Katz-Brown and the Kolf authors. GNU GPL v2 or later.
  Original courses, graphics and sounds from KDE 3.5 kdegames; Crystal SVG icons (LGPL).
  Source: kolfrevival (faithful JavaScript port of kdegames/kolf).
-->
<div id="kolf"></div>
<script>${js}</script>
`;
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/kolf.html'), html);
const full = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>${html}</body></html>`;
fs.writeFileSync(path.join(root, 'dist/index.html'), full);
console.log('dist/kolf.html', (html.length / 1024).toFixed(0) + ' KiB');

// kolf.golf: the same game, with online features from our own Worker (worker/index.js)
const site = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="description" content="Kolf, the miniature golf game from KDE, back in your browser: the original courses, a course editor, and online play with friends.">
<meta property="og:title" content="Kolf">
<meta property="og:description" content="The miniature golf game from KDE, back in your browser. Play the original courses, build your own, and play online with friends.">
<meta name="theme-color" content="#2a5d9f">
<script>window.KOLF_SITE = 1;</script>
</head><body>${html}</body></html>`;
fs.mkdirSync(path.join(root, 'dist-site'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist-site/index.html'), site);
console.log('dist-site/index.html', (site.length / 1024).toFixed(0) + ' KiB');

// katz-brown.com: the same Kolf (and the same Worker), opening on Jason
// Katz-Brown's own course (personal/), with a link to his résumé
execFileSync('node', [path.join(root, 'personal/course.mjs')], { stdio: 'inherit' });
const personal = {
	course: fs.readFileSync(path.join(root, 'personal/katz-brown.kolf'), 'utf8'),
	resume: 'https://people.csail.mit.edu/jasonkb/',
	introSign: INTRO_SIGN,
	favicon: favicon(),
};
const personalPage = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="description" content="Jason Katz-Brown: Alaska, skating, engineering and analytics, righteous fights in politics, and Scrabble, as a miniature golf course in Kolf.">
<link rel="icon" href="${personal.favicon}">
<meta property="og:title" content="Jason Katz-Brown">
<meta property="og:description" content="A minigolf course through my life: Alaska, skating, engineering and analytics, righteous fights, and Scrabble.">
<meta name="theme-color" content="#2a5d9f">
<script>window.KOLF_SITE = 1; window.KOLF_PERSONAL = ${JSON.stringify(personal).replace(/</g, '\\u003c')};</script>
</head><body>${html}</body></html>`;
fs.mkdirSync(path.join(root, 'dist-site/katz-brown'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist-site/katz-brown/index.html'), personalPage);
console.log('dist-site/katz-brown/index.html', (personalPage.length / 1024).toFixed(0) + ' KiB');
