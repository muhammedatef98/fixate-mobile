/**
 * Route table of the computer version. It holds the admin screens, and the
 * listing page that market review opens, so no other customer, technician or courier code is bundled for the browser. Used through
 * metro.config.js on the web platform; phone builds never load this file.
 */
const screens = require.context('../app', false, /^\.\/admin(-[a-z-]+)?\.tsx$/);

const own = {
  './_layout.tsx': () => require('./AdminWebLayout'),
  './index.tsx': () => require('./GoToDashboard'),
  './market-detail.tsx': () => require('../app/market-detail'),
  './+not-found.tsx': () => require('./GoToDashboard'),
};

export const ctx = Object.assign((id) => (own[id] ? own[id]() : screens(id)), {
  keys: () => [...Object.keys(own), ...screens.keys()],
  resolve: (id) => id,
  id: 'fixate-admin-web',
});
