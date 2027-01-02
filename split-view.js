// 分割ビュー（Chromeの拡張機能「配信分割ビュー」）との通信を担当するファイルです。画面の表示は app.js が担当します。
//
// 決まった命令だけを送ります。拡張機能がない端末では「つながりません」になるだけで、ポータルのほかの機能には影響しません。
const PortalSplitView = (() => {
  'use strict';

  const EXTENSION_ID = 'cdgmdpkckifkahaoidnoggnpbiinmnkd';
  const PROTOCOL = 1;
  const TIMEOUT_MS = 3000;
  const OPEN_TIMEOUT_MS = 8000; // 分割ビューの画面が開くまで待つ時間

  let status = { state: 'checking', version: '', features: [], busy: false };
  let handler = () => {};
  let checking = null;

  function update(changes) {
    status = { ...status, ...changes };
    handler(status);
  }

  // 命令を1つ送ります。失敗も決まった形で返すので、呼ぶ側で例外を気にする必要はありません。
  function send(type, timeout = TIMEOUT_MS) {
    return new Promise((resolve) => {
      const runtime = globalThis.chrome?.runtime;
      if (!runtime?.sendMessage) return resolve({ ok: false, error: 'missing' });
      const timer = setTimeout(() => resolve({ ok: false, error: 'noreply' }), timeout);
      const finish = (result) => {
        clearTimeout(timer);
        resolve(result);
      };
      try {
        runtime.sendMessage(EXTENSION_ID, { v: PROTOCOL, type }, (reply) => {
          if (runtime.lastError) finish({ ok: false, error: 'missing' });
          else finish(typeof reply?.ok === 'boolean' ? reply : { ok: false, error: 'noreply' });
        });
      } catch {
        finish({ ok: false, error: 'missing' });
      }
      return undefined;
    });
  }

  // 拡張機能があるか、どの命令に対応しているかを確かめます。
  function check() {
    checking ??= (async () => {
      const reply = await send('ping');
      const version = typeof reply.version === 'string' ? reply.version : '';
      const features = Array.isArray(reply.features) ? reply.features : [];
      let state = 'ready';
      if (!reply.ok) state = reply.error === 'missing' ? 'missing' : 'noreply';
      else if (reply.protocol !== PROTOCOL || !features.includes('openViewer')) state = 'outdated';
      update({ state, version, features });
      checking = null;
      return state === 'ready';
    })();
    return checking;
  }

  // 分割ビューを開きます。返事が来るまで次の命令は送りません。
  async function openViewer() {
    if (status.busy) return true;
    update({ busy: true });
    const reply = await send('openViewer', OPEN_TIMEOUT_MS);
    update({ busy: false });
    if (!reply.ok) await check();
    return reply.ok;
  }

  return { check, openViewer, getStatus: () => status, onChange: (callback) => { handler = callback; } };
})();
