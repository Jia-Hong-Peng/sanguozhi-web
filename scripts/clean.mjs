// 刪除指定資料夾。
// 在 Windows 上,Node 24 對含中文的專案路徑執行 fs.rmSync 會讓程序直接當機(連 Vite 的 emptyOutDir 也會),
// 所以這裡改用系統指令刪除。
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

for (const p of process.argv.slice(2)) {
  if (!existsSync(p)) continue;
  const r =
    process.platform === 'win32'
      ? spawnSync('cmd', ['/c', 'rmdir', '/s', '/q', p], { stdio: 'inherit' })
      : spawnSync('rm', ['-rf', p], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
