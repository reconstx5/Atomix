// v0.32: keys in the window Atomix runs in. R restarts the server in that same window: Atomix stops cleanly and exits
// with RESTART_EXIT_CODE, and start-windows.bat / start.sh start it again (also picking up a `git pull`).
// Ctrl+C still stops it. Started any other way (npm start, a service), nothing would start it again, so R is ignored.

/** EX_TEMPFAIL: "try again". Atomix exits with it only to be restarted. */
export const RESTART_EXIT_CODE = 75;

/** What a key does: 'restart', 'stop' or null. */
export function keyAction(key) {
  if (key === '\u0003') return 'stop'; // Ctrl+C: in raw mode it arrives as a key, not as a signal
  if (key === 'r' || key === 'R') return 'restart';
  return null;
}

/**
 * Read single keys from the console. Returns false (and changes nothing) when there is no console to read.
 * @param {{ stdin?: any, restartable: boolean, onStop: () => void, onRestart: () => void }} opts
 */
export function listenForKeys({ stdin = process.stdin, restartable, onStop, onRestart }) {
  if (!stdin?.isTTY || typeof stdin.setRawMode !== 'function') return false;
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  stdin.on('data', (key) => {
    const action = keyAction(key);
    if (action === 'stop') onStop();
    else if (action === 'restart' && restartable) onRestart();
  });
  stdin.resume();
  return true;
}
