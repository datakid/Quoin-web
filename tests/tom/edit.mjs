import { readFileSync, writeFileSync } from 'node:fs';
import { readSchema } from '../../src/core/dax.js';
import { writeSchema } from '../../src/core/dax-write.js';

const [input, output, form] = process.argv.slice(2);
const bytes = readFileSync(input);
const items = readSchema(bytes);
if (items.length !== 5) throw new Error(`Expected 5 expressions, found ${items.length}`);
if (/"expression": \[/.test(bytes.toString('utf8')) !== (form === 'split')) throw new Error(`The model is not in the ${form} form`);
writeFileSync(output, writeSchema(bytes, items.map(({ path, expression }) => ({ path, expression: `${expression} + 0` }))));
console.log(`edited ${items.length} expressions`);
