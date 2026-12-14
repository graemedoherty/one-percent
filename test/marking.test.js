'use strict';
const { matches } = require('../lib/marking');

let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures += 1; };

const word = { input: 'text', answers: ['Eden'] };
check(matches(word, 'eden'), 'capitals do not matter');
check(matches(word, '  EDEN!  '), 'spaces and punctuation are ignored');
check(!matches(word, 'eve'), 'a different word is wrong');
check(!matches(word, ''), 'an empty answer is wrong');
check(!matches(word, null), 'no answer is wrong');

const the = { input: 'text', answers: ['the match', 'match'] };
check(matches(the, 'A match'), 'a leading "a" is ignored');
check(matches(the, 'matches') === false, 'a different word form is wrong for short answers');

const long = { input: 'text', answers: ['Panama'] };
check(matches(long, 'Panma'), 'one missing letter is forgiven in a long answer');
check(matches(long, 'Panamaa'), 'one extra letter is forgiven in a long answer');
check(!matches(long, 'Panmaa x'), 'two mistakes are not forgiven');
const shortA = { input: 'text', answers: ['stop'] };
check(!matches(shortA, 'spot'), 'short answers are NOT forgiven (stop is not spot)');
check(matches({ input: 'text', answers: ['Zoë'] }, 'zoe'), 'accents are ignored');

const num = { input: 'number', answers: ['10'] };
check(matches(num, '10'), 'exact number');
check(matches(num, ' 10 '), 'number with spaces');
check(matches(num, 'ten'), 'a number written as a word');
check(matches(num, '10 triangles'), 'a number with a unit');
check(!matches(num, '100'), 'wrong number');
check(!matches(num, '1 0'), 'digits split apart are not 10');
check(!matches(num, 'abc'), 'text for a number question is wrong');
check(matches({ input: 'number', answers: ['42'] }, 'forty-two'), 'forty-two');
check(matches({ input: 'number', answers: ['42'] }, 'forty two'), 'forty two');
check(matches({ input: 'number', answers: ['1000'] }, '1,000'), 'thousands separator');
check(matches({ input: 'number', answers: ['5', '0.05'] }, '0.05'), 'an alternative accepted answer');
check(matches({ input: 'number', answers: ['47'] }, 'Day 47'), 'one number inside some words');
check(!matches({ input: 'number', answers: ['47'] }, '47 or 48'), 'two numbers are ambiguous, so wrong');

const letter = { input: 'text', answers: ['D'] };
check(matches(letter, 'd'), 'a single letter');
check(!matches(letter, 'e'), 'a wrong single letter');

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll marking checks passed');
process.exit(failures ? 1 : 0);
