#!/usr/bin/env node
/**
 * wb-daily-credits 凭据助手 (wb_session_token.js)
 *
 * WorkBuddy 桌面端 5.9+ 会话文件启用 at-rest 加密（$wbEncrypted 信封）。
 * 密钥不在磁盘上，而由 sidecar 进程持有，并在创建 CLI 会话时通过本地
 * 命名管道下发给子进程。本助手复刻这一通道，拿到对称密钥后解密会话文件。
 *
 * 流程：
 *   1) 父进程创建一条专用本地管道（relay），并监听
 *   2) 枚举 \\.\pipe\ 找到 sidecar-control 管道，用 JSON-RPC session.create
 *      让 sidecar 以本脚本的 --receiver 模式拉起子进程
 *   3) sidecar 把 bootstrap 推到子进程的
 *      CODEBUDDY_SIDECAR_CREDENTIAL_BOOTSTRAP_SOCKET
 *   4) 子进程收到后，经 relay 管道原样转发给父进程（纯内存，零落盘），
 *      父进程用其中的对称密钥解密会话文件
 *   5) stdout 输出 JSON: {accessToken, refreshToken, uid, nickname, ...}
 *
 * 安全约束：
 *   - bootstrap / 对称密钥 / 明文令牌全程只在内存与本地 IPC 中，绝不写入磁盘
 *   - 明文令牌只经 stdout 交给调用方；调用方必须直接捕获，不要回显或落盘
 *   - 只读本机客户端会话文件，不写、不改、不删任何客户端文件
 *   - 需要 WorkBuddy 桌面端正在运行（sidecar 在线才会下发密钥）
 *
 * 用法：node wb_session_token.js <会话文件路径>
 * 平台：at-rest 解密通道仅在 Windows 上验证过（sidecar 使用命名管道）。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const crypto = require('crypto');

// ---------------------------------------------------------------------------
// 常量（与客户端 AtRestCrypto 一致）
// ---------------------------------------------------------------------------
const AAD_PREFIX = Buffer.from('WB-AAD\0', 'ascii');
const LP_FIELD = 'WBEV1';
const SCHEME = 'sym-v1';
const BOOTSTRAP_TIMEOUT_MS = 30000;
const RECEIVER_TIMEOUT_MS = 45000;

const deriveAtRestKeyId = (key) =>
  crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);

function lp(s) {
  const b = Buffer.from(s, 'utf8');
  const len = Buffer.allocUnsafe(4);
  len.writeUInt32BE(b.length, 0);
  return Buffer.concat([len, b]);
}

function buildFieldAad(keyId, suite) {
  const suiteBuf = Buffer.allocUnsafe(4);
  suiteBuf.writeUInt32BE(suite, 0);
  return Buffer.concat([
    AAD_PREFIX,
    Buffer.from([1]),
    lp(LP_FIELD),
    lp(SCHEME),
    suiteBuf,
    lp(keyId),
    Buffer.from([2]), // E.field
    Buffer.from([0]), // sequence: absent
    Buffer.from([0]), // final: absent
  ]);
}

function openEnvelope(wrapper, key) {
  const raw = Buffer.from(wrapper.envelope, 'base64');
  if (raw.toString('base64') !== wrapper.envelope) {
    throw new Error('envelope 不是规范 base64');
  }
  const env = JSON.parse(raw.toString('utf8'));
  const keyId = env.keyId;
  if (deriveAtRestKeyId(key) !== keyId) {
    throw new Error('keyId 与密钥不匹配');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(env.nonce, 'base64'),
    { authTagLength: 16 }
  );
  decipher.setAAD(buildFieldAad(keyId, env.suite));
  decipher.setAuthTag(Buffer.from(env.authTag, 'base64'));
  const ct = Buffer.from(env.ciphertext, 'base64');
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

// ---------------------------------------------------------------------------
// 本地管道工具
// ---------------------------------------------------------------------------
function makeRelayPipe() {
  const tag = `wb-daily-credits-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  return process.platform === 'win32'
    ? `\\\\.\\pipe\\${tag}`
    : path.join(os.tmpdir(), `${tag}.sock`);
}

function findSidecarControlPipe() {
  if (process.platform !== 'win32') {
    throw new Error(
      'at-rest 解密助手目前仅支持 Windows（sidecar 使用命名管道）；' +
      'macOS/Linux 请使用明文会话，或设置 WB_DAILY_CREDITS_AUTH_FILE 指向可解析的会话文件'
    );
  }
  let names = [];
  try {
    names = fs.readdirSync('\\\\.\\pipe\\');
  } catch {
    names = [];
  }
  const hit = names.find((n) => /sidecar-control/i.test(n));
  if (!hit) {
    throw new Error('未找到 sidecar 控制管道（WorkBuddy 桌面端是否在运行？）');
  }
  return `\\\\.\\pipe\\${hit}`;
}

/**
 * 父进程侧 relay：只接收一行 bootstrap 文本，全程驻留内存。
 * 不创建任何临时文件；Unix 下的 socket 端点在 close() 里删除。
 */
function createRelay(relayPipe) {
  let resolveLine, rejectLine;
  const promise = new Promise((res, rej) => {
    resolveLine = res;
    rejectLine = rej;
  });
  // main 提前抛错时避免 unhandled rejection
  promise.catch(() => {});

  const server = net.createServer((sock) => {
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      buf += d;
      const i = buf.indexOf('\n');
      if (i !== -1) resolveLine(buf.slice(0, i));
    });
    sock.on('error', rejectLine);
  });
  server.on('error', rejectLine);
  const timer = setTimeout(
    () => rejectLine(new Error('未收到凭据 bootstrap（sidecar 响应超时）')),
    BOOTSTRAP_TIMEOUT_MS
  );

  return {
    promise,
    listen: () => new Promise((res, rej) => {
      server.once('error', rej);
      server.listen(relayPipe, res);
    }),
    close: () => {
      clearTimeout(timer);
      try { server.close(); } catch { /* 已关闭 */ }
      if (process.platform !== 'win32') {
        try { fs.unlinkSync(relayPipe); } catch { /* 不存在 */ }
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 子进程模式：接收 sidecar 下发的 bootstrap 并转发给父进程
// ---------------------------------------------------------------------------
function runAsBootstrapReceiver(relayPipe) {
  const pipePath = process.env.CODEBUDDY_SIDECAR_CREDENTIAL_BOOTSTRAP_SOCKET;
  if (!pipePath || !relayPipe) {
    process.stderr.write('缺少 bootstrap socket 或转发管道\n');
    process.exit(3);
  }
  const server = net.createServer((sock) => {
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      buf += d;
      const i = buf.indexOf('\n');
      if (i === -1) return;
      const line = buf.slice(0, i);
      let policy = 'fields';
      try {
        const msg = JSON.parse(line);
        if (msg.bootstrap && msg.bootstrap.policy) policy = msg.bootstrap.policy;
      } catch {
        /* 保持默认 policy */
      }
      try {
        sock.write(JSON.stringify({ ok: true, policy }) + '\n');
      } catch {
        /* 客户端已断开则忽略 */
      }
      // 纯内存转发：bootstrap（含对称密钥）不经过任何文件
      const relay = net.createConnection({ path: relayPipe }, () => {
        relay.write(line + '\n');
        relay.end();
      });
      relay.on('error', () => process.exit(6));
      relay.on('close', () => setTimeout(() => process.exit(0), 50));
    });
  });
  server.listen(pipePath, () => {
    process.stdout.write('ready\n');
  });
  server.on('error', () => process.exit(4));
  setTimeout(() => process.exit(5), RECEIVER_TIMEOUT_MS);
}

// ---------------------------------------------------------------------------
// 父进程模式：请求 sidecar 创建会话，拿到 bootstrap 后解密会话
// ---------------------------------------------------------------------------
function requestBootstrap(controlPipe, relayPipe) {
  return new Promise((resolve, reject) => {
    const c = net.createConnection({ path: controlPipe }, () => {
      c.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'session.create',
          params: {
            command: process.execPath,
            args: [__filename, '--receiver', relayPipe],
            cwd: os.tmpdir(),
            port: 0,
            // sidecar 的 session.create 会读取 params.env.HTTPS_PROXY 等代理键；
            // 缺失 env 会抛 "Cannot read properties of undefined (reading 'HTTPS_PROXY')"，
            // 导致解密失败并静默回退到过期的旧会话文件。
            env: Object.assign({}, process.env, {
              HTTP_PROXY: process.env.HTTP_PROXY || '',
              HTTPS_PROXY: process.env.HTTPS_PROXY || '',
              NO_PROXY: process.env.NO_PROXY || '',
            }),
          },
        }) + '\n'
      );
    });
    let buf = '';
    c.setEncoding('utf8');
    c.on('data', (d) => {
      buf += d;
      const i = buf.indexOf('\n');
      if (i === -1) return;
      const line = buf.slice(0, i);
      c.end();
      // sidecar 会先回 session.create 结果，随后可能回 session.exited
      try {
        const msg = JSON.parse(line);
        if (msg.error) reject(new Error(msg.error.message || 'session.create 失败'));
        else resolve(msg.result || {});
      } catch {
        resolve({});
      }
    });
    c.on('error', reject);
    setTimeout(() => reject(new Error('sidecar 响应超时')), BOOTSTRAP_TIMEOUT_MS);
  });
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === '--receiver') {
    runAsBootstrapReceiver(argv[1]);
    return;
  }

  const sessionPath = argv[0];
  if (!sessionPath) {
    process.stderr.write('用法: node wb_session_token.js <会话文件>\n');
    process.exit(1);
  }

  const controlPipe = findSidecarControlPipe();
  const relayPipe = makeRelayPipe();
  const relay = createRelay(relayPipe);
  let bootLine;
  try {
    await relay.listen();
    await requestBootstrap(controlPipe, relayPipe);
    bootLine = await relay.promise;
  } finally {
    relay.close();
  }

  const boot = JSON.parse(bootLine).bootstrap;
  if (!boot || !boot.symmetricKey) {
    throw new Error('未捕获到凭据 bootstrap（sidecar 可能未持有会话密钥）');
  }
  const sk = boot.symmetricKey;
  const key = Buffer.from(sk.keyBase64, 'base64');
  if (key.length !== 32 || deriveAtRestKeyId(key) !== sk.keyId) {
    throw new Error('at-rest 密钥校验失败');
  }

  const session = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
  const auth = session.auth || {};
  const account = session.account || {};

  const out = {
    uid: account.uid || '',
    nickname: '',
    accessToken: '',
    refreshToken: '',
    domain: auth.domain || '',
    expiresAt: auth.expiresAt || 0,
    refreshExpiresAt: auth.refreshExpiresAt || 0,
  };
  for (const field of ['accessToken', 'refreshToken']) {
    const v = auth[field];
    if (v && typeof v === 'object' && v.$wbEncrypted) {
      out[field] = openEnvelope(v, key);
    } else if (typeof v === 'string') {
      out[field] = v;
    }
  }
  if (account.nickname && typeof account.nickname === 'object' && account.nickname.$wbEncrypted) {
    out.nickname = openEnvelope(account.nickname, key);
  } else if (typeof account.nickname === 'string') {
    out.nickname = account.nickname;
  }

  // 明文令牌只经 stdout 交给调用方，绝不写文件
  process.stdout.write(JSON.stringify(out) + '\n');
}

main().catch((e) => {
  process.stderr.write(String(e && e.message ? e.message : e) + '\n');
  process.exit(2);
});
