const path = require('path');
const { isPicture } = require('./reviews');

// ".invalid" can never be a real site, so a link that misses the extension reaches nobody's server.
const linkHost = 'quick-open.invalid';

function isOurLink(uri) {
  return uri.authority === linkHost;
}

function readLink(uri, rootFolder) {
  const [, action, picturePath] = uri.path.match(/^\/(open|copy|folder)\/(.+)$/) ?? [];
  if (!action) {
    return undefined;
  }
  const root = path.resolve(rootFolder);
  const picture = path.resolve(root, picturePath);
  // Only a drive root, such as D:\, already ends in a separator.
  const isInsideRoot = picture.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
  return isInsideRoot && isPicture(picture) ? { action, picture } : undefined;
}

module.exports = { isOurLink, readLink };
