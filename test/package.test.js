const assert = require('node:assert/strict');
const { test } = require('node:test');
const manifest = require('../package.json');

test('a project cannot choose the folder that links may reach', () => {
  assert.equal(manifest.contributes.configuration.properties['quickOpenInDefaultApp.folder'].scope, 'machine');
});

test('works in a project opened in Restricted Mode', () => {
  assert.equal(manifest.capabilities.untrustedWorkspaces.supported, true);
});

test('runs on the computer of the user, also in a WSL or SSH window', () => {
  assert.deepEqual(manifest.extensionKind, ['ui']);
});

test('is started by a link, and declares the API that receives it', () => {
  assert.ok(manifest.activationEvents.includes('onOpenExternalUri:http'));
  assert.ok(manifest.enabledApiProposals.includes('externalUriOpener'));
});
