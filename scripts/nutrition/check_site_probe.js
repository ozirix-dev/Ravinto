#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const SITE_ROOT = path.join(ROOT, '_site');
const MARKER_PATH = path.join(ROOT, 'tmp', 'nutrition', 'publication-probe', 'marker.txt');
const BLOCKED_ROOTS = [
  path.join(SITE_ROOT, 'tmp', 'nutrition'),
  path.join(SITE_ROOT, 'scripts', 'nutrition'),
  path.join(SITE_ROOT, 'tests', 'nutrition'),
];

function filesBelow(directoryPath) {
  const files = [];
  for (const entry of fs.readdirSync(directoryPath, { withFileTypes: true })) {
    const current = path.join(directoryPath, entry.name);
    if (entry.isDirectory()) files.push(...filesBelow(current));
    else if (entry.isFile()) files.push(current);
  }
  return files;
}

function checkPublicationExclusion(root = ROOT) {
  const siteRoot = path.join(root, '_site');
  const markerPath = path.join(root, 'tmp', 'nutrition', 'publication-probe', 'marker.txt');
  const marker = fs.readFileSync(markerPath, 'utf8').trim();
  if (!marker) throw new Error('Publication probe marker is empty');
  for (const relative of ['tmp/nutrition', 'scripts/nutrition', 'tests/nutrition']) {
    const blocked = path.join(siteRoot, relative);
    if (fs.existsSync(blocked)) {
      throw new Error(`Nutrition-private path leaked into _site: ${blocked}`);
    }
  }
  for (const file of filesBelow(siteRoot)) {
    if (fs.readFileSync(file).includes(Buffer.from(marker))) {
      throw new Error(`Nutrition publication probe leaked into ${file}`);
    }
  }
  return { marker, checkedFiles: filesBelow(siteRoot).length };
}

if (require.main === module) {
  const result = checkPublicationExclusion();
  console.log(`Checked ${result.checkedFiles} built files for ${result.marker}; no leak found.`);
  fs.unlinkSync(MARKER_PATH);
}

module.exports = {
  checkPublicationExclusion,
};
