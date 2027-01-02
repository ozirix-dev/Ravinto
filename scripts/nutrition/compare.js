#!/usr/bin/env node
'use strict';

const {
  ReferenceError,
  buildReport,
  parseArguments,
  usageText,
  writeReport,
} = require('./reference');

function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
    if (options.help) {
      console.log(usageText());
      return;
    }
    const report = buildReport(options);
    writeReport(
      report,
      options.outputPath,
      [
        options.pilotPath,
        options.historyPath,
        options.referencePath,
        options.prioritiesPath,
        ...options.casePaths,
      ].filter(Boolean),
    );
    console.log(`Wrote ${Object.keys(report.outputs).length} deterministic R1 report files.`);
    console.log(`Status: ${report.status}`);
    console.log(`Analysis SHA-256: ${report.analysisSha256}`);
  } catch (error) {
    if (error instanceof ReferenceError) {
      console.error(`R1 comparison stopped: ${error.message}`);
      console.error(usageText());
      process.exitCode = 2;
      return;
    }
    throw error;
  }
}

main();
