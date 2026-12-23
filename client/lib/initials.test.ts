import { describe, expect, it } from 'vitest';
import { emailInitials } from './initials';

describe('emailInitials', () => {
  it.each([
    ['anh.nguyen@gmail.com', 'AN'],
    ['anh_van-nguyen@gmail.com', 'AV'],
    ['minh+test@outlook.com', 'MT'],
    ['le-van@x.vn', 'LV'],
    ['ducker@x.vn', 'DU'],
    ['.ducker.@x.vn', 'DU'],
    ['d@x.vn', 'D'],
    ['+@x.vn', '+'],
  ])('%s -> %s', (email, initials) => {
    expect(emailInitials(email)).toBe(initials);
  });
});
