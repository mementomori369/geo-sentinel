const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  if (context.appOutDir.endsWith('-temp')) return;

  // If a real Apple Developer ID certificate is supplied via GitHub Secrets,
  // let electron-builder handle Developer ID signing & notarization.
  if (process.env.CSC_LINK) {
    console.log('[afterPack] CSC_LINK detected -> skipping ad-hoc signing (using Developer ID).');
    return;
  }

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(context.appOutDir, `${appName}.app`);
  const helperPath = path.join(appPath, 'Contents', 'Resources', 'GeoLocator.app');

  console.log(`[afterPack] Cleaning extended attributes & ad-hoc signing: ${appPath}`);
  try {
    execFileSync('xattr', ['-cr', appPath], { stdio: 'inherit' });
  } catch (_) {}

  if (fs.existsSync(helperPath)) {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', helperPath], { stdio: 'inherit' });
  }

  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], { stdio: 'inherit' });
  console.log(`[afterPack] Signature verified cleanly: ${appPath}`);
};
