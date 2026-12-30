import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const binary = {
  win32: 'LocalDocs.exe',
  linux: 'LocalDocs/LocalDocs',
  darwin: 'LocalDocs.app/Contents/MacOS/IeumOffice',
}[process.platform];
const executable = binary && fileURLToPath(new URL(`./runtime/${binary}`, import.meta.url));
if (!existsSync(executable)) {
  console.error('실행 환경을 찾을 수 없습니다. README.md의 준비 명령을 실행해 주세요.');
  process.exit(1);
}

const files = process.argv.slice(2).map((file) => resolve(file));
const environment = { ...process.env };
for (const key of Object.keys(environment)) {
  if (/^(GENOFFICE_|ELECTRON_|NODE_OPTIONS$)/.test(key)) delete environment[key];
}
const child = spawn(executable, files, { env: environment, stdio: 'ignore', detached: true });
child.once('error', (error) => {
  console.error(`일잘랩오피스를 실행하지 못했습니다. ${error.message}`);
  process.exitCode = 1;
});
child.once('spawn', () => child.unref());
