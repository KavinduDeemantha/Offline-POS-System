import { canonical, payloadHash } from './sync.service';

describe('canonical event hashing', () => {
  it('hashes object properties independent of insertion order', () => {
    expect(payloadHash({ b: 2, a: { y: 1, x: 0 } })).toBe(payloadHash({ a: { x: 0, y: 1 }, b: 2 }));
    expect(canonical([1, 2])).not.toBe(canonical([2, 1]));
  });
});
