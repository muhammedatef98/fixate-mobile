// Adopts the UIScene life cycle on iOS.
//
// Why: an app built with the iOS 27 SDK (Xcode 27) is killed at launch if it
// has no scene support, and Expo SDK 54's AppDelegate has none.
//
// The manifest alone is not enough: the window has to be created from the
// UIWindowScene, otherwise the app stays on a black screen. So the window and
// React Native startup move from the AppDelegate to a SceneDelegate, which is
// appended to AppDelegate.swift to avoid editing the Xcode project.
//
// Remove this plugin when upgrading to Expo SDK 58+, which supports scenes.
const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');

const TAG = '[withIosSceneLifecycle]';
const MARKER = `// ${TAG} see plugins/withIosSceneLifecycle.js`;

const WINDOW_PROPERTY = '  var window: UIWindow?\n';
// Matched separately because other plugins (Firebase) inject lines in between,
// and those must still run in didFinishLaunching.
const CREATE_WINDOW = /^[ \t]*window = UIWindow\(frame: UIScreen\.main\.bounds\)\n/m;
const START_REACT_NATIVE = /^[ \t]*factory\.startReactNative\(\n[^)]*launchOptions: launchOptions\)\n/m;

const SCENE_DELEGATE = `
${MARKER}
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  private var appDelegate: AppDelegate? {
    UIApplication.shared.delegate as? AppDelegate
  }

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene, let appDelegate else { return }

    // iOS may drop a background scene and connect a new one while the process
    // lives. React Native is already running then, so move its window over.
    if let existingWindow = appDelegate.window {
      existingWindow.windowScene = windowScene
      window = existingWindow
      existingWindow.makeKeyAndVisible()
      open(connectionOptions)
      return
    }

    guard let factory = appDelegate.reactNativeFactory else {
      fatalError("${TAG} React Native factory is missing")
    }

    let newWindow = UIWindow(windowScene: windowScene)
    window = newWindow
    // Native modules still look the window up on the app delegate.
    appDelegate.window = newWindow

    // A link that launches the app must be registered before JavaScript asks
    // for the initial URL.
    open(connectionOptions)
    factory.startReactNative(
      withModuleName: "main",
      in: newWindow,
      launchOptions: launchOptions(from: connectionOptions))
  }

  // UIKit no longer calls the app delegate for the events below, so forward
  // them: Expo modules, Google sign-in and React Native all listen there.

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    URLContexts.forEach(open)
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    resume(userActivity)
  }

  func sceneDidBecomeActive(_ scene: UIScene) {
    appDelegate?.applicationDidBecomeActive(UIApplication.shared)
  }

  func sceneWillResignActive(_ scene: UIScene) {
    appDelegate?.applicationWillResignActive(UIApplication.shared)
  }

  func sceneWillEnterForeground(_ scene: UIScene) {
    appDelegate?.applicationWillEnterForeground(UIApplication.shared)
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    appDelegate?.applicationDidEnterBackground(UIApplication.shared)
  }

  private func open(_ connectionOptions: UIScene.ConnectionOptions) {
    connectionOptions.urlContexts.forEach(open)
    connectionOptions.userActivities.forEach(resume)
  }

  private func open(_ context: UIOpenURLContext) {
    var options: [UIApplication.OpenURLOptionsKey: Any] = [
      .openInPlace: context.options.openInPlace
    ]
    options[.sourceApplication] = context.options.sourceApplication
    options[.annotation] = context.options.annotation
    _ = appDelegate?.application(UIApplication.shared, open: context.url, options: options)
  }

  private func resume(_ userActivity: NSUserActivity) {
    _ = appDelegate?.application(
      UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }

  // UIKit hands the launch link to the scene, while React Native's
  // getInitialURL reads it from the launch options.
  private func launchOptions(
    from connectionOptions: UIScene.ConnectionOptions
  ) -> [UIApplication.LaunchOptionsKey: Any]? {
    var options = appDelegate?.launchOptions ?? [:]
    if let url = connectionOptions.urlContexts.first?.url {
      options[.url] = url
    }
    if let activity = connectionOptions.userActivities.first {
      options[.userActivityDictionary] = [
        "UIApplicationLaunchOptionsUserActivityKey": activity,
        UIApplication.LaunchOptionsKey.userActivityType.rawValue: activity.activityType,
      ]
    }
    return options.isEmpty ? nil : options
  }
}
`;

const SCENE_MANIFEST = {
  UIApplicationSupportsMultipleScenes: false,
  UISceneConfigurations: {
    UIWindowSceneSessionRoleApplication: [
      {
        UISceneConfigurationName: 'Default Configuration',
        UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
      },
    ],
  },
};

function addSceneDelegate(appDelegate) {
  if (appDelegate.includes(MARKER)) return appDelegate;

  const isKnownTemplate =
    appDelegate.includes(WINDOW_PROPERTY) &&
    CREATE_WINDOW.test(appDelegate) &&
    START_REACT_NATIVE.test(appDelegate);
  if (!isKnownTemplate) {
    throw new Error(`${TAG} AppDelegate.swift changed; this plugin needs updating`);
  }

  return (
    appDelegate
      .replace(
        WINDOW_PROPERTY,
        () => `${WINDOW_PROPERTY}  var launchOptions: [UIApplication.LaunchOptionsKey: Any]?\n`
      )
      .replace(
        CREATE_WINDOW,
        () => '    // SceneDelegate creates the window and starts React Native.\n    self.launchOptions = launchOptions\n'
      )
      .replace(START_REACT_NATIVE, () => '') + SCENE_DELEGATE
  );
}

module.exports = function withIosSceneLifecycle(config) {
  const withDelegate = withAppDelegate(config, (cfg) => ({
    ...cfg,
    modResults: { ...cfg.modResults, contents: addSceneDelegate(cfg.modResults.contents) },
  }));
  return withInfoPlist(withDelegate, (cfg) => ({
    ...cfg,
    modResults: { ...cfg.modResults, UIApplicationSceneManifest: SCENE_MANIFEST },
  }));
};
module.exports.addSceneDelegate = addSceneDelegate;
