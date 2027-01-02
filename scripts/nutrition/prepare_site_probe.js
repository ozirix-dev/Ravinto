#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const PROBE_DIRECTORY = path.join(ROOT, 'tmp', 'nutrition', 'publication-probe');
const MARKER = 'RAVINTO_R1_PUBLICATION_PROBE_2027_01_02';

fs.mkdirSync(PROBE_DIRECTORY, { recursive: true });
fs.writeFileSync(path.join(PROBE_DIRECTORY, 'marker.txt'), `${MARKER}\n`, 'utf8');
console.log(`Prepared ${MARKER}.`);
