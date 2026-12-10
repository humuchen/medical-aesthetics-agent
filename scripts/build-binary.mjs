#!/usr/bin/env node
/**
 * 一键打包：前端构建 + Bun 编译服务端二进制 + 组装 release/ 部署目录
 *
 * 用法：
 *   npm run compile                 # 为当前平台打包（Windows 上生成 .exe）
 *   node scripts/build-binary.mjs --target bun-linux-x64
 *
 * 产物结构（release/）：
 *   medical-aesthetics-agent-server(.exe)   服务端二进制（内嵌全部 npm 依赖）
 *   dist/                                   前端静态资源（服务端启动后自动托管）
 *   codebuddy-cli/                          CodeBuddy CLI（agent-sdk 运行时需要）
 *   start.ps1 / start.sh                    启动脚本（自动设置 CODEBUDDY_CODE_PATH）
 *
 * 注意：libsql 原生模块（*.node）不支持交叉编译，--target 交叉编译仅适用于
 *       无原生依赖的场景；生产发布请在目标平台（OS/架构）上执行本脚本。
 */
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const releaseDir = path.join(root, 'release');
const distDir = path.join(root, 'dist');
const cliSrc = path.join(root, 'node_modules', '@tencent-ai', 'agent-sdk', 'cli');

const BINARY_NAME = 'medical-aesthetics-agent-server';
// Bun --compile 在 Windows 上自动追加 .exe
const EXE_NAME =
  process.platform === 'win32' ? `${BINARY_NAME}.exe` : BINARY_NAME;

const targetIndex = process.argv.indexOf('--target');
const target = targetIndex !== -1 ? process.argv[targetIndex + 1] : null;
// 交叉编译时二进制带平台后缀，避免混淆
const outFile = target
  ? `${BINARY_NAME}-${target.replace(/^bun-/, '')}`
  : BINARY_NAME;

function run(cmd) {
  console.log(`\n$ ${cmd}`);
  execSync(cmd, { cwd: root, stdio: 'inherit' });
}

const sleep = (ms) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function runWithRetry(cmd, attempts = 3, delayMs = 2000) {
  for (let i = 1; i <= attempts; i++) {
    try {
      run(cmd);
      return;
    } catch (err) {
      if (i === attempts) throw err;
      console.warn(
        `\n[pack] 第 ${i} 次构建失败（多为临时文件瞬时锁冲突），${delayMs}ms 后重试...`
      );
      sleep(delayMs);
    }
  }
}

// Windows 下杀毒软件的实时扫描会短暂锁定 esbuild 写入 %TEMP% 的大体积临时文件，
// 导致 "remove ...: Access is denied"。将 TEMP/TMP 切到项目内目录并自动重试可规避。
const buildTmpDir = path.join(root, '.build-tmp');

try {
  mkdirSync(buildTmpDir, { recursive: true });
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = buildTmpDir;

  // 0. 环境检查
  run('bun --version');

  // 1. 前端构建（tsc + vite → dist/）
  runWithRetry('npx tsc -b && npx vite build');

  // 2. Bun 编译服务端二进制（server 代码 + 全部依赖打包为单文件）
  mkdirSync(releaseDir, { recursive: true });
  const targetArgs = target ? `--target=${target} ` : '';
  run(
    `bun build --compile ${targetArgs}server/main.ts --outfile ${path.join('release', outFile)}`
  );

  // 3. 前端产物随包分发
  rmSync(path.join(releaseDir, 'dist'), { recursive: true, force: true });
  cpSync(distDir, path.join(releaseDir, 'dist'), { recursive: true });

  // 4. CodeBuddy CLI 随包分发（SDK 通过 spawn 子进程运行，无法内嵌进二进制）
  rmSync(path.join(releaseDir, 'codebuddy-cli'), {
    recursive: true,
    force: true
  });
  if (existsSync(cliSrc)) {
    cpSync(cliSrc, path.join(releaseDir, 'codebuddy-cli'), { recursive: true });
    console.log('[pack] 已复制 CodeBuddy CLI → release/codebuddy-cli');
  } else {
    console.warn('[pack] 未找到 agent-sdk 自带 CLI，agent 对话功能需目标机自备 CLI');
  }

  // 5. 生成启动脚本（设置 CODEBUDDY_CODE_PATH 指向随包 CLI）
  writeFileSync(
    path.join(releaseDir, 'start.ps1'),
    [
      '$ErrorActionPreference = "Stop"',
      'Set-Location $PSScriptRoot',
      '$env:CODEBUDDY_CODE_PATH = Join-Path $PSScriptRoot "codebuddy-cli\\bin\\codebuddy"',
      'if (-not $env:TURSO_DATABASE_URL) {',
      '  Write-Host "[start] 未设置 TURSO_DATABASE_URL，使用本地 SQLite: ./data/chat.db"',
      '}',
      'if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {',
      '  Write-Warning "[start] 未检测到 bun，AI 智能体对话（CodeBuddy SDK）将不可用；自定义模型对话不受影响"',
      '}',
      `$exe = Join-Path $PSScriptRoot "${EXE_NAME}"`,
      'if (-not (Test-Path $exe)) { $exe = (Get-ChildItem $PSScriptRoot -Filter "medical-aesthetics-agent-server*" | Select-Object -First 1).FullName }',
      'Write-Host "[start] 启动 $exe"',
      '& $exe',
      ''
    ].join('\n'),
    'utf8'
  );

  writeFileSync(
    path.join(releaseDir, 'start.sh'),
    [
      '#!/usr/bin/env bash',
      'set -e',
      'cd "$(dirname "$0")"',
      'export CODEBUDDY_CODE_PATH="$(pwd)/codebuddy-cli/bin/codebuddy"',
      'if [ -z "$TURSO_DATABASE_URL" ]; then',
      '  echo "[start] 未设置 TURSO_DATABASE_URL，使用本地 SQLite: ./data/chat.db"',
      'fi',
      'if ! command -v bun >/dev/null 2>&1; then',
      '  echo "[start][warn] 未检测到 bun，AI 智能体对话（CodeBuddy SDK）将不可用；自定义模型对话不受影响"',
      'fi',
      `BIN="$(pwd)/${EXE_NAME}"`,
      'if [ ! -f "$BIN" ]; then BIN="$(ls "$(pwd)"/medical-aesthetics-agent-server-* | head -n1)"; fi',
      'echo "[start] 启动 $BIN"',
      'chmod +x "$BIN" 2>/dev/null || true',
      '"$BIN"',
      ''
    ].join('\n'),
    { encoding: 'utf8', mode: 0o755 }
  );

  console.log(
    [
      '',
      '========================================',
      ' 打包完成，产物位于 release/',
      '========================================',
      `  ${EXE_NAME}${target ? `（target=${target}）` : ''}   服务端二进制`,
      '  dist/                前端静态资源',
      '  codebuddy-cli/       CodeBuddy CLI',
      '  start.ps1 / start.sh 启动脚本',
      '',
      ' 部署：整目录拷贝到目标机 → 配置 TURSO_DATABASE_URL（可选）',
      '       → 运行 start.ps1（Windows）或 ./start.sh（Linux/macOS）',
      ' 端口：默认 3000，可用 PORT 环境变量覆盖',
      ''
    ].join('\n')
  );
} finally {
  // 清理构建临时目录（尽力而为，失败时留待下次构建覆盖）
  try {
    rmSync(buildTmpDir, { recursive: true, force: true });
  } catch (e) {
    console.warn(`[pack] 临时目录清理失败（可手动删除）: ${buildTmpDir}`);
  }
}
