import { expect, it } from 'vitest';
import { formatsOf } from './formats';

it('writes numbers and days the way of each language', () => {
  const vi = formatsOf('vi');
  const en = formatsOf('en');
  expect([vi.formatCount(1234567), en.formatCount(1234567)]).toEqual(['1.234.567', '1,234,567']);
  expect([vi.formatCount(7.87), en.formatCount(7.87)]).toEqual(['7,9', '7.9']);
  expect([vi.formatCount('00012'), en.formatCount('00012')]).toEqual(['00.012', '00,012']);
  expect([vi.formatSize(1258291), en.formatSize(1258291)]).toEqual(['1,2 MB', '1.2 MB']);
  expect([vi.shortDay('2026-12-04'), en.shortDay('2026-12-04')]).toEqual(['04/12', 'Dec 4']);
  const noon = '2026-12-02T12:00:00';
  expect([vi.formatDate(noon), en.formatDate(noon)]).toEqual(['02/12/2026', 'Dec 2, 2026']);
});
