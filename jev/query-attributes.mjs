// query-attributes: reads the first `Attributes: name=value; ...` line of a text into typed state attributes.
import { NAME, valueOf } from './jev-request.mjs';

const ANSWER_NAME = /model|tier|effort|difficulty/;
const ANSWER_VALUE = ['haiku', 'sonnet', 'opus', 'fable'];
const MAX = 8;

// dropped entries carry the name and the reason only, never the value
export function parseAttributes(text) {
  const attributes = {};
  const dropped = [];
  const line = typeof text === 'string' ? /^Attributes:(.*)$/m.exec(text) : null;
  for (const piece of line ? line[1].split(';') : []) {
    const item = piece.trim();
    if (!item) continue;
    const eq = item.indexOf('=');
    const name = eq < 0 ? item : item.slice(0, eq).trim();
    if (eq < 0 || !NAME.test(name)) { dropped.push({ name: null, reason: 'bad_item' }); continue; }
    const value = valueOf(item.slice(eq + 1).trim());
    const reason = value === undefined ? 'bad_value'
      : ANSWER_NAME.test(name) || ANSWER_VALUE.includes(value) ? 'names_answer'
      : Object.hasOwn(attributes, name) ? 'duplicate'
      : Object.keys(attributes).length >= MAX ? 'too_many'
      : null;
    if (reason) dropped.push({ name, reason });
    else attributes[name] = value;
  }
  return { attributes, dropped };
}
