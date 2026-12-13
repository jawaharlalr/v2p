'use strict';

const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const BACKEND_HOST = '127.0.0.1';
const BACKEND_PORT = 5001;

function isPortListening(host, port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const done = (ok) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(600);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

async function main() {
  const children = [];
  let shuttingDown = false;

  const shutdown = (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of children) {
      if (child && !child.killed) {
        try {
          child.kill();
        } catch {
          // ignore cleanup failures on shutdown
        }
      }
    }
    process.exit(code);
  };

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  const backendUp = await isPortListening(BACKEND_HOST, BACKEND_PORT);
  if (!backendUp) {
    const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
    const backend = spawn(
      pyCmd,
      ['-m', 'uvicorn', 'server.main:app', '--host', BACKEND_HOST, '--port', String(BACKEND_PORT)],
      { cwd: path.resolve(__dirname, '..'), stdio: 'inherit', shell: false }
    );
    children.push(backend);
    backend.on('exit', (code) => {
      if (!shuttingDown && code && code !== 0) {
        console.error(`Backend slicing server exited with code ${code}`);
      }
    });
  }

  const reactStartScript = require.resolve('react-scripts/scripts/start');
  const frontend = spawn(process.execPath, [reactStartScript], {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit',
    shell: false,
  });
  children.push(frontend);

  frontend.on('exit', (code) => shutdown(code ?? 0));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
