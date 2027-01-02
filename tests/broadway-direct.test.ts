import { expect, test } from '@jest/globals';
import { classifyDrawing } from '../src/broadway-direct';

test('a response alone does not establish acceptance or rejection', () => {
  expect(classifyDrawing(false, false, false, '')).toBe('unconfirmed');
  expect(classifyDrawing(true, false, false, '')).toBe('confirmed');
  expect(classifyDrawing(true, true, false, '')).toBe('verification_required');
});

test('a visible rejection overrides conflicting success text', () => {
  expect(classifyDrawing(true, false, true, 'The captcha is required.')).toBe('captcha_required');
  expect(classifyDrawing(true, false, true, 'Invalid input')).toBe('rejected');
  expect(classifyDrawing(false, false, true, 'Already entered')).toBe('already_entered');
  expect(classifyDrawing(true, false, true, 'Unknown alert')).toBe('unconfirmed');
});
