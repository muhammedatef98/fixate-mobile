const {
  addMinPodDeploymentTarget,
} = require('../plugins/withIosMinPodDeploymentTarget');

const PODFILE = "target 'Fixate' do\n  post_install do |installer|\n    react()\n  end\nend\n";

describe('withIosMinPodDeploymentTarget', () => {
  test('adds the loop inside post_install, once', () => {
    const once = addMinPodDeploymentTarget(PODFILE);
    expect(once).toContain("IPHONEOS_DEPLOYMENT_TARGET'] = '15.1'");
    expect(once.indexOf('IPHONEOS')).toBeLessThan(once.indexOf('react()'));
    expect(addMinPodDeploymentTarget(once)).toBe(once);
  });

  test('fails loudly when the Podfile has no post_install block', () => {
    expect(() => addMinPodDeploymentTarget('target')).toThrow(/post_install/);
  });
});
