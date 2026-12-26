// Raises every Pod target to at least the app's own iOS deployment target.
//
// Why: Xcode 27 refuses to build targets below iOS 15.0, and several pods still
// declare older versions. The app itself already requires 15.1, so this drops
// no supported device.
//
// Injected on prebuild because `prebuild --clean` regenerates ios/Podfile.
const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MIN_IOS = '15.1';
const MARKER = '[withIosMinPodDeploymentTarget]';
const ANCHOR = 'post_install do |installer|\n';

const INJECT =
  `    # ${MARKER} see plugins/withIosMinPodDeploymentTarget.js\n` +
  '    installer.pods_project.targets.each do |target|\n' +
  '      target.build_configurations.each do |bc|\n' +
  "        current = bc.build_settings['IPHONEOS_DEPLOYMENT_TARGET']\n" +
  `        if current && Gem::Version.new(current) < Gem::Version.new('${MIN_IOS}')\n` +
  `          bc.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '${MIN_IOS}'\n` +
  '        end\n' +
  '      end\n' +
  '    end\n';

function addMinPodDeploymentTarget(podfile) {
  if (podfile.includes(MARKER)) return podfile;
  if (!podfile.includes(ANCHOR)) {
    throw new Error(`${MARKER} could not find post_install block in Podfile`);
  }
  return podfile.replace(ANCHOR, () => ANCHOR + INJECT);
}

module.exports = function withIosMinPodDeploymentTarget(config) {
  return withDangerousMod(config, [
    'ios',
    (cfg) => {
      const podfilePath = path.join(cfg.modRequest.platformProjectRoot, 'Podfile');
      const contents = fs.readFileSync(podfilePath, 'utf8');
      fs.writeFileSync(podfilePath, addMinPodDeploymentTarget(contents));
      return cfg;
    },
  ]);
};
module.exports.addMinPodDeploymentTarget = addMinPodDeploymentTarget;
