// 端末どうしの自動同期を担当するファイルです（Firebaseを使います）。
//
// 仕組み:
// - データの本体は、これまでどおり端末の中（storage.js）にあります。通信できないときも使えます。
// - 変更した項目は「未送信の一覧（outbox）」に記録され、通信できるときにクラウドへ送ります。
// - クラウド側の変更は、前回受け取った時刻より新しいものだけを受け取ります。
// - 同じ項目を2台で変えたときは、あとから変えたほうを残します。
const PortalSync = (() => {
  'use strict';

  const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
  const MAX_IMAGE_BYTES = 900_000; // クラウドに保存できる1項目の上限（約1MB）に収めます。
  const BATCH_SIZE = 100;
  const BATCH_BYTES = 5_000_000;
  const PULL_OVERLAP_MS = 10_000; // 受け取りもれを防ぐため、少し前の分から確認します。
  const RETRY_MS = 30_000;
  const SEND_ORDER = ['settings', 'categories', 'sites', 'backgrounds', 'pages'];

  const configured = typeof FIREBASE_CONFIG === 'object' && FIREBASE_CONFIG !== null;
  let sdk = null;
  let auth = null;
  let firestore = null;
  let user = null;
  let stopListening = null;
  let received = false; // クラウドの最新の内容を受け取り終えたか
  let retryTimer;
  let sending = false;
  let sendAgain = false;
  let queue = Promise.resolve(); // 受け取った変更を1つずつ順番に処理します。
  let handlers = { onStatus() {}, onRemoteChange() {}, chooseFirstSync() {} };
  let status = { state: 'signed-out', email: '', message: '' };

  function setStatus(state, message = '') {
    status = { state, email: user?.email ?? '', message };
    handlers.onStatus(status);
  }

  async function loadSdk() {
    if (sdk) return;
    const [app, authModule, firestoreModule] = await Promise.all(
      ['app', 'auth', 'firestore'].map((name) => import(`${SDK}/firebase-${name}.js`)));
    const instance = app.initializeApp(FIREBASE_CONFIG);
    auth = authModule.getAuth(instance);
    firestore = firestoreModule.getFirestore(instance);
    if (FIREBASE_CONFIG.emulator) { // 開発時の動作確認用
      authModule.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      firestoreModule.connectFirestoreEmulator(firestore, '127.0.0.1', 8080);
    }
    sdk = { ...authModule, ...firestoreModule };
  }

  const items = () => sdk.collection(firestore, 'users', user.uid, 'items');
  const documentId = (store, id) => `${store}_${id}`;

  // ===== 画像と項目の変換 =====

  async function shrinkImage(blob) {
    if (blob.size <= MAX_IMAGE_BYTES) return blob;
    const bitmap = await createImageBitmap(blob);
    try {
      for (const [size, quality] of [[2560, 0.8], [2560, 0.65], [1920, 0.75], [1920, 0.55], [1280, 0.6], [1280, 0.35]]) {
        const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const result = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', quality); });
        if (result && result.size <= MAX_IMAGE_BYTES) return result;
      }
    } finally {
      bitmap.close();
    }
    throw new Error('画像を小さくできませんでした');
  }

  async function toCloud(store, value) {
    if (store !== 'backgrounds') return { data: JSON.stringify(value) };
    const { blob, ...rest } = value;
    const small = await shrinkImage(blob);
    const bytes = new Uint8Array(await small.arrayBuffer());
    return { data: JSON.stringify(rest), image: sdk.Bytes.fromUint8Array(bytes), imageType: small.type, size: bytes.length };
  }

  function fromCloud(remote) {
    const value = JSON.parse(remote.data);
    if (remote.image) value.blob = new Blob([remote.image.toUint8Array()], { type: remote.imageType });
    return value;
  }

  // ===== 送る =====

  // クラウドにもっと新しい変更があれば、上書きせずにそちらを残します。
  // 圏外で変えた古い内容が、つながった瞬間に新しい内容を消してしまうのを防ぎます。
  async function sendGroup(group) {
    await sdk.runTransaction(firestore, async (transaction) => {
      const references = group.map(({ entry }) => sdk.doc(items(), documentId(entry.store, entry.id)));
      const existing = await Promise.all(references.map((reference) => transaction.get(reference)));
      group.forEach(({ entry, content }, index) => {
        const { store, id, changedAt, value } = entry;
        if (existing[index].exists() && existing[index].data().changedAt > changedAt) return;
        transaction.set(references[index], { store, id, changedAt, deleted: !value, ...content, syncedAt: sdk.serverTimestamp() });
      });
    });
    await PortalStorage.clearOutbox(group.map(({ entry }) => entry));
  }

  async function send() {
    if (!user || !received) return;
    if (sending) {
      sendAgain = true;
      return;
    }
    sending = true;
    try {
      do {
        sendAgain = false;
        const entries = await PortalStorage.readOutbox();
        if (!entries.length) break;
        if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'unavailable' });
        setStatus('syncing');
        // 参照先のカテゴリやサイトが先に届き、削除は最後になる順番で送ります。
        const rank = (entry) => (entry.value ? 0 : 10) + SEND_ORDER.indexOf(entry.store);
        entries.sort((a, b) => rank(a) - rank(b));
        let group = [];
        let bytes = 0;
        const flush = async () => {
          if (group.length) await sendGroup(group);
          group = [];
          bytes = 0;
        };
        for (const entry of entries) {
          const { size = 0, ...content } = entry.value ? await toCloud(entry.store, entry.value) : { data: null };
          if (group.length >= BATCH_SIZE || bytes + size > BATCH_BYTES) await flush();
          group.push({ entry, content });
          bytes += size;
        }
        await flush();
      } while (sendAgain);
      if (user) setStatus('synced');
    } catch (error) {
      reportError(error);
    } finally {
      sending = false;
    }
  }

  // ===== 受け取る =====

  async function listen() {
    const { syncCursor = 0 } = (await PortalStorage.readAll()).settings;
    const since = sdk.Timestamp.fromMillis(Math.max(0, syncCursor - PULL_OVERLAP_MS));
    stopListening = sdk.onSnapshot(
      sdk.query(items(), sdk.where('syncedAt', '>', since), sdk.orderBy('syncedAt')),
      { includeMetadataChanges: true },
      (snapshot) => { queue = queue.then(() => receive(snapshot)).catch(reportError); },
      reportError);
  }

  async function receive(snapshot) {
    if (!user) return;
    const changes = snapshot.docChanges().filter((change) => change.type !== 'removed' && !change.doc.metadata.hasPendingWrites).map((change) => change.doc.data());
    if (changes.length) {
      const cursor = changes.at(-1).syncedAt.toMillis();
      const changed = await PortalStorage.applyRemote(changes.map((remote) => ({
        store: remote.store, id: remote.id, changedAt: remote.changedAt, value: remote.deleted ? null : fromCloud(remote),
      })), cursor);
      if (changed) await handlers.onRemoteChange();
    }
    if (!snapshot.metadata.fromCache && !received) {
      received = true;
      setStatus('synced');
    }
    if (received) await send();
  }

  // この端末を、初めてこのアカウントにつなぐときの処理です。
  async function firstSync() {
    const existing = await sdk.getDocsFromServer(sdk.query(items(), sdk.where('store', 'in', ['pages', 'categories', 'backgrounds']), sdk.limit(1)));
    const local = await PortalStorage.readAll();
    let mode = 'upload';
    if (!existing.empty) {
      const onlySamples = local.backgrounds.length === 0 && local.pages.every((page) => page.sample) && local.categories.every((category) => category.sample);
      mode = onlySamples ? 'download' : await handlers.chooseFirstSync();
      if (!mode) return false;
    }
    if (mode === 'upload') {
      await PortalStorage.startSync(user.uid, { uploadAll: true });
      return true;
    }
    // クラウドの内容を受け取ります。merge のときは、そのあとにこの端末の分を足します。
    const snapshot = await sdk.getDocsFromServer(items());
    const remotes = snapshot.docs.map((item) => item.data()).filter((remote) => !remote.deleted)
      .map((remote) => ({ store: remote.store, value: fromCloud(remote) }));
    await PortalStorage.startSync(user.uid, { replaceWith: remotes });
    await handlers.onRemoteChange();
    if (mode === 'merge') await handlers.mergeLocal(local);
    return true;
  }

  async function connect(newUser) {
    disconnect();
    user = newUser;
    if (!user) {
      setStatus('signed-out');
      return;
    }
    setStatus('syncing');
    try {
      const { settings } = await PortalStorage.readAll();
      if (settings.syncUser !== user.uid && !await firstSync()) {
        await sdk.signOut(auth);
        return;
      }
      if (user === newUser) await listen();
    } catch (error) {
      reportError(error);
    }
  }

  function disconnect() {
    stopListening?.();
    stopListening = null;
    received = false;
  }

  // ===== ログイン =====

  function describe(error) {
    const messages = {
      'auth/invalid-credential': 'メールアドレスかパスワードが違います。',
      'auth/invalid-email': 'メールアドレスの形が正しくありません。',
      'auth/user-disabled': 'このアカウントは止められています。',
      'auth/too-many-requests': '失敗が続いたため、一時的に止められています。しばらくしてからお試しください。',
      'auth/network-request-failed': '通信できません。インターネットの接続を確認してください。',
      'permission-denied': 'クラウドのデータを読む許可がありません。Firebaseのルールの設定を確認してください。',
      'resource-exhausted': '今日の無料枠を使い切りました。変更は端末に残っていて、明日以降に自動で送られます。',
      unavailable: '通信できません。つながったら自動で送ります。',
    };
    return messages[error?.code] ?? '同期できませんでした。変更は端末に残っています。';
  }

  function reportError(error) {
    clearTimeout(retryTimer);
    if (error?.code === 'unavailable') {
      setStatus('offline', describe(error));
      retryTimer = setTimeout(retry, RETRY_MS);
      return;
    }
    console.error(error);
    setStatus('error', describe(error));
  }

  async function start(newHandlers) {
    handlers = newHandlers;
    if (!configured) return;
    window.addEventListener('online', retry);
    try {
      await loadSdk();
      sdk.onAuthStateChanged(auth, connect);
    } catch (error) {
      sdk = null;
      reportError({ code: 'unavailable', cause: error });
    }
  }

  // 通信が戻ったときや、画面に戻ってきたときに、途中だった同期をやり直します。
  async function retry() {
    if (!configured) return;
    if (!sdk) await start(handlers);
    else if (user && ['error', 'offline'].includes(status.state)) await connect(user);
  }

  async function signIn(email, password) {
    try {
      await loadSdk();
      await sdk.signInWithEmailAndPassword(auth, email, password);
      return '';
    } catch (error) {
      return describe(error);
    }
  }

  return { configured, start, send, retry, signIn, signOut: () => sdk?.signOut(auth), getStatus: () => status };
})();
