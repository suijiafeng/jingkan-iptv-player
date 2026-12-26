import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAllowedUpstreamAddress,
  isPrivateUpstreamAddress,
  isPublicUpstreamAddress,
} from './serverUpstream';

test('permits ordinary public IPv4 and IPv6 addresses', () => {
  assert.equal(isPublicUpstreamAddress('8.8.8.8'), true);
  assert.equal(isPublicUpstreamAddress('2606:4700::1111'), true);
  assert.equal(isAllowedUpstreamAddress('8.8.8.8', false), true);
  assert.equal(isAllowedUpstreamAddress('8.8.8.8', true), true);
});

test('classifies local, reserved and translation ranges as non-public', () => {
  for (const address of [
    '127.0.0.1', '192.168.1.10', '198.51.100.1', '224.0.0.1',
    '::1', 'fd00::1', '2001:db8::1', '3fff::1', '64:ff9b::1', '2002::1',
  ]) {
    assert.equal(isPublicUpstreamAddress(address), false, address);
  }
});

test('permits private LAN, loopback, CGNAT, Fake-IP TUN, and ULA addresses only when allowPrivateNetwork is enabled', () => {
  for (const address of [
    '127.0.0.1',
    '10.0.0.1',
    '100.64.0.1',
    '172.16.0.5',
    '192.168.1.10',
    '198.18.0.154',
    '198.19.255.1',
    '::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:192.168.1.10',
    '::ffff:c0a8:10a',
    '::ffff:198.18.1.37',
  ]) {
    assert.equal(isPrivateUpstreamAddress(address), true, address);
    assert.equal(isAllowedUpstreamAddress(address, false), false, `blocked by default: ${address}`);
    assert.equal(isAllowedUpstreamAddress(address, true), true, `allowed with LAN opt-in: ${address}`);
  }
});

test('keeps cloud metadata, unspecified, multicast, and documentation ranges blocked even when LAN is enabled', () => {
  for (const address of [
    '0.0.0.0',
    '169.254.169.254',
    '::ffff:169.254.169.254',
    '::ffff:a9fe:a9fe',
    '224.0.0.1',
    '198.51.100.1',
    '::',
    'ff02::1',
    '2001:db8::1',
  ]) {
    assert.equal(isPrivateUpstreamAddress(address), false, address);
    assert.equal(isAllowedUpstreamAddress(address, true), false, address);
  }
});
