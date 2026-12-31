const { spawnSync } = require('child_process');

function findPython() {
  const candidates = process.platform === 'win32'
    ? ['python', 'py', 'python3']
    : ['python3', 'python'];
  for (const cmd of candidates) {
    const res = spawnSync(cmd, ['--version'], { stdio: 'ignore' });
    if (res && res.status === 0 && !res.error) return cmd;
  }
  return null;
}

exports.default = async function afterPack(context) {
  const platform = context && context.electronPlatformName;
  if (platform !== 'win32' && platform !== 'darwin') {
    console.log(`[afterPack] Skipping VMP signing on platform: ${platform || 'unknown'}`);
    return;
  }

  if (process.env.SKIP_VMP_SIGN === '1') {
    console.log('[afterPack] SKIP_VMP_SIGN=1 detected — skipping castlabs-evs VMP signing.');
    return;
  }

  const appOutDir = context && context.appOutDir;
  if (!appOutDir) {
    throw new Error('[afterPack] Missing context.appOutDir for VMP signing.');
  }

  const python = findPython();
  if (!python) {
    console.error(
      '\n[afterPack] Python was not found on PATH.\n' +
      'Install Python 3, then run:\n' +
      '  pip install --upgrade castlabs-evs\n' +
      '  python -m castlabs_evs.account signup\n' +
      'Or build without VMP signing using:\n' +
      '  npm run build:nosign   (sets SKIP_VMP_SIGN=1)\n'
    );
    throw new Error('[afterPack] Python not found; cannot run castlabs_evs VMP signing.');
  }

  console.log(`[afterPack] VMP-signing package with ${python} -m castlabs_evs.vmp sign-pkg "${appOutDir}" ...`);
  const signRes = spawnSync(
    python,
    ['-m', 'castlabs_evs.vmp', 'sign-pkg', appOutDir],
    { stdio: 'inherit' }
  );

  if (signRes.error || signRes.status !== 0) {
    console.error(
      '\n[afterPack] castlabs-evs VMP signing failed.\n' +
      'Make sure castlabs-evs is installed and authenticated:\n' +
      '  pip install --upgrade castlabs-evs\n' +
      '  python -m castlabs_evs.account signup   (first-time setup)\n' +
      '  python -m castlabs_evs.account reauth   (if your session expired)\n' +
      'To create an unsigned build instead, run:\n' +
      '  npm run build:nosign   (sets SKIP_VMP_SIGN=1)\n'
    );
    throw new Error(`[afterPack] VMP signing exited with code ${signRes.status ?? 'error'}.`);
  }

  console.log('[afterPack] VMP signing completed successfully.');
};
