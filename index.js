// Altare sing-box: VLESS + Hysteria2 + TUIC
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const SB_VERSION = '1.12.1';
const SB_URL = `https://github.com/SagerNet/sing-box/releases/download/v${SB_VERSION}/sing-box-${SB_VERSION}-linux-amd64.tar.gz`;
const HOST = process.env.SERVER_HOST || 'sg-sgp08.altare.global';
const PORT = parseInt(process.env.SERVER_PORT || '38276', 10);
const HY2_PORT = parseInt(process.env.HY2_PORT || '38310', 10);
const SOCKS_PORT = parseInt(process.env.SOCKS_PORT || '38311', 10);
const DIR = __dirname;
function log(...a) { console.log('[node]', ...a); }
function sh(cmd) { return execSync(cmd, { stdio: 'pipe', timeout: 120000 }).toString(); }
function getUUID() {
  const f = path.join(DIR, 'uuid.txt');
  if (fs.existsSync(f)) { const u = fs.readFileSync(f, 'utf8').trim(); if (u) return u; }
  const u = crypto.randomUUID(); fs.writeFileSync(f, u + '\n'); return u;
}
function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, { headers: { 'User-Agent': 'node' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return download(res.headers.location, dest).then(resolve, reject);
      if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
      res.pipe(file); file.on('finish', () => { file.close(); resolve(); });
    }).on('error', reject);
  });
}
async function ensureSingBox() {
  const bin = path.join(DIR, 'sing-box');
  if (fs.existsSync(bin)) return bin;
  const tgz = path.join(DIR, 'sing-box.tar.gz');
  try { sh(`curl -fsSL --max-time 120 -o "${tgz}" "${SB_URL}"`); } catch (e) { await download(SB_URL, tgz); }
  sh(`tar -xzf "${tgz}" -C "${DIR}"`);
  fs.copyFileSync(path.join(DIR, `sing-box-${SB_VERSION}-linux-amd64`, 'sing-box'), bin);
  fs.chmodSync(bin, 0o755); return bin;
}
function ensureCert() {
  const cert = path.join(DIR, 'cert.pem'); const key = path.join(DIR, 'key.pem');
  if (!(fs.existsSync(cert) && fs.existsSync(key))) {
    sh(`openssl req -x509 -newkey rsa:2048 -nodes -keyout "${key}" -out "${cert}" -days 3650 -subj "/CN=${HOST}"`);
  }
  return { cert, key };
}
function writeConfig(uuid) {
  const { cert, key } = ensureCert();
  const cfg = { log: { level: 'info' }, inbounds: [
    { type: 'vless', tag: 'vless-in', listen: '0.0.0.0', listen_port: PORT, users: [{ uuid, flow: '' }] },
    { type: 'hysteria2', tag: 'hy2-in', listen: '0.0.0.0', listen_port: HY2_PORT, users: [{ password: uuid }], tls: { enabled: true, server_name: HOST, certificate_path: cert, key_path: key } },
    { type: 'tuic', tag: 'tuic-in', listen: '0.0.0.0', listen_port: SOCKS_PORT, users: [{ uuid, password: uuid }], congestion_control: 'bbr', tls: { enabled: true, server_name: HOST, alpn: ['h3'], certificate_path: cert, key_path: key } },
  ], outbounds: [{ type: 'direct', tag: 'direct' }] };
  fs.writeFileSync(path.join(DIR, 'sb-config.json'), JSON.stringify(cfg, null, 2));
  const lines = [
    `vless://${uuid}@${HOST}:${PORT}?encryption=none&security=none&type=tcp#Altare-VLESS`,
    `hysteria2://${uuid}@${HOST}:${HY2_PORT}?insecure=1&sni=${HOST}#Altare-Hy2`,
    `tuic://${uuid}:${uuid}@${HOST}:${SOCKS_PORT}?congestion_control=bbr&udp_relay_mode=native&alpn=h3&allow_insecure=1&sni=${HOST}#Altare-TUIC`,
  ];
  fs.writeFileSync(path.join(DIR, 'sub.txt'), lines.join('\n') + '\n');
  log('sub.txt 已写三条, 端口', PORT, HY2_PORT, SOCKS_PORT);
}
async function main() {
  const uuid = getUUID(); const bin = await ensureSingBox(); writeConfig(uuid);
  log('启动 sing-box');
  const sb = spawn(bin, ['run', '-c', path.join(DIR, 'sb-config.json')], { stdio: 'inherit' });
  sb.on('exit', (code) => { log('sing-box 退出', code); setTimeout(main, 3000); });
  sb.on('error', (e) => { log('启动失败', e.message); setTimeout(main, 3000); });
}
main().catch((e) => { log('致命错误', e); setTimeout(main, 5000); });
