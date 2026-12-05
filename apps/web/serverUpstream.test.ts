import assert from 'node:assert/strict';
import test from 'node:test';
import { isPublicUpstreamAddress } from './serverUpstream';

test('permits ordinary public IPv4 and IPv6 addresses', () => {
  assert.equal(isPublicUpstreamAddress('8.8.8.8'), true);
  assert.equal(isPublicUpstreamAddress('2606:4700::1111'), true);
});

test('classifies local, reserved and translation ranges as non-public', () => {
  for (const address of [
    '127.0.0.1', '192.168.1.10', '198.51.100.1', '224.0.0.1',
    '::1', 'fd00::1', '2001:db8::1', '3fff::1', '64:ff9b::1', '2002::1',
  ]) {
    assert.equal(isPublicUpstreamAddress(address), false, address);
  }
});
