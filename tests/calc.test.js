'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, solveLine, format, CalcError } = require('../js/core/calc.js');

test('evaluates arithmetic with precedence', () => {
  assert.equal(evaluate('1 + 2 * 3'), 7);
  assert.equal(evaluate('(1 + 2) * 3'), 9);
  assert.equal(evaluate('2 ^ 3 ^ 2'), 512);
  assert.equal(evaluate('-2 ^ 2'), -4);
  assert.equal(evaluate('10 % 4'), 2);
  assert.equal(evaluate('6 × 7 ÷ 2'), 21);
});

test('supports allow-listed functions and constants', () => {
  assert.equal(evaluate('sqrt(16) + abs(-2)'), 6);
  assert.equal(evaluate('max(1, 9, 4)'), 9);
  assert.ok(Math.abs(evaluate('2 * pi') - Math.PI * 2) < 1e-12);
});

test('formats floating point noise away', () => {
  assert.equal(format(evaluate('0.1 + 0.2')), '0.3');
  assert.equal(format(48), '48');
});

test('rejects anything outside the grammar', () => {
  for (const bad of ['alert(1)', 'constructor', '__proto__', 'toString()', 'process.exit()', '1 +', '2 ** 3', '"a"', '1/0', 'x = 1', 'max()', 'pow(2)']) {
    assert.throws(() => evaluate(bad), CalcError, bad);
  }
});

test('bounds input length and nesting depth', () => {
  assert.throws(() => evaluate('1+'.repeat(300) + '1'), CalcError);
  assert.throws(() => evaluate('('.repeat(100) + '1' + ')'.repeat(100)), CalcError);
  assert.throws(() => evaluate('-'.repeat(200) + '1'), CalcError);
});

test('solveLine finds the trailing expression before =', () => {
  assert.deepEqual(solveLine('Budget: 1280 * 0.15 =').text, '192');
  assert.equal(solveLine('- [ ] Write a sum ending in = and press Tab: 12*4 =').text, '48');
  assert.equal(solveLine('x = 3 + 4 =').text, '7');
  assert.equal(solveLine('total sqrt(81) = ').text, '9');
});

test('solveLine ignores lines without math', () => {
  assert.equal(solveLine('hello world ='), null);
  assert.equal(solveLine('version 2 ='), null);
  assert.equal(solveLine('no equals sign 1+1'), null);
  assert.equal(solveLine('x'.repeat(5000) + '1+1 ='), null);
});

test('a comma inside a number: thousands in groups of three, else a decimal comma', () => {
  const cases = {
    '1,000 * 3 =': '3000', '1,500 + 250 =': '1750', 'Budget: 1,234,567.5 * 2 =': '2469135', '(1,000 + 2) * 3 =': '3006',
    '12,50 * 3 =': '37.5', '0,500 * 2 =': '1', '1234,567 * 1 =': '1234.567', '1.234,50 * 2 =': '2469', '1.234.567,5 * 2 =': '2469135',
    '2 * 1,000 =': '2000', '12,50 * 1.5 =': '18.75',
  };
  for (const [line, want] of Object.entries(cases)) assert.equal(solveLine(line)?.text, want, line);
  assert.equal(evaluate('1,000 * 3'), 3000);
});

test('a comma between function arguments stays a separator', () => {
  assert.equal(evaluate('max(1,200)'), 200);
  assert.equal(evaluate('pow(2,10)'), 1024);
  assert.equal(solveLine('max(1,23,4 + 5) =').text, '23');
  assert.equal(evaluate('max((1,000), 2)'), 1000);
  assert.equal(evaluate('max(2, (3)) + 1,000'), 1003);
});

test('solveLine gives nothing rather than part of a number or of the sum', () => {
  for (const line of [
    '1,23,4 * 2 =', '1,00,000 * 2 =', '1,23,4 + 5 * 2 =', '5 * 2 + 1,23,4 =', // not a number in either style
    '12,50 + 1,500 =', '12,50 + 1,500 * 2 =', '12,50 * 1.500 =', // the same sum read in two styles
  ]) assert.equal(solveLine(line), null, line);
});

test('solveLine still reads a sum that follows a list of numbers', () => {
  assert.equal(solveLine('Sections 1,2,3: 4 * 2 =').text, '8');
  assert.equal(solveLine('first, 4 * 2 =').text, '8');
  assert.equal(solveLine('1, 2 + 3 =').text, '5');
});
