import { readFileSync, writeFileSync } from 'node:fs';
import { readSchema } from '../../src/core/dax.js';
import { writeSchema } from '../../src/core/dax-write.js';

const [input, output] = process.argv.slice(2);
const bytes = readFileSync(input);
const items = readSchema(bytes);
if (items.length !== 5) throw new Error(`Expected 5 expressions, found ${items.length}`);
if (!/"expression": \[/.test(bytes.toString('utf8'))) throw new Error('No multi-line expression to cover');
writeFileSync(output, writeSchema(bytes, items.map(({ path, expression }) => ({ path, expression: `${expression} + 0` }))));
console.log(`edited ${items.length} expressions`);
