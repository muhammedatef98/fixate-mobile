const { addSceneDelegate } = require('../plugins/withIosSceneLifecycle');
const appConfig = require('../app.json');

const APP_DELEGATE = `public class AppDelegate: ExpoAppDelegate {
  var window: UIWindow?

  func didFinishLaunching() {
    bindReactNativeFactory(factory)

#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
FirebaseApp.configure()
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif
  }
}
`;

describe('withIosSceneLifecycle', () => {
  const result: string = addSceneDelegate(APP_DELEGATE);
  const [appDelegate, sceneDelegate] = result.split('class SceneDelegate');

  test('moves window creation and React Native startup to the scene', () => {
    expect(appDelegate).not.toContain('UIWindow(frame:');
    expect(appDelegate).not.toContain('startReactNative');
    expect(sceneDelegate).toContain('UIWindow(windowScene: windowScene)');
    expect(sceneDelegate.match(/startReactNative\(/g)).toHaveLength(1);
  });

  test('keeps code other plugins injected into didFinishLaunching', () => {
    expect(appDelegate).toContain('FirebaseApp.configure()');
  });

  test('registers the launch link before React Native starts', () => {
    const startup = sceneDelegate.slice(sceneDelegate.indexOf('let newWindow'));
    expect(startup.indexOf('open(connectionOptions)')).toBeLessThan(
      startup.indexOf('startReactNative(')
    );
  });

  test('routes links through the app delegate, never straight to React Native', () => {
    expect(sceneDelegate).toContain('application(UIApplication.shared, open: context.url');
    expect(sceneDelegate).not.toContain('RCTLinkingManager');
  });

  test('changes nothing on a second prebuild', () => {
    expect(addSceneDelegate(result)).toBe(result);
  });

  test('fails loudly when the Expo template changes', () => {
    expect(() => addSceneDelegate('class AppDelegate {}')).toThrow(/needs updating/);
  });

  test('is enabled in the app config', () => {
    expect(appConfig.expo.plugins).toContain('./plugins/withIosSceneLifecycle.js');
  });
});
