#!/usr/bin/env node
// Atomix — start with `npm start` (or `node server.js`).
import os from 'node:os';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Atomix needs Node.js 22.13 or newer (you have ${process.version}).`);
  console.error('Download the current LTS from https://nodejs.org and try again.');
  process.exit(1);
}

const { createApp, STOP_GRACE_MS } = await import('./src/app.js');
const { listenForKeys, RESTART_EXIT_CODE } = await import('./src/console-keys.js');
// start-windows.bat and start.sh set this: they start Atomix again when it exits to restart.
const restartable = process.env.ATOMIX_RESTARTABLE === '1';

let app;
try {
  app = await createApp();
  const address = await app.start();
  const port = address.port;
  const lines = [`  Local:   http://localhost:${port}`];
  if (app.config.host === '0.0.0.0' || app.config.host === '::') {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const net of list || []) {
        if (net.family === 'IPv4' && !net.internal) lines.push(`  Network: http://${net.address}:${port}`);
      }
    }
  }
  console.log(`\n  Atomix ${app.core.version} is running\n\n${lines.join('\n')}\n`);
  const keys = listenForKeys({ restartable, onStop: () => shutdown('Ctrl+C'), onRestart: () => shutdown('R', RESTART_EXIT_CODE) });
  console.log(`  Data folder: ${app.config.dataDir}\n  ${keys && restartable ? 'Press R to restart, Ctrl+C to stop.' : 'Press Ctrl+C to stop.'}\n`);
} catch (err) {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${err.port} is already in use. Stop the other program or set ATOMIX_PORT to another port.`);
  } else {
    console.error(err);
  }
  process.exit(1);
}

let stopping = false;
async function shutdown(signal, code = 0) {
  if (stopping) process.exit(1);
  stopping = true;
  console.log(code === RESTART_EXIT_CODE ? '\nRestarting Atomix…' : `\n${signal} received, shutting down…`);
  const force = setTimeout(() => process.exit(code), STOP_GRACE_MS); // joins under way get their 10 s
  force.unref();
  try {
    await app.stop();
  } finally {
    process.exit(code);
  }
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
