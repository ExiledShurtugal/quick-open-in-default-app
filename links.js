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
  return isInside(root, picture) && isPicture(picture) ? { action, picture } : undefined;
}

function isInside(folder, filePath) {
  const relativePath = path.relative(folder, filePath);
  // On Windows, the relative path to another drive is a full path.
  return relativePath !== '' && relativePath.split(path.sep)[0] !== '..' && !path.isAbsolute(relativePath);
}

module.exports = { isOurLink, readLink };
