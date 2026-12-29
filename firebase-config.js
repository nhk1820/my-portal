// 自動同期に使うFirebaseの設定です。null のままなら、同期を使わず端末の中だけに保存します。
// ここに書く値は公開されても問題のない「接続先の情報」です。データはログインと firestore.rules で守ります。
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDDQRLr9GHs8OL9s9A2rNyS9_LpDEwRy5M',
  authDomain: 'my-portal-34a08.firebaseapp.com',
  projectId: 'my-portal-34a08',
  storageBucket: 'my-portal-34a08.firebasestorage.app',
  messagingSenderId: '1036865431392',
  appId: '1:1036865431392:web:db59b9aab6aad936756005',
};
