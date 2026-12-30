// データの保存を担当するファイルです。
// 保存先はブラウザ内の IndexedDB です。画面の表示は app.js が担当します。
const PortalStorage = (() => {
  'use strict';

  const DB_NAME = 'personal-portal';
  const DB_VERSION = 2;
  const STORES = ['sites', 'pages', 'categories', 'backgrounds', 'settings'];
  const OUTBOX = 'outbox'; // 同期を使うとき、クラウドへまだ送っていない変更の一覧
  const SYNCED_SETTINGS = ['favicons', 'cardTransparency', 'shortNames']; // 端末どうしでそろえる設定。ほかの設定は端末ごとです。

  let db = null;

  function open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        for (const store of [...STORES, OUTBOX]) {
          if (!request.result.objectStoreNames.contains(store)) {
            request.result.createObjectStore(store, { keyPath: ['settings', OUTBOX].includes(store) ? 'key' : 'id' });
          }
        }
      };
      request.onsuccess = () => {
        db = request.result;
        db.onversionchange = () => db.close();
        resolve();
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('別のタブがデータを使用中です'));
    });
  }

  // すべてのデータを読み出します。
  function readAll() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES, 'readonly');
      const requests = STORES.map((store) => tx.objectStore(store).getAll());
      tx.oncomplete = () => {
        const [sites, pages, categories, backgrounds, settingRows] = requests.map((r) => r.result);
        const settings = Object.fromEntries(settingRows.map((row) => [row.key, row.value]));
        resolve({ sites, pages, categories, backgrounds, settings });
      };
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  // 他のタブでデータが変わったかを調べるための番号です。
  function readRevision() {
    return new Promise((resolve, reject) => {
      const request = db.transaction('settings').objectStore('settings').get('revision');
      request.onsuccess = () => resolve(request.result?.value ?? 0);
      request.onerror = () => reject(request.error);
    });
  }

  const keyOf = (store, value) => (store === 'settings' ? value.key : value.id);
  const isSynced = (store, id) => store !== 'settings' || SYNCED_SETTINGS.includes(id);

  // 画像は大きさと種類で、それ以外は中身で比べます。
  function isSame(a, b) {
    if (!a || !b) return a === b;
    const text = ({ blob, ...rest }) => JSON.stringify([Object.entries(rest).sort(([x], [y]) => (x < y ? -1 : 1)), blob?.size, blob?.type]);
    return text(a) === text(b);
  }

  // 複数の変更をまとめて保存します。途中で失敗した場合は、すべて元のままになります。
  // prepare には今の内容が渡され、行いたい変更の一覧を返します。中身が変わらない項目は書き込みません。
  function transact(prepare, { record = true } = {}) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction([...STORES, OUTBOX], 'readwrite');
      let changed = false;
      let visible = false; // 画面に関わる変更があったか
      let failure = null;
      tx.oncomplete = () => resolve(visible);
      tx.onerror = tx.onabort = () => reject(failure ?? tx.error);

      const current = {};
      const names = [...STORES, OUTBOX];
      const requests = names.map((store) => tx.objectStore(store).getAll());
      requests.at(-1).onsuccess = () => {
        try {
          names.forEach((store, index) => {
            current[store] = new Map(requests[index].result.map((value) => [store === OUTBOX ? value.key : keyOf(store, value), value]));
          });
          const next = new Map(); // 「種類/番号」ごとの、最後の状態
          for (const change of prepare(current)) {
            const { store } = change;
            if (change.clear) current[store].forEach((_, id) => next.set(`${store}/${id}`, { store, id, value: undefined }));
            else if (change.put) next.set(`${store}/${keyOf(store, change.put)}`, { store, id: keyOf(store, change.put), value: change.put });
            else next.set(`${store}/${change.delete}`, { store, id: change.delete, value: undefined });
          }
          const linked = next.get('settings/syncUser')?.value?.value ?? current.settings.get('syncUser')?.value;
          const changedAt = Date.now();
          for (const [key, { store, id, value }] of next) {
            if (isSame(current[store].get(id), value)) continue;
            if (value) tx.objectStore(store).put(value);
            else tx.objectStore(store).delete(id);
            changed = true;
            if (key !== 'settings/syncCursor') visible = true;
            if (record && linked && isSynced(store, id)) tx.objectStore(OUTBOX).put({ key, store, id, changedAt });
          }
          if (visible) tx.objectStore('settings').put({ key: 'revision', value: (current.settings.get('revision')?.value ?? 0) + 1 });
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
    });
  }

  // changes の例: [{ store: 'pages', put: page }, { store: 'pages', delete: id }, { store: 'pages', clear: true }]
  const write = (changes) => transact(() => changes);

  // ===== 同期のための読み書き（sync.js から使います） =====

  // まだ送っていない変更を、今の内容と一緒に返します。内容がないものは削除された項目です。
  function readOutbox() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction([...STORES, OUTBOX]);
      const result = [];
      tx.oncomplete = () => resolve(result);
      tx.onerror = tx.onabort = () => reject(tx.error);
      tx.objectStore(OUTBOX).getAll().onsuccess = (event) => {
        for (const entry of event.target.result) {
          tx.objectStore(entry.store).get(entry.id).onsuccess = (found) => result.push({ ...entry, value: found.target.result ?? null });
        }
      };
    });
  }

  // 送り終えた変更を一覧から消します。送っている間にまた変わったものは残します。
  function clearOutbox(entries) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OUTBOX, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
      const store = tx.objectStore(OUTBOX);
      for (const { key, changedAt } of entries) {
        store.get(key).onsuccess = (event) => {
          if (event.target.result?.changedAt === changedAt) store.delete(key);
        };
      }
    });
  }

  // クラウドの変更を取り込みます。この端末でもっと新しく変えた項目は、そのままにします。
  function applyRemote(remotes, cursor) {
    return transact((current) => [
      ...remotes
        .filter(({ store, id, changedAt }) => STORES.includes(store) && isSynced(store, id) && !(current[OUTBOX].get(`${store}/${id}`)?.changedAt > changedAt))
        .map(({ store, id, value }) => (value ? { store, put: value } : { store, delete: id })),
      { store: 'settings', put: { key: 'syncCursor', value: Math.max(cursor, current.settings.get('syncCursor')?.value ?? 0) } },
    ], { record: false }).then(async (changed) => {
      // 古くなった未送信の変更で、クラウドの新しい内容を上書きしないようにします。
      const outbox = new Map((await readOutbox()).map((entry) => [entry.key, entry]));
      const stale = remotes.map(({ store, id, changedAt }) => ({ entry: outbox.get(`${store}/${id}`), changedAt }))
        .filter(({ entry, changedAt }) => entry && entry.changedAt <= changedAt).map(({ entry }) => entry);
      if (stale.length) await clearOutbox(stale);
      return changed;
    });
  }

  // 同期を始める準備をします。uploadAll なら端末の内容をすべて送り、replaceWith なら端末の内容を入れ替えます。
  async function startSync(userId, { uploadAll = false, replaceWith = null }) {
    await clearOutbox(await readOutbox());
    const contents = ['sites', 'pages', 'categories', 'backgrounds'];
    await transact(() => [
      ...(replaceWith ? contents.map((store) => ({ store, clear: true })) : []),
      ...(replaceWith ?? []).map(({ store, value }) => ({ store, put: value })),
      { store: 'settings', put: { key: 'syncUser', value: userId } },
      { store: 'settings', put: { key: 'syncCursor', value: 0 } },
    ], { record: false });
    if (!uploadAll) return;
    const all = await readAll();
    const entries = [
      ...contents.flatMap((store) => all[store].map(({ id }) => ({ store, id }))),
      ...SYNCED_SETTINGS.filter((key) => key in all.settings).map((id) => ({ store: 'settings', id })),
    ];
    await new Promise((resolve, reject) => {
      const tx = db.transaction(OUTBOX, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
      for (const { store, id } of entries) tx.objectStore(OUTBOX).put({ key: `${store}/${id}`, store, id, changedAt: Date.now() });
    });
  }

  // ===== URLの確認 =====

  // 入力されたURLを整えます。http と https 以外など、使えないURLなら null を返します。
  function cleanUrl(text) {
    const trimmed = String(text ?? '').trim();
    if (!trimmed || /\s/.test(trimmed)) return null;
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  // ===== バックアップ =====

  const BACKUP_APP = 'personal-portal';
  const BACKUP_VERSION = 1;

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    const match = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,(.+)$/.exec(dataUrl ?? '');
    if (!match) return null;
    try {
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: match[1] });
    } catch {
      return null;
    }
  }

  // バックアップ用のファイルを作ります。背景画像は文字に変換して、同じファイルに入れます。
  async function createBackup(state, includeImages) {
    const { favicons = true, cardTransparency, fixedBackgroundId = null } = state.settings;
    const backup = {
      app: BACKUP_APP,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      settings: { favicons, cardTransparency, fixedBackgroundId: includeImages ? fixedBackgroundId : null },
      categories: state.categories,
      sites: state.sites,
      pages: state.pages,
    };
    if (includeImages) {
      backup.backgrounds = [];
      for (const { blob, ...background } of state.backgrounds) {
        backup.backgrounds.push({ ...background, data: await blobToDataUrl(blob) });
      }
    }
    return new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  }

  // 読み込んだファイルの中身を確認し、このアプリで使える形だけを取り出します。
  // 使えないファイルなら、理由を伝えるエラーになります。
  function parseBackup(text) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new Error('ファイルが壊れているか、JSON形式ではありません。');
    }
    if (raw?.app !== BACKUP_APP || ![raw.categories, raw.sites, raw.pages].every(Array.isArray)) {
      throw new Error('このポータルのバックアップファイルではありません。');
    }
    if (raw.version > BACKUP_VERSION) throw new Error('新しい版のポータルで作られたファイルのため、読み込めません。');

    const textOf = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
    const numberOf = (value, fallback) => (Number.isFinite(value) ? value : fallback);
    const transparencyOf = (value) => (Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : undefined);
    // 番号（id）と名前があるものだけを残し、同じ番号の重複を取り除きます。
    const valid = (items) => {
      const seen = new Set();
      return items.filter((item) => {
        if (typeof item?.id !== 'string' || !item.id || !textOf(item.name, 60) || seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
    };

    const categories = valid(raw.categories).map((item, index) => ({
      id: item.id, name: textOf(item.name, 60), view: item.view === 'list' ? 'list' : 'card',
      order: numberOf(item.order, index + 1), collapsed: item.collapsed === true,
    }));
    const sites = valid(raw.sites).map((item) => ({ id: item.id, name: textOf(item.name, 60) }));
    const categoryIds = new Set(categories.map((item) => item.id));
    const siteIds = new Set(sites.map((item) => item.id));
    const pages = valid(raw.pages).filter((item) => siteIds.has(item.siteId) && categoryIds.has(item.categoryId) && cleanUrl(item.url))
      .map((item, index) => ({
        id: item.id, siteId: item.siteId, categoryId: item.categoryId, name: textOf(item.name, 60), url: cleanUrl(item.url),
        ...(textOf(item.title, 300) && { title: textOf(item.title, 300) }),
        memo: textOf(item.memo, 1000), favorite: item.favorite === true,
        order: numberOf(item.order, index + 1), favoriteOrder: numberOf(item.favoriteOrder, index + 1),
      }));
    const hasImages = Array.isArray(raw.backgrounds);
    const backgrounds = hasImages ? valid(raw.backgrounds)
      .map((item) => ({ id: item.id, name: textOf(item.name, 60), cardTransparency: transparencyOf(item.cardTransparency), target: ['pc', 'phone'].includes(item.target) ? item.target : 'both', addedAt: numberOf(item.addedAt, 0), blob: dataUrlToBlob(item.data) }))
      .filter((item) => item.blob) : [];
    const fixed = raw.settings?.fixedBackgroundId;
    return {
      categories,
      sites,
      pages,
      backgrounds,
      hasImages,
      skipped: raw.pages.length - pages.length + (hasImages ? raw.backgrounds.length - backgrounds.length : 0),
      settings: {
        favicons: raw.settings?.favicons !== false,
        cardTransparency: transparencyOf(raw.settings?.cardTransparency),
        fixedBackgroundId: backgrounds.some((item) => item.id === fixed) ? fixed : null,
      },
    };
  }

  return { open, readAll, readRevision, write, readOutbox, clearOutbox, applyRemote, startSync, cleanUrl, createBackup, parseBackup };
})();
