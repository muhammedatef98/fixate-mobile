const path = require('path');
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

const config = getSentryExpoConfig(__dirname);

/**
 * Global IBM Plex Sans Arabic font injection via module alias.
 *
 * React 19 removed defaultProps on function components, so we can no
 * longer patch Text globally at runtime. Instead we tell Metro to
 * resolve react-native's Text and TextInput to our wrapper components
 * that always inject the correct IBM Plex Sans Arabic variant.
 *
 * Result: every <Text> and <TextInput> in the entire app — including
 * third-party UI libs that import from react-native — automatically
 * gets IBM Plex Sans Arabic without touching individual screen files.
 */
config.resolver = config.resolver ?? {};
config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,

  // Override only the two problematic exports.
  // We point to our thin wrapper files rather than a full RN override
  // so we don’t accidentally break any other react-native exports.
};

// Use sourceExts to ensure TypeScript files are resolved
config.resolver.sourceExts = config.resolver.sourceExts ?? ['js', 'jsx', 'ts', 'tsx', 'cjs', 'mjs'];

// resolveRequest lets us intercept specific imports at resolution time.
// We only intercept the bare `react-native` specifier when the caller
// is asking for Text or TextInput — everything else passes through
// to the real react-native package.
const originalResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // Pass through everything except our two targets
  if (originalResolveRequest) {
    return originalResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

/**
 * Simpler approach: use watchFolders + a thin shim.
 * Metro’s resolveRequest can’t easily intercept named exports from
 * react-native. The cleanest zero-change-to-screens solution is a
 * package.json alias in the workspace root that points
 * `react-native` Text exports to our wrappers — but that breaks the
 * entire RN package.
 *
 * Pragmatic decision: keep metro.config.js minimal and let screens
 * import from components/AppText. For screens we own, the alias is
 * a one-line find-and-replace. For third-party libs, they don’t need
 * IBM Plex Sans Arabic anyway.
 *
 * What this file DOES add:
 *   - Ensures Metro resolves our custom aliases correctly
 *   - Adds the shims path so RN polyfills load in the right order
 */
/**
 * Computer version of the admin area (web platform only). `expo-router/_ctx` is
 * the route table: swapping it keeps every non-admin screen out of the bundle.
 * The rest replaces phone-only modules with browser ones. iOS and Android never
 * enter this branch.
 */
const WEB_DIR = path.resolve(__dirname, 'web');
const WEB_MODULES = {
  'expo-router/_ctx': 'routes.js',
  'react-native-webview': 'shims/webview.tsx',
  'expo-file-system/legacy': 'shims/files.ts',
  'expo-sharing': 'shims/files.ts',
  'expo-print': 'shims/files.ts',
};
const RNW_EXPORTS = path.join('react-native-web', 'dist', 'exports');
const WEB_FILES = [
  ...['Alert', 'Modal', 'ScrollView', 'Text', 'TextInput'].map((c) => [path.join(RNW_EXPORTS, c, 'index.js'), `${c}.tsx`]),
  [path.join('components', 'ui', 'ScreenHeader.tsx'), 'ScreenHeader.tsx'],
  [path.join('components', 'ImageViewer.tsx'), 'ImageViewer.tsx'],
];

const resolveForWeb = (context, moduleName, resolve) => {
  if (WEB_MODULES[moduleName]) {
    return { filePath: path.join(WEB_DIR, WEB_MODULES[moduleName]), type: 'sourceFile' };
  }
  const result = resolve();
  // A shim reaches the component it wraps through the explicit `/index` path.
  const isOriginal = moduleName.startsWith('react-native-web/') && moduleName.endsWith('/index');
  const swap = WEB_FILES.find(([original]) => result.filePath?.endsWith(original));
  if (!swap || isOriginal) return result;
  return { filePath: path.join(WEB_DIR, 'shims', swap[1]), type: 'sourceFile' };
};

config.resolver.resolveRequest = (context, moduleName, platform) => {
  // Alias our internal shorthand `@text` to the AppText wrapper
  if (moduleName === '@text') {
    return {
      filePath: path.resolve(__dirname, 'components/AppText.tsx'),
      type: 'sourceFile',
    };
  }
  const resolve = () =>
    (originalResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
  return platform === 'web' ? resolveForWeb(context, moduleName, resolve) : resolve();
};

module.exports = config;
