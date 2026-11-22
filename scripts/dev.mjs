// 同時啟動後端(3000)與前端開發伺服器(5173)。
import { spawn } from 'node:child_process';

const procs = [
  spawn('npm', ['run', 'dev', '-w', '@sgz/server'], { stdio: 'inherit', shell: true, env: process.env }),
  spawn('npm', ['run', 'dev', '-w', '@sgz/web'], { stdio: 'inherit', shell: true, env: process.env }),
];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', () => { stop(); process.exit(0); }));
console.log('前端:http://localhost:5173   後端:http://127.0.0.1:3000');
