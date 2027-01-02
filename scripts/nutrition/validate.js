#!/usr/bin/env node
'use strict';

const {
  ReferenceError,
  buildReport,
  parseArguments,
  usageText,
  validateReport,
} = require('./reference');

function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
    if (options.help) {
      console.log(usageText().replace('compare.js', 'validate.js'));
      return;
    }
    const report = buildReport(options);
    validateReport(report, options.outputPath);
    console.log(
      `Validated manifest.json, changes.jsonl, and summary.md for ${report.sourceRevision ?? 'unversioned inputs'}.`,
    );
    console.log(`Analysis SHA-256: ${report.analysisSha256}`);
  } catch (error) {
    if (error instanceof ReferenceError) {
      console.error(`R1 validation stopped: ${error.message}`);
      process.exitCode = 2;
      return;
    }
    throw error;
  }
}

main();
