// 画面の表示と操作を担当するファイルです。データの保存は storage.js が担当します。
//
// 基本の流れ: 操作する → save() で保存する → 読み直す → render() で画面を描き直す
(() => {
  'use strict';

  const UNCATEGORIZED = 'uncategorized'; // カテゴリを消したとき、残ったリンクが移る先
  const $ = (selector, root = document) => root.querySelector(selector);

  const isTouch = matchMedia('(pointer: coarse)').matches; // スマホなど、指で操作する端末かどうか

  const thisDevice = isTouch && Math.min(screen.width, screen.height) < 680 ? 'phone' : 'pc'; // 背景画像の使い分けに使います

  let state = { sites: [], pages: [], categories: [], backgrounds: [], settings: {} };
  let sortMode = false;
  let panelTab = 'menu';
  let query = ''; // 検索欄の文字

  // ===== 小さな道具 =====

  // HTMLの部品を作ります。文字は必ず文字として入るので、入力内容がHTMLとして動くことはありません。
  function h(tag, attributes = {}, ...children) {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value === false || value === null || value === undefined) continue;
      if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
      else if (name === 'value') element.value = value;
      else element.setAttribute(name, value === true ? '' : value);
    }
    element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
    return element;
  }

  const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const byOrder = (a, b) => a.order - b.order;
  const nextOrder = (items, key = 'order') => items.reduce((max, item) => Math.max(max, item[key] ?? 0), 0) + 1;
  const findById = (items, id) => items.find((item) => item.id === id);
  const siteOf = (page) => findById(state.sites, page.siteId) ?? { name: '' };
  const pagesIn = (categoryId) => state.pages.filter((page) => page.categoryId === categoryId).sort(byOrder);
  const favorites = () => state.pages.filter((page) => page.favorite).sort((a, b) => a.favoriteOrder - b.favoriteOrder);
  const sortedCategories = () => [...state.categories].sort(byOrder);

  // 大文字と小文字、全角と半角、ひらがなとカタカナの違いを無視して比べるための変換です。
  function normalize(text) {
    return text.normalize('NFKC').toLowerCase()
      .replace(/[\u30a1-\u30f6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
  }

  let toastTimer;
  function toast(message, isError = false) {
    const element = $('#toast');
    element.textContent = message;
    element.classList.toggle('error', isError);
    // 一度閉じて開き直すと、開いている編集画面よりも手前に出ます。
    if (element.matches(':popover-open')) element.hidePopover();
    element.showPopover();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.hidePopover(), isError ? 7000 : 3000);
  }

  // ===== 保存と読み直し =====

  async function reload() {
    state = await PortalStorage.readAll();
  }

  // 変更を保存して画面を描き直します。成功したら true を返します。
  async function save(changes, message) {
    try {
      await PortalStorage.write(changes);
      await reload();
      render();
      if (message) toast(message);
      PortalSync.send();
      return true;
    } catch (error) {
      console.error(error);
      const full = error?.name === 'QuotaExceededError';
      toast(full ? '保存できる容量が足りません。変更は保存されていません。' : '保存できませんでした。ページを再読み込みしてから、もう一度お試しください。', true);
      return false;
    }
  }

  const put = (store, value) => ({ store, put: value });
  const remove = (store, id) => ({ store, delete: id });
  const saveSetting = (key, value) => put('settings', { key, value });

  // ページが1つもなくなったサイトは、一緒に片付けます。
  function removeEmptySites(removedPages) {
    const removedIds = new Set(removedPages.map((page) => page.id));
    return [...new Set(removedPages.map((page) => page.siteId))]
      .filter((siteId) => !state.pages.some((page) => page.siteId === siteId && !removedIds.has(page.id)))
      .map((siteId) => remove('sites', siteId));
  }

  // 初めて開いたときに入れる見本です。
  function sampleData() {
    const changes = [saveSetting('started', true), saveSetting('shortNames', true)];
    const categories = [['動画', 'card'], ['調べもの', 'list']].map(([name, view], index) => {
      const category = { id: newId(), name, view, order: index + 1, collapsed: false, sample: true };
      changes.push(put('categories', category));
      return category;
    });
    const samples = [
      ['YouTube', 0, [['トップページ', 'https://www.youtube.com/', true], ['登録チャンネル', 'https://www.youtube.com/feed/subscriptions', true],
        ['再生リスト', 'https://www.youtube.com/feed/playlists'], ['YouTube Studio', 'https://studio.youtube.com/']]],
      ['Google', 1, [['検索', 'https://www.google.com/'], ['マップ', 'https://www.google.com/maps']]],
      ['Wikipedia', 1, [['日本語版', 'https://ja.wikipedia.org/']]],
    ];
    let order = 0;
    for (const [name, categoryIndex, pages] of samples) {
      const site = { id: newId(), name };
      changes.push(put('sites', site));
      for (const [pageName, url, favorite = false] of pages) {
        order += 1;
        changes.push(put('pages', {
          id: newId(), siteId: site.id, name: pageName, url, categoryId: categories[categoryIndex].id,
          memo: '', favorite, order, favoriteOrder: order, sample: true,
        }));
      }
    }
    return changes;
  }

  // ===== メイン画面 =====

  function render() {
    // 描き直したあとも、同じボタンを選んだ状態に戻します。
    const focusKey = document.activeElement?.dataset?.key;
    closeMenu();
    document.body.classList.toggle('sorting', sortMode);
    $('#sort-toggle').setAttribute('aria-pressed', sortMode);
    $('#sort-toggle').textContent = sortMode ? '並び替えを終了' : '並び替え';
    $('#sort-hint').hidden = !sortMode;
    $('#sort-hint').firstElementChild.textContent = isTouch
      ? '矢印のボタンでリンクを動かせます。カテゴリは「•••」から動かせます。別のカテゴリに移すときは、リンクの編集で選び直します。'
      : 'リンクやカテゴリをドラッグして動かせます。';
    renderMain();
    renderBackground();
    if ($('#panel').open) renderPanel();
    if (focusKey) $(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  function renderMain() {
    if (query) {
      $('#main').replaceChildren(searchSection());
      return;
    }
    $('#main').replaceChildren(...loginNotice(), favoriteSection(), ...sortedCategories().map(categorySection));
  }

  // 空白で区切った言葉を、すべて含むリンクを探します。
  function searchPages() {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    const categories = new Map(sortedCategories().map((category, index) => [category.id, { name: category.name, index }]));
    const readable = (url) => { try { return decodeURI(url); } catch { return url; } };
    return state.pages.filter((page) => {
      const text = normalize([siteOf(page).name, page.name, page.title ?? '', page.url, readable(page.url), page.memo, categories.get(page.categoryId)?.name ?? ''].join('\n'));
      return words.every((word) => text.includes(word));
    }).sort((a, b) => (categories.get(a.categoryId)?.index ?? 0) - (categories.get(b.categoryId)?.index ?? 0) || byOrder(a, b));
  }

  function searchSection() {
    const pages = searchPages();
    return h('section', { class: 'section glass', 'aria-label': '検索結果' },
      h('div', { class: 'section-head' },
        h('h2', {}, '検索結果 ', h('span', { class: 'count', role: 'status' }, `${pages.length}件`)),
        h('div', { class: 'section-tools' }, h('button', { type: 'button', class: 'button slim', onclick: clearSearch }, '検索をやめる'))),
      pages.length
        ? h('ul', { class: 'links' }, pages.map((page) => linkItem(page, 'result')))
        : h('p', { class: 'empty' }, `「${query}」に合うリンクはありません。`));
  }

  function clearSearch() {
    query = '';
    $('#search').value = '';
    render();
    $('#search').focus();
  }

  function favoriteSection() {
    const pages = favorites();
    return h('section', { class: 'section glass', 'aria-label': 'お気に入り' },
      h('div', { class: 'section-head' }, h('h2', {}, 'お気に入り ', h('span', { class: 'count' }, `${pages.length}件`))),
      pages.length
        ? h('ul', { class: 'links', 'data-list': 'favorite' }, pages.map((page) => linkItem(page, 'favorite')))
        : h('p', { class: 'empty' }, 'リンクの ☆ を押すと、ここに表示されます。'));
  }

  function categorySection(category) {
    const pages = pagesIn(category.id);
    const open = sortMode || !category.collapsed;
    return h('section', {
      class: 'section glass', 'aria-label': category.name, 'data-category': category.id,
      draggable: sortMode && !isTouch && 'true', 'data-drag': 'category',
    },
    h('div', { class: 'section-head' },
      h('h2', {}, h('button', {
        type: 'button', class: 'section-title', 'aria-expanded': String(open), title: open ? '折りたたむ' : '開く',
        'data-key': `fold-${category.id}`,
        onclick: () => !sortMode && save([put('categories', { ...category, collapsed: !category.collapsed })]),
      }, h('span', { class: 'arrow' }, '▼'), h('span', { class: 'name' }, category.name), h('span', { class: 'count' }, `${pages.length}件`))),
      h('div', { class: 'section-tools' },
        h('button', {
          type: 'button', class: 'icon-button', 'aria-label': `${category.name}のメニュー`, 'aria-haspopup': 'menu', 'data-key': `menu-${category.id}`,
          onclick: (event) => openMenu(event.currentTarget, categoryMenu(category)),
        }, '•••'))),
    open && (pages.length || sortMode
      ? h('ul', { class: `links ${category.view}`, 'data-list': 'page' }, pages.map((page) => linkItem(page, 'page')))
      : h('p', { class: 'empty' }, 'まだリンクがありません。右の「•••」から登録できます。')));
  }

  // kind は 'favorite'（お気に入り）、'page'（カテゴリ内）、'result'（検索結果）のどれかです。
  // トップページは、サイト名だけを表示します。ほかのページは、ページ名の下にサイト名を添えます。
  function displayNames(page, site) {
    const siteOnly = page.name === PortalNames.TOP_PAGE || normalize(page.name) === normalize(site.name);
    return siteOnly ? { main: site.name || page.name, sub: '' } : { main: page.name, sub: site.name };
  }

  function linkItem(page, kind) {
    const site = siteOf(page);
    const { main, sub } = displayNames(page, site);
    const details = [page.title || `${site.name}｜${page.name}`, page.memo && `メモ：${page.memo}`, page.url].filter(Boolean).join('\n');
    return h('li', {
      class: 'link', 'data-drag': kind, 'data-id': page.id, 'data-key': sortMode && `sort-${kind}-${page.id}`,
      draggable: sortMode && !isTouch && 'true', tabindex: sortMode && '0',
    },
    h('a', { href: page.url, target: '_blank', rel: 'noopener noreferrer', title: details, tabindex: sortMode && '-1' },
      favicon(page, site),
      h('span', { class: 'text' },
        h('span', { class: 'page' }, main),
        (sub || page.memo || kind === 'result') && h('span', { class: 'site' },
          [sub, kind === 'result' && findById(state.categories, page.categoryId)?.name].filter(Boolean).join(' ・ '),
          page.memo && kind !== 'result' && h('span', { class: 'memo-mark' }, 'メモ')),
        kind === 'result' && page.memo && h('span', { class: 'memo-line' }, page.memo))),
    sortMode && isTouch ? moveButtons(page, kind) : h('div', { class: 'link-tools' },
      h('button', {
        type: 'button', class: `icon-button star${page.favorite ? ' on' : ''}`, 'aria-pressed': String(page.favorite),
        'aria-label': `${main}をお気に入りに入れる`, title: page.favorite ? 'お気に入りから外す' : 'お気に入りに入れる',
        'data-key': `star-${kind}-${page.id}`, onclick: () => toggleFavorite(page),
      }, page.favorite ? '★' : '☆'),
      h('button', {
        type: 'button', class: 'icon-button', 'aria-label': `${main}のメニュー`, 'aria-haspopup': 'menu', 'data-key': `more-${kind}-${page.id}`,
        onclick: (event) => openMenu(event.currentTarget, [
          ['詳しく見る', () => showDetails(page)],
          ['編集', () => openLinkDialog({ page })],
          ['複製', () => duplicatePage(page)],
          ['削除', () => deletePage(page), { danger: true }],
        ]),
      }, '•••')));
  }

  // 指で並び替えるためのボタンです。
  function moveButtons(page, kind) {
    const button = (label, name, back) => h('button', {
      type: 'button', class: 'icon-button', 'aria-label': `${displayNames(page, siteOf(page)).main}を${name}`, 'data-key': `${back ? 'back' : 'forward'}-${kind}-${page.id}`,
      onclick: (event) => moveItem(event.currentTarget.closest('.link'), back),
    }, label);
    return h('div', { class: 'link-tools' }, button('◀', '前へ', true), button('▶', '後ろへ', false));
  }

  // 省略された名前やメモの全文を表示します。
  async function showDetails(page) {
    const category = findById(state.categories, page.categoryId)?.name ?? '';
    const text = [`サイト名：${siteOf(page).name}`, page.title && `元の題名：${page.title}`, `カテゴリ：${category}`, `URL：${page.url}`, page.memo && `\nメモ：\n${page.memo}`].filter(Boolean).join('\n');
    if (await ask(displayNames(page, siteOf(page)).main, text, [{ label: '編集', value: true }], '閉じる')) openLinkDialog({ page });
  }

  // ファビコンはGoogleの無料の仕組みから取得します。送るのはドメイン名（例：youtube.com）だけです。
  const faviconResults = new Map(); // ドメイン名 → 取得できたかどうか
  function favicon(page, site) {
    const letter = [...(site.name || page.name)][0].toUpperCase();
    const box = h('span', { class: 'favicon', 'aria-hidden': 'true' }, letter);
    const host = new URL(page.url).hostname;
    // 家庭内や社内だけのアドレスは、取得できないうえに外へ送る必要もないので、頭文字にします。
    const isPrivate = !host.includes('.') || /^[\d.]+$|^\[|\.(local|internal|lan|home|test)$/.test(host);
    if (state.settings.favicons === false || isPrivate || faviconResults.get(host) === false) return box;

    const image = h('img', { alt: '', referrerpolicy: 'no-referrer', draggable: 'false', src: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64` });
    image.hidden = !faviconResults.get(host);
    image.addEventListener('load', () => {
      // 見つからないとき、Googleは16ピクセルの地球の絵を返します。その場合は頭文字を使います。
      const found = image.naturalWidth > 16;
      faviconResults.set(host, found);
      if (found) image.hidden = false; else image.remove();
    });
    image.addEventListener('error', () => image.remove());
    box.append(image);
    return box;
  }

  // ===== メニュー =====

  let menuOwner = null;
  function openMenu(button, items) {
    const menu = $('#menu');
    if (menuOwner === button) return closeMenu();
    menuOwner = button;
    menu.replaceChildren(...items.map(([label, action, options = {}]) => h('button', {
      type: 'button', role: 'menuitem', class: options.danger && 'danger', disabled: options.disabled,
      onclick: () => { closeMenu(); action(); },
    }, label)));
    menu.hidden = false;
    const rect = button.getBoundingClientRect();
    const below = rect.bottom + 4;
    const y = below + menu.offsetHeight > innerHeight ? rect.top - menu.offsetHeight - 4 : below;
    menu.style.left = `${Math.max(8, rect.right - menu.offsetWidth) + scrollX}px`;
    menu.style.top = `${y + scrollY}px`;
    $('button:not(:disabled)', menu)?.focus();
  }
  function closeMenu(returnFocus = false) {
    if (returnFocus) menuOwner?.focus();
    $('#menu').hidden = true;
    menuOwner = null;
  }

  // ===== 入力画面と確認画面 =====

  // 確認画面を出し、押されたボタンの value を返します。閉じた場合は null です。
  function ask(title, text, buttons, cancelLabel = 'やめる') {
    const dialog = $('#confirm-dialog');
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    return new Promise((resolve) => {
      let answer = null;
      $('#confirm-actions').replaceChildren(
        h('button', { type: 'button', class: 'button', onclick: () => dialog.close() }, cancelLabel),
        ...buttons.map(({ label, value, className = 'primary' }) => h('button', {
          type: 'button', class: `button ${className}`, onclick: () => { answer = value; dialog.close(); },
        }, label)));
      dialog.addEventListener('close', () => resolve(answer), { once: true });
      dialog.showModal();
    });
  }
  const confirmDelete = (title, text) => ask(title, text, [{ label: '削除する', value: true, className: 'danger' }]);

  // 名前を1つ入力する画面です。onSave が文字を返したら、エラーとして表示します。
  let onNameSave = null;
  function openNameDialog({ title, label, value = '', onSave }) {
    const form = $('#name-form');
    $('#name-dialog-title').textContent = title;
    $('#name-label').textContent = label;
    form.elements.name.value = value;
    $('.form-error', form).textContent = '';
    onNameSave = onSave;
    $('#name-dialog').showModal();
    form.elements.name.select();
  }

  // ===== リンクの操作 =====

  let editingPage = null;
  function openLinkDialog({ page = null, categoryId = null, siteId = null } = {}) {
    const form = $('#link-form');
    form.reset();
    editingPage = page;
    $('#link-dialog-title').textContent = page ? 'リンクを編集' : 'リンクを追加';
    $('.form-error', form).textContent = '';
    $('#site-names').replaceChildren(...state.sites.map((site) => h('option', { value: site.name })));

    const categories = sortedCategories();
    if (!findById(categories, UNCATEGORIZED)) categories.push({ id: UNCATEGORIZED, name: '未分類' });
    form.elements.categoryId.replaceChildren(...categories.map((category) => h('option', { value: category.id }, category.name)));
    form.elements.categoryId.value = page?.categoryId ?? categoryId ?? categories[0].id;

    form.elements.siteName.value = page ? siteOf(page).name : findById(state.sites, siteId)?.name ?? '';
    if (page) {
      form.elements.url.value = page.url;
      form.elements.pageName.value = page.name;
      form.elements.memo.value = page.memo;
      form.elements.favorite.checked = page.favorite;
    }
    $('#open-bulk').hidden = Boolean(page);
    updateSiteQuestion();
    autoNames = { siteName: '', pageName: '' };
    $('#link-dialog').show();
    updateSide();
    $('#link-dialog').scrollTop = 0;
    form.elements[page ? 'pageName' : 'url'].focus();
  }

  // URLを入れたら、空いているサイト名とページ名に短い名前を入れます。手で入れた名前は変えません。
  let autoNames = { siteName: '', pageName: '' };
  function fillNames() {
    const { elements } = $('#link-form');
    const url = PortalStorage.cleanUrl(elements.url.value);
    if (editingPage || !url || !hostOf(url).includes('.')) return;
    const names = guessNames('', url);
    for (const key of ['siteName', 'pageName']) {
      if (elements[key].value.trim() && elements[key].value !== autoNames[key]) continue;
      elements[key].value = autoNames[key] = names[key];
    }
  }

  const findSiteByName = (name) => state.sites.find((site) => normalize(site.name) === normalize(name));

  // サイト名を書き換えたとき、全ページに反映するか、このページだけ分けるかを選べるようにします。
  function updateSiteQuestion() {
    const name = $('#link-form').elements.siteName.value.trim();
    const shared = editingPage && state.pages.some((page) => page.siteId === editingPage.siteId && page.id !== editingPage.id);
    const existing = findSiteByName(name);
    $('#site-rename').hidden = !(shared && name && !existing);
  }

  async function submitLink(event) {
    event.preventDefault();
    const { elements } = event.currentTarget;
    const showError = (message, field) => {
      $('.form-error', event.currentTarget).textContent = message;
      field.focus();
    };
    fillNames();
    const url = PortalStorage.cleanUrl(elements.url.value);
    const siteName = elements.siteName.value.trim();
    const pageName = elements.pageName.value.trim();
    if (!url) return showError('URLを確認してください。「https://」から始まるアドレスを入力します。', elements.url);
    if (!siteName) return showError('サイト名を入力してください。', elements.siteName);
    if (!pageName) return showError('ページ名を入力してください。', elements.pageName);

    const changes = [];
    const current = editingPage && findById(state.pages, editingPage.id);
    const currentSite = current && findById(state.sites, current.siteId);
    let site = findSiteByName(siteName);
    if (site && site === currentSite && site.name !== siteName) {
      site = { ...site, name: siteName }; // 大文字と小文字だけを直した場合など
      changes.push(put('sites', site));
    } else if (!site) {
      const rename = currentSite && ($('#site-rename').hidden || elements.siteChange.value === 'rename');
      site = { id: rename ? currentSite.id : newId(), name: siteName };
      changes.push(put('sites', site));
    }

    // 入力している間に、選んだカテゴリが削除されていたら「未分類」に入れます。
    const categoryId = findById(state.categories, elements.categoryId.value)?.id ?? UNCATEGORIZED;
    if (!findById(state.categories, categoryId)) changes.push(put('categories', uncategorized()));
    const favorite = elements.favorite.checked;
    const page = {
      id: current?.id ?? newId(),
      siteId: site.id,
      name: pageName,
      url,
      ...(current?.title && current.url === url && { title: current.title }),
      categoryId,
      memo: elements.memo.value.trim(),
      favorite,
      order: current?.categoryId === categoryId ? current.order : nextOrder(state.pages),
      favoriteOrder: favorite && current?.favorite ? current.favoriteOrder : nextOrder(state.pages, 'favoriteOrder'),
    };
    changes.push(put('pages', page));
    if (current && current.siteId !== site.id) changes.push(...removeEmptySites([current]));
    if (await save(changes, current ? 'リンクを保存しました' : 'リンクを追加しました')) $('#link-dialog').close();
  }

  const uncategorized = () => ({ id: UNCATEGORIZED, name: '未分類', view: 'list', order: nextOrder(state.categories), collapsed: false });

  function toggleFavorite(page) {
    return save([put('pages', { ...page, favorite: !page.favorite, favoriteOrder: nextOrder(state.pages, 'favoriteOrder') })],
      page.favorite ? 'お気に入りから外しました' : 'お気に入りに入れました');
  }

  // 複製したリンクは、元のリンクのすぐ後ろに入れます。
  function duplicatePage(page) {
    const { sample, before, ...original } = page;
    const copy = { ...original, id: newId(), name: `${page.name}のコピー`, favorite: false };
    const pages = pagesIn(page.categoryId);
    pages.splice(pages.findIndex((item) => item.id === page.id) + 1, 0, copy);
    return save(pages.map((item, index) => put('pages', { ...item, order: index + 1 })), 'リンクを複製しました');
  }

  async function deletePage(page) {
    if (!await confirmDelete('リンクを削除しますか？', `「${siteOf(page).name}｜${page.name}」を削除します。元には戻せません。`)) return;
    await save([remove('pages', page.id), ...removeEmptySites([page])], 'リンクを削除しました');
  }

  // ===== まとめて追加 =====

  const { hostOf } = PortalNames;

  // 題名とURLから、短いサイト名とページ名を作ります。登録済みのサイトなら、その名前にそろえます。
  function guessNames(title, url, shared) {
    const known = state.pages.find((page) => hostOf(page.url) === hostOf(url));
    const { siteName, pageName } = PortalNames.guess(title, url, { known: known && siteOf(known).name, shared });
    return { siteName: siteName.slice(0, 60), pageName: pageName.slice(0, 60) };
  }

  // ブラウザが書き出したブックマークのファイルを読みます。フォルダ名がカテゴリ名になります。
  function readBookmarks(html) {
    const page = new DOMParser().parseFromString(html, 'text/html');
    const topFolders = ['ブックマークバー', 'その他のブックマーク', 'モバイルのブックマーク', 'お気に入り', 'bookmarksbar', 'otherbookmarks', 'mobilebookmarks', 'favorites'].map(normalize);
    return [...page.querySelectorAll('dl a[href]')].map((link) => {
      const list = link.closest('dl');
      const heading = [...(list.parentElement?.children ?? [])].slice(0, [...list.parentElement.children].indexOf(list)).findLast((element) => element.tagName === 'H3');
      const folder = heading?.textContent.trim() ?? '';
      const isTop = !folder || heading.hasAttribute('personal_toolbar_folder') || topFolders.includes(normalize(folder).replace(/\s/g, ''));
      return { url: link.getAttribute('href'), title: link.textContent.trim(), category: isTop ? 'ブックマーク' : folder.slice(0, 60) };
    });
  }

  // 貼り付けた文字を1行ずつ読みます。「名前 URL」の形なら、名前も使います。
  function readPastedLinks(text, category) {
    return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const url = line.match(/https?:\/\/[^\s<>"'、。」）]+/i)?.[0];
      if (url) return { url, title: line.replace(url, '').replace(/^[\s,、・:：\-]+|[\s,、:：\-]+$/g, ''), category, typed: true };
      return { url: line.includes('.') ? line : '', title: '', category };
    });
  }

  // 取り込む前の一覧を作ります。使えないURLと、一覧の中で重なるURLは除きます。
  function prepareBulk(links) {
    const registered = new Set(state.pages.map((page) => page.url));
    const found = new Map();
    for (const link of links) {
      const url = PortalStorage.cleanUrl(link.url);
      if (url && !found.has(url)) found.set(url, { ...link, url });
    }
    const items = [...Map.groupBy(found.values(), ({ url }) => siteKeyOf(url)).values()].flatMap((members) => {
      const sharedName = findSharedName(members.map(({ title }) => title));
      return members.map(({ url, title, category, typed }) => {
        const exists = registered.has(url);
        const names = guessNames(title, url, sharedName);
        // URLと一緒に自分で書いた短い名前は、そのままページ名にします。
        if (typed && title && !PortalNames.isLong(title) && normalize(title) !== normalize(names.siteName)) names.pageName = title;
        return { url, title, category, exists, selected: !exists, ...names };
      });
    });
    return { items, skipped: links.length - items.length };
  }

  // 「動画1 - ニコニコ動画」「動画2 - ニコニコ動画」のように、題名の終わりに共通する名前を探します。
  function findSharedName(titles) {
    const endings = titles.map(PortalNames.split).filter((parts) => parts.length > 1).map((parts) => parts.at(-1));
    if (endings.length < 2) return undefined;
    const name = mostCommon(endings);
    return endings.filter((ending) => ending === name).length > titles.length / 2 ? name : undefined;
  }

  // 同じサイトかどうかを見分けるための名前です。スマホ用や短縮用のアドレスも、元のサイトと同じとみなします。
  const SHORT_HOSTS = { 'youtu.be': 'www.youtube.com' };
  function siteKeyOf(url) {
    const { host } = new URL(url);
    return (SHORT_HOSTS[host] ?? host).replace(/^(www|m|mobile|sp)\./, '');
  }

  const mostCommon = (values) => [...Map.groupBy(values, (value) => value)].sort((a, b) => b[1].length - a[1].length)[0][0];

  // 同じサイトのリンクを、トップページ1つにまとめた項目を作ります。
  function mergeSite(members) {
    const registered = new Set(state.pages.map((page) => page.url));
    const isTop = ({ url }) => new URL(url).pathname === '/' && !new URL(url).search;
    const isMain = ({ url }) => !/^(m|mobile|sp)\./.test(new URL(url).host);
    const top = members.find((item) => isTop(item) && isMain(item)) ?? members.find(isTop);
    const base = new URL((top ?? members.find((item) => isMain(item) && item.url.startsWith('https:')) ?? members.find(isMain) ?? members[0]).url);
    const url = `${base.protocol}//${SHORT_HOSTS[base.host] ?? base.host}/`;
    const exists = registered.has(url);
    return {
      url, exists, selected: !exists, members,
      category: top?.category ?? mostCommon(members.map((item) => item.category)),
      siteName: (top ?? { siteName: mostCommon(members.map((item) => item.siteName)) }).siteName,
      pageName: PortalNames.TOP_PAGE,
      title: top?.title,
    };
  }

  function openBulkDialog() {
    const dialog = $('#bulk-dialog');
    const error = h('p', { class: 'form-error', role: 'alert' });
    const textarea = h('textarea', { rows: '6', placeholder: 'https://www.example.com/\n会員ページ https://www.example.com/member' });
    const names = sortedCategories().map((category) => category.name);
    const select = h('select', {}, [...new Set([...names, '未分類'])].map((name) => h('option', { value: name }, name)));
    const next = () => {
      const result = prepareBulk(readPastedLinks(textarea.value, select.value));
      if (result.items.length) showBulkList(result);
      else error.textContent = 'URLが見つかりませんでした。1行に1つずつ貼り付けてください。';
    };
    $('#bulk-body').replaceChildren(
      h('div', { class: 'bulk-block' },
        h('h3', {}, 'ブックマークから取り込む'),
        h('p', {}, 'Chrome：アドレス欄に chrome://bookmarks と入力して開き、右上の「︙」→「ブックマークをエクスポート」を選びます。できたファイルを、下のボタンで選んでください。フォルダは、そのままカテゴリになります。'),
        h('button', { type: 'button', class: 'button primary', onclick: () => $('#bookmark-file').click() }, 'ブックマークのファイルを選ぶ')),
      h('div', { class: 'bulk-block' },
        h('h3', {}, 'URLを貼り付ける'),
        h('label', {}, '1行に1つずつ。URLの前に名前を書くと、ページ名になります。', textarea),
        h('label', {}, '入れるカテゴリ', select),
        h('button', { type: 'button', class: 'button', onclick: next }, '内容を確認する')),
      error,
      h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'button', onclick: () => dialog.close() }, 'やめる')));
    if (!dialog.open) dialog.showModal();
  }

  // 追加する前に、選んだり名前を直したりする画面です。
  function showBulkList({ items, skipped }) {
    const sites = Map.groupBy(items, (item) => siteKeyOf(item.url));
    const merged = new Map([...sites].filter(([, members]) => members.length > 1).map(([key, members]) => [key, mergeSite(members)]));
    const separate = new Set(); // まとめずに、1件ずつ並べるサイト
    const openCategories = new Set([items[0].category]);
    let merge = true;
    let visible = [];

    const isMerged = (key) => merge && merged.has(key) && !separate.has(key);
    const visibleItems = () => [...sites].flatMap(([key, members]) => (isMerged(key) ? [merged.get(key)] : members));

    const error = h('p', { class: 'form-error', role: 'alert' });
    const summary = h('p', { class: 'bulk-note', role: 'status' });
    const list = h('div', { class: 'bulk-list' });
    const addButton = h('button', { type: 'button', class: 'button primary', onclick: async () => {
      const selected = visible.filter((item) => item.selected);
      if (selected.some((item) => !item.siteName.trim() || !item.pageName.trim())) {
        error.textContent = 'サイト名かページ名が空のリンクがあります。入力するか、チェックを外してください。';
        return;
      }
      addButton.disabled = true;
      if (await saveBulk(selected)) $('#bulk-dialog').close();
      else addButton.disabled = false;
    } });
    let refreshers = [];
    const refresh = () => {
      refreshers.forEach((update) => update());
      const count = visible.filter((item) => item.selected).length;
      addButton.textContent = `選んだ${count}件を追加`;
      addButton.disabled = count === 0;
    };
    const setAll = (targets, selected) => {
      targets.forEach((item) => { item.selected = selected; });
      refresh();
    };

    // 行の右端です。まとめたサイトには「分ける」、分けたサイトの最初の行には「まとめる」を出します。
    function rowNote(item) {
      const key = siteKeyOf(item.url);
      const address = item.exists ? '登録済み' : item.url.replace(/^https?:\/\/(www\.)?/, '');
      const toggle = (label, action) => h('button', { type: 'button', class: 'button slim', onclick: () => { action(); draw(); } }, label);
      const split = () => {
        separate.add(key);
        item.members.forEach((member) => openCategories.add(member.category));
      };
      const join = () => {
        separate.delete(key);
        openCategories.add(merged.get(key).category);
      };
      return h('div', { class: 'bulk-side' },
        h('span', { class: 'row-name', title: item.url }, address),
        item.members && h('span', { class: 'bulk-merged' }, `${item.members.length}件を1つに`, toggle('分ける', split)),
        merge && separate.has(key) && sites.get(key)[0] === item && toggle(`${sites.get(key).length}件をまとめる`, join));
    }

    function draw() {
      const { scrollTop } = list;
      refreshers = [];
      visible = visibleItems();
      const groups = [...Map.groupBy(visible, (item) => item.category)].map(([category, members]) => {
        const groupCheck = h('input', { type: 'checkbox', 'aria-label': `${category}をすべて選ぶ`, onclick: (event) => event.stopPropagation(), onchange: (event) => setAll(members, event.target.checked) });
        const count = h('span', { class: 'count' });
        refreshers.push(() => {
          const selected = members.filter((item) => item.selected).length;
          groupCheck.checked = selected === members.length;
          groupCheck.indeterminate = selected > 0 && selected < members.length;
          count.textContent = `${members.length}件中${selected}件`;
        });
        const rows = members.map((item) => {
          const check = h('input', { type: 'checkbox', 'aria-label': `${item.siteName}の${item.pageName}を選ぶ`, onchange: (event) => { item.selected = event.target.checked; refresh(); } });
          refreshers.push(() => { check.checked = item.selected; });
          return h('div', { class: 'bulk-row' }, check,
            h('input', { type: 'text', maxlength: '60', 'aria-label': 'サイト名', value: item.siteName, oninput: (event) => { item.siteName = event.target.value; } }),
            h('input', { type: 'text', maxlength: '60', 'aria-label': 'ページ名', value: item.pageName, oninput: (event) => { item.pageName = event.target.value; } }),
            rowNote(item));
        });
        return h('details', {
          open: openCategories.has(category),
          ontoggle: (event) => (event.target.open ? openCategories.add(category) : openCategories.delete(category)),
        }, h('summary', {}, groupCheck, h('span', { class: 'row-name' }, category), count), rows);
      });
      list.replaceChildren(...groups);
      list.scrollTop = scrollTop;
      summary.textContent = `${items.length}件見つかりました。${visible.length < items.length ? `同じサイトをまとめて、${visible.length}件にしています。` : ''}左がサイト名、中央がページ名です。ここで直せます。${skipped > 0 ? `同じURLや、開けない形式の${skipped}件は除きました。` : ''}`;
      refresh();
    }

    $('#bulk-body').replaceChildren(
      summary,
      ...(merged.size > 0 ? [h('label', { class: 'check' },
        h('input', { type: 'checkbox', id: 'bulk-merge', checked: true, onchange: (event) => { merge = event.target.checked; draw(); } }),
        '同じサイトのページは、トップページ1つにまとめる')] : []),
      h('div', { class: 'bulk-tools' },
        h('button', { type: 'button', class: 'button slim', onclick: () => setAll(visible.filter((item) => !item.exists), true) }, 'すべて選ぶ'),
        h('button', { type: 'button', class: 'button slim', onclick: () => setAll(visible, false) }, 'すべて外す')),
      list,
      error,
      h('div', { class: 'dialog-actions' },
        h('button', { type: 'button', class: 'button', onclick: openBulkDialog }, '戻る'),
        addButton));
    draw();
  }

  function saveBulk(items) {
    const changes = [];
    const sites = new Map(state.sites.map((site) => [normalize(site.name), site.id]));
    const categories = new Map(state.categories.map((category) => [normalize(category.name), category.id]));
    const newCategoryIds = [];
    const pageIds = [];
    const order = nextOrder(state.pages);
    const favoriteOrder = nextOrder(state.pages, 'favoriteOrder');
    let categoryOrder = nextOrder(state.categories);
    items.forEach((item, index) => {
      const siteName = item.siteName.trim();
      const siteKey = normalize(siteName);
      if (!sites.has(siteKey)) {
        sites.set(siteKey, newId());
        changes.push(put('sites', { id: sites.get(siteKey), name: siteName }));
      }
      const categoryKey = normalize(item.category);
      if (!categories.has(categoryKey)) {
        const id = item.category === '未分類' ? UNCATEGORIZED : newId();
        categories.set(categoryKey, id);
        newCategoryIds.push(id);
        changes.push(put('categories', { id, name: item.category, view: 'list', order: categoryOrder, collapsed: false }));
        categoryOrder += 1;
      }
      const id = newId();
      pageIds.push(id);
      changes.push(put('pages', {
        id, siteId: sites.get(siteKey), name: item.pageName.trim(), url: item.url, categoryId: categories.get(categoryKey),
        ...(item.title && item.title !== item.pageName.trim() && { title: item.title.slice(0, 300) }),
        memo: '', favorite: false, order: order + index, favoriteOrder: favoriteOrder + index,
      }));
    });
    changes.push(saveSetting('lastBulk', { pageIds, categoryIds: newCategoryIds }));
    return save(changes, `${items.length}件のリンクを追加しました`);
  }

  const lastBulkPages = () => state.pages.filter((page) => state.settings.lastBulk?.pageIds.includes(page.id));

  async function undoBulk() {
    const pages = lastBulkPages();
    if (!await ask('まとめて追加を取り消しますか？', `最後にまとめて追加した${pages.length}件のリンクを削除します。追加したあとに編集したものも含みます。`, [{ label: '取り消す', value: true, className: 'danger' }])) return;
    const ids = new Set(pages.map((page) => page.id));
    const categories = state.categories.filter((category) => state.settings.lastBulk.categoryIds.includes(category.id) && pagesIn(category.id).every((page) => ids.has(page.id)));
    await save([...pages.map((page) => remove('pages', page.id)), ...removeEmptySites(pages), ...categories.map((category) => remove('categories', category.id)), saveSetting('lastBulk', null)], 'まとめて追加を取り消しました');
  }

  // ===== 登録済みの名前を短くする =====

  // 自動で付いた長い名前と、ドメイン名から作った名前だけを変えます。前の名前は before に残します。
  function shortNameChanges() {
    const sites = new Map(state.sites.map((site) => [site.id, site]));
    const byName = new Map(state.sites.map((site) => [normalize(site.name), site.id]));
    const targets = new Map(state.pages.map((page) => [page.id, PortalNames.shortenSite(siteOf(page).name, page.url).slice(0, 60)]));
    const changes = [];
    const moved = [];
    for (const site of state.sites) {
      const pages = state.pages.filter((page) => page.siteId === site.id);
      for (const [name, members] of Map.groupBy(pages, (page) => targets.get(page.id))) {
        let siteId = site.id;
        if (name !== site.name) {
          const key = normalize(name);
          if (!byName.has(key) && members.length === pages.length) {
            changes.push(put('sites', { ...site, name, before: site.name }));
            byName.set(key, site.id);
          } else if (!byName.has(key)) {
            byName.set(key, newId());
            changes.push(put('sites', { id: byName.get(key), name }));
          }
          siteId = byName.get(key);
        }
        for (const page of members) {
          const pageName = PortalNames.shortenPage(page.name, page.url, name);
          if (pageName === page.name && siteId === site.id) continue;
          const before = { name: page.name, short: pageName, siteId, site: { id: site.id, name: site.name } };
          const next = { ...page, name: pageName, siteId, before };
          if (pageName !== page.name && !page.title && page.name !== PortalNames.TOP_PAGE) next.title = page.name;
          changes.push(put('pages', next));
          if (siteId !== site.id) moved.push(page);
        }
      }
    }
    // 全部のページが別のサイトに移ったら、空になったサイトを片付けます。
    for (const siteId of new Set(moved.map((page) => page.siteId))) {
      const stays = state.pages.some((page) => page.siteId === siteId && !moved.includes(page));
      const receives = changes.some((change) => change.store === 'pages' && change.put.siteId === siteId);
      if (!stays && !receives && sites.has(siteId)) changes.push(remove('sites', siteId));
    }
    return changes;
  }

  const countPages = (changes) => {
    const siteIds = new Set(changes.filter((change) => change.store === 'sites' && change.put).map((change) => change.put.id));
    const pageIds = new Set(changes.filter((change) => change.store === 'pages').map((change) => change.put.id));
    return state.pages.filter((page) => pageIds.has(page.id) || siteIds.has(page.siteId)).length;
  };

  async function shortenNames() {
    const changes = shortNameChanges();
    if (!changes.length) return toast('短くできる名前はありませんでした');
    return save([...changes, saveSetting('shortNames', true)], `${countPages(changes)}件のリンクの名前を短くしました。設定から元に戻せます。`);
  }

  // 登録済みの名前を、一度だけ自動で短くします。ほかの端末ですでに行っていれば、何もしません。
  let shortening = false;
  async function shortenOnce() {
    if (shortening || state.settings.shortNames || [...state.pages, ...state.sites].some((item) => 'before' in item)) return;
    shortening = true;
    try {
      const changes = shortNameChanges();
      await save([...changes, saveSetting('shortNames', true)], changes.length ? `${countPages(changes)}件のリンクの名前を短くしました。設定から元に戻せます。` : '');
    } finally {
      shortening = false;
    }
  }

  const shortened = () => [...state.pages, ...state.sites].filter((item) => item.before);

  // 短くしたあとに自分で直した名前は、そのまま残します。
  async function restoreNames() {
    if (!await ask('名前を短くする前に戻しますか？', '自動で短くしたサイト名とページ名を、前の名前に戻します。あとから自分で直した名前は、そのまま残ります。', [{ label: '元に戻す', value: true }])) return;
    const changes = [];
    const pages = state.pages.map((page) => {
      const { before } = page;
      if (!before) return page;
      const next = { ...page, before: false };
      if (page.name === before.short) next.name = before.name;
      if (page.siteId === before.siteId) next.siteId = before.site.id;
      if (next.title === next.name) delete next.title;
      changes.push(put('pages', next));
      return next;
    });
    const used = new Set(pages.map((page) => page.siteId));
    for (const site of state.sites) {
      if (!used.has(site.id)) changes.push(remove('sites', site.id));
      else if (site.before) changes.push(put('sites', { ...site, name: site.before, before: false }));
    }
    for (const { before } of state.pages) {
      if (before && used.has(before.site.id) && !findById(state.sites, before.site.id)) changes.push(put('sites', before.site));
    }
    await save(changes, '名前を元に戻しました');
  }

  // ===== サイトの操作 =====

  function renameSite(site) {
    openNameDialog({
      title: 'サイト名を変更', label: 'サイト名（同じサイトの全ページに反映されます）', value: site.name,
      onSave: (name) => {
        const other = findSiteByName(name);
        if (other && other.id !== site.id) return `「${other.name}」はすでに登録されています。別の名前にしてください。`;
        const { before, ...rest } = site;
        return save([put('sites', { ...rest, name })], 'サイト名を変更しました');
      },
    });
  }

  async function deleteSite(site) {
    const pages = state.pages.filter((page) => page.siteId === site.id);
    if (!await confirmDelete('サイトを削除しますか？', `「${site.name}」と、登録した${pages.length}ページをすべて削除します。元には戻せません。`)) return;
    await save([remove('sites', site.id), ...pages.map((page) => remove('pages', page.id))], 'サイトを削除しました');
  }

  // ===== カテゴリの操作 =====

  const sameCategoryName = (name, exceptId) => state.categories.some((category) => category.id !== exceptId && normalize(category.name) === normalize(name));

  function addCategory() {
    openNameDialog({
      title: 'カテゴリを追加', label: 'カテゴリ名',
      onSave: (name) => (sameCategoryName(name) ? '同じ名前のカテゴリがあります。別の名前にしてください。'
        : save([put('categories', { id: newId(), name, view: 'card', order: nextOrder(state.categories), collapsed: false })], 'カテゴリを追加しました')),
    });
  }

  function renameCategory(category) {
    openNameDialog({
      title: 'カテゴリ名を変更', label: 'カテゴリ名', value: category.name,
      onSave: (name) => {
        if (sameCategoryName(name, category.id)) return '同じ名前のカテゴリがあります。別の名前にしてください。';
        const { sample, ...rest } = category;
        return save([put('categories', { ...rest, name })], 'カテゴリ名を変更しました');
      },
    });
  }

  function moveCategory(category, step) {
    const categories = sortedCategories();
    const from = categories.findIndex((item) => item.id === category.id);
    categories.splice(from + step, 0, ...categories.splice(from, 1));
    return save(categories.map((item, index) => put('categories', { ...item, order: index + 1 })));
  }

  async function deleteCategory(category) {
    const pages = pagesIn(category.id);
    if (category.id === UNCATEGORIZED && pages.length) {
      await ask('「未分類」はまだ削除できません', '中のリンクを別のカテゴリに移すか、削除してからお試しください。', []);
      return;
    }
    const text = pages.length ? `「${category.name}」を削除します。\n中の${pages.length}件のリンクは消えず、「未分類」に移ります。` : `「${category.name}」を削除します。`;
    if (!await confirmDelete('カテゴリを削除しますか？', text)) return;
    const changes = [remove('categories', category.id)];
    if (pages.length) {
      if (!findById(state.categories, UNCATEGORIZED)) changes.push(put('categories', uncategorized()));
      const start = nextOrder(state.pages);
      changes.push(...pages.map((page, index) => put('pages', { ...page, categoryId: UNCATEGORIZED, order: start + index })));
    }
    await save(changes, 'カテゴリを削除しました');
  }

  function categoryMenu(category) {
    const categories = sortedCategories();
    return [
      ['リンクを追加', () => openLinkDialog({ categoryId: category.id })],
      ['名前を変更', () => renameCategory(category)],
      [category.view === 'card' ? 'リスト型にする' : 'カード型にする', () => save([put('categories', { ...category, view: category.view === 'card' ? 'list' : 'card' })])],
      ['上へ移動', () => moveCategory(category, -1), { disabled: categories[0].id === category.id }],
      ['下へ移動', () => moveCategory(category, 1), { disabled: categories.at(-1).id === category.id }],
      ['削除', () => deleteCategory(category), { danger: true }],
    ];
  }

  // ===== 並び替え（ドラッグ、または矢印キー） =====

  let dragged = null;
  let dropped = false;

  // ドラッグ中のものを、マウスの位置に合わせて動かします。
  function dragOver(event) {
    if (!dragged) return;
    const kind = dragged.dataset.drag;
    const target = event.target.closest?.(`[data-drag="${kind}"]`);
    const list = kind === 'category' ? null
      : event.target.closest?.(kind === 'favorite' ? '[data-list="favorite"]' : '[data-category]')?.querySelector('[data-list="page"]')
        ?? event.target.closest?.(`[data-list="${kind}"]`);
    if (!target && !list) return;
    event.preventDefault();
    if (target === dragged) return;

    if (!target) {
      if (dragged.parentElement !== list) list.append(dragged);
      return;
    }
    const isAfter = Boolean(dragged.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (kind === 'category') {
      const rect = target.getBoundingClientRect();
      const lowerHalf = event.clientY > rect.top + rect.height / 2;
      if (isAfter !== lowerHalf) return;
    }
    if (target.parentElement !== dragged.parentElement) target.before(dragged);
    else if (isAfter) target.after(dragged);
    else target.before(dragged);
  }

  // 画面に並んでいる順番を、そのまま保存します。
  function saveOrderFromScreen(kind) {
    const changes = [];
    if (kind === 'category') {
      document.querySelectorAll('[data-drag="category"]').forEach((element, index) => {
        changes.push(put('categories', { ...findById(state.categories, element.dataset.category), order: index + 1 }));
      });
    } else if (kind === 'favorite') {
      document.querySelectorAll('[data-drag="favorite"]').forEach((element, index) => {
        changes.push(put('pages', { ...findById(state.pages, element.dataset.id), favoriteOrder: index + 1 }));
      });
    } else {
      document.querySelectorAll('[data-list="page"]').forEach((list) => {
        const { category } = list.closest('[data-category]').dataset;
        [...list.children].forEach((element, index) => {
          changes.push(put('pages', { ...findById(state.pages, element.dataset.id), categoryId: category, order: index + 1 }));
        });
      });
    }
    return save(changes);
  }

  // 1つ前、または1つ後ろへ動かします。
  function moveItem(item, back) {
    const neighbor = back ? item.previousElementSibling : item.nextElementSibling;
    if (!neighbor) return;
    if (back) neighbor.before(item); else neighbor.after(item);
    saveOrderFromScreen(item.dataset.drag);
  }

  function setUpSorting() {
    const main = $('#main');
    main.addEventListener('dragstart', (event) => {
      if (!sortMode) return;
      dragged = event.target.closest('[data-drag]');
      dropped = false;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', '');
      requestAnimationFrame(() => dragged?.classList.add('dragging'));
    });
    main.addEventListener('dragover', dragOver);
    main.addEventListener('drop', (event) => {
      if (!dragged) return;
      event.preventDefault();
      dropped = true;
      saveOrderFromScreen(dragged.dataset.drag);
    });
    main.addEventListener('dragend', () => {
      if (dragged && !dropped) render(); // 途中でやめたら元の並びに戻します。
      dragged?.classList.remove('dragging');
      dragged = null;
    });
    main.addEventListener('keydown', (event) => {
      const item = event.target;
      if (!sortMode || !item.matches('.link')) return;
      const back = ['ArrowLeft', 'ArrowUp'].includes(event.key);
      const forward = ['ArrowRight', 'ArrowDown'].includes(event.key);
      if (!back && !forward) return;
      event.preventDefault();
      moveItem(item, back);
      item.focus();
    });
  }

  // ===== 背景画像 =====

  const DEFAULT_TRANSPARENCY = 100; // リンクとカテゴリの枠の透明度（%）。100で完全に透明です
  const MAX_IMAGE_SIZE = 2560; // 保存する画像の長い辺（ピクセル）
  let backgroundId = null; // 今表示している画像
  const imageUrls = new Map(); // 画像の番号 → ブラウザ内で使う一時的なURL

  const TARGETS = { pc: 'PC用', phone: 'スマホ用', both: '両方' }; // 画像を使う端末
  const targetOf = (background) => background.target ?? 'both';
  const isUsable = (background) => ['both', thisDevice].includes(targetOf(background));
  const usableBackgrounds = () => state.backgrounds.filter(isUsable);

  // この端末で使う画像を先に、追加した順に並べます。
  const sortedBackgrounds = () => [...state.backgrounds].sort((a, b) => isUsable(b) - isUsable(a) || a.addedAt - b.addedAt);
  const currentBackground = () => findById(usableBackgrounds(), backgroundId);
  const fixedBackground = () => findById(usableBackgrounds(), state.settings.fixedBackgroundId);
  const currentTransparency = () => (currentBackground() ?? state.settings).cardTransparency ?? DEFAULT_TRANSPARENCY;

  function imageUrl(background) {
    if (!imageUrls.has(background.id)) imageUrls.set(background.id, URL.createObjectURL(background.blob));
    return imageUrls.get(background.id);
  }

  // 指定した画像以外から、1枚をランダムに選びます。1枚しかなければ、その画像になります。
  function pickBackground(exceptId) {
    const usable = usableBackgrounds();
    const others = usable.filter((background) => background.id !== exceptId);
    const choices = others.length ? others : usable;
    return choices[Math.floor(Math.random() * choices.length)]?.id ?? null;
  }

  function showTransparency(value) {
    document.documentElement.style.setProperty('--card-alpha', String(1 - value / 100));
  }

  function renderBackground() {
    for (const [id, url] of imageUrls) {
      if (!findById(state.backgrounds, id)) {
        URL.revokeObjectURL(url);
        imageUrls.delete(id);
      }
    }
    if (!currentBackground()) backgroundId = pickBackground(state.settings.lastBackgroundId);
    const background = currentBackground();
    const image = background ? `url("${imageUrl(background)}")` : '';
    if ($('#background').style.backgroundImage !== image) $('#background').style.backgroundImage = image;
    showTransparency(currentTransparency());

    const fixed = Boolean(background) && state.settings.fixedBackgroundId === background.id;
    $('#fix-background').setAttribute('aria-pressed', String(fixed));
    $('#fix-background').textContent = fixed ? '背景を固定中' : '背景を固定';
    $('#fix-background').disabled = !background;
    $('#next-background').disabled = usableBackgrounds().length < 2;
  }

  // 固定中に別の画像へ切り替えたら、新しい画像のほうを固定します。
  function showBackground(id) {
    backgroundId = id;
    const changes = [saveSetting('lastBackgroundId', id)];
    if (fixedBackground()) changes.push(saveSetting('fixedBackgroundId', id));
    return save(changes);
  }

  function toggleFixedBackground(id) {
    const fix = state.settings.fixedBackgroundId !== id;
    if (fix) backgroundId = id;
    return save([saveSetting('fixedBackgroundId', fix ? id : null), saveSetting('lastBackgroundId', backgroundId)],
      fix ? 'この背景に固定しました' : '背景の固定をやめました');
  }

  // 大きな写真は、画面に十分な大きさまで縮めて保存します。
  async function prepareImage(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_SIZE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 3_000_000) return file.slice(0, file.size, file.type);
    const canvas = h('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('画像を変換できませんでした'))), 'image/jpeg', 0.88);
    });
  }

  async function addBackgrounds(files) {
    const added = [];
    const failed = [];
    for (const file of files) {
      try {
        added.push({ id: newId(), name: file.name.slice(0, 60), blob: await prepareImage(file), cardTransparency: currentTransparency(), target: newImageTarget, addedAt: Date.now() + added.length });
      } catch (error) {
        console.warn(file.name, error);
        failed.push(file.name);
      }
    }
    if (added.length) {
      const previous = backgroundId;
      if (!fixedBackground() && isUsable(added[0])) backgroundId = added[0].id;
      const saved = await save([...added.map((background) => put('backgrounds', background)), saveSetting('lastBackgroundId', backgroundId)], `背景を${added.length}枚追加しました（${TARGETS[newImageTarget]}）`);
      if (!saved) {
        backgroundId = previous;
        return;
      }
    }
    if (failed.length) toast(`読み込めない画像がありました：${failed.join('、')}。JPEGかPNGに変換してお試しください。`, true);
  }

  function changeTarget(background, target) {
    const next = { ...background, target };
    const changes = [put('backgrounds', next)];
    if (!isUsable(next) && state.settings.fixedBackgroundId === background.id) changes.push(saveSetting('fixedBackgroundId', null));
    return save(changes, `${TARGETS[target]}に変更しました`);
  }

  async function deleteBackground(background) {
    if (!await confirmDelete('背景画像を削除しますか？', `「${background.name}」をポータルから削除します。元の画像ファイルは消えません。`)) return;
    const changes = [remove('backgrounds', background.id)];
    if (state.settings.fixedBackgroundId === background.id) changes.push(saveSetting('fixedBackgroundId', null));
    await save(changes, '背景画像を削除しました');
  }

  function saveTransparency(value) {
    const background = currentBackground();
    return save([background ? put('backgrounds', { ...background, cardTransparency: value }) : saveSetting('cardTransparency', value)]);
  }

  // ===== バックアップ =====

  async function exportBackup(includeImages) {
    try {
      const blob = await PortalStorage.createBackup(state, includeImages);
      const now = new Date();
      const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
      const name = `portal-backup-${date}.json`;
      const file = new File([blob], name, { type: blob.type });
      if (isTouch && navigator.canShare?.({ files: [file] })) {
        // スマホでは、保存先やAirDropを選べる共有画面を開きます。
        await navigator.share({ files: [file] });
      } else {
        const url = URL.createObjectURL(blob);
        h('a', { href: url, download: name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      await save([saveSetting('lastBackupAt', now.getTime())], 'バックアップを書き出しました');
    } catch (error) {
      if (error.name === 'AbortError') return; // 共有画面を閉じただけの場合
      console.error(error);
      toast('バックアップを書き出せませんでした。背景画像を含めずにお試しください。', true);
    }
  }

  async function importBackup(file) {
    let backup;
    try {
      backup = PortalStorage.parseBackup(await file.text());
    } catch (error) {
      toast(`読み込めませんでした。${error.message}`, true);
      return;
    }
    const images = backup.hasImages ? `、背景画像${backup.backgrounds.length}枚` : '（背景画像は入っていません）';
    const text = [
      `ファイルの中身：リンク${backup.pages.length}件、カテゴリ${backup.categories.length}個${images}`,
      backup.skipped && `読み込めない項目が${backup.skipped}件あり、その分は除きます。`,
      '',
      '【追加する】今のデータを残して、足りないものだけを加えます。',
      `【置き換える】今のリンクと設定を消して、ファイルの内容にします。${backup.hasImages ? '背景画像も入れ替わります。' : '背景画像は今のまま残ります。'}`,
    ].filter((line) => typeof line === 'string').join('\n');
    const choice = await ask('今のデータをどうしますか？', text, [
      { label: '置き換える', value: 'replace', className: 'danger' },
      { label: '追加する', value: 'add' },
    ]);
    if (choice === 'replace') await save(replaceChanges(backup), 'バックアップの内容に置き換えました');
    if (choice === 'add') await save(addChanges(backup), 'バックアップの内容を追加しました');
  }

  function replaceChanges(backup) {
    const { fixedBackgroundId, favicons, cardTransparency } = backup.settings;
    const changes = ['pages', 'sites', 'categories'].flatMap((store) => [{ store, clear: true }, ...backup[store].map((item) => put(store, item))]);
    changes.push(saveSetting('favicons', favicons), saveSetting('cardTransparency', cardTransparency));
    if (backup.hasImages) {
      changes.push({ store: 'backgrounds', clear: true }, ...backup.backgrounds.map((item) => put('backgrounds', item)), saveSetting('fixedBackgroundId', fixedBackgroundId));
      if (fixedBackgroundId) backgroundId = fixedBackgroundId;
    }
    return changes;
  }

  // 同じ名前のサイトとカテゴリはまとめ、まったく同じリンクと画像は加えません。
  function addChanges(backup) {
    const changes = [];
    const newIds = new Map();
    const mergeByName = (store, order) => {
      for (const item of backup[store]) {
        const same = state[store].find((existing) => normalize(existing.name) === normalize(item.name));
        // 「未分類」は特別なカテゴリなので、番号を変えません。
        const id = same?.id ?? (item.id === UNCATEGORIZED ? UNCATEGORIZED : newId());
        newIds.set(`${store}/${item.id}`, id);
        if (!same) changes.push(put(store, order ? { ...item, id, order: order + item.order } : { ...item, id }));
      }
    };
    mergeByName('sites');
    mergeByName('categories', nextOrder(state.categories));
    const order = nextOrder(state.pages);
    const favoriteOrder = nextOrder(state.pages, 'favoriteOrder');
    for (const page of backup.pages) {
      const siteId = newIds.get(`sites/${page.siteId}`);
      const categoryId = newIds.get(`categories/${page.categoryId}`);
      const exists = state.pages.some((item) => item.url === page.url && item.name === page.name && item.siteId === siteId && item.categoryId === categoryId);
      if (!exists) {
        changes.push(put('pages', { ...page, id: newId(), siteId, categoryId, order: order + page.order, favoriteOrder: favoriteOrder + page.favoriteOrder }));
      }
    }
    for (const background of backup.backgrounds) {
      const exists = state.backgrounds.some((item) => item.name === background.name && item.blob.size === background.blob.size);
      if (!exists) changes.push(put('backgrounds', { ...background, id: newId() }));
    }
    return changes;
  }

  // ===== 端末どうしの同期 =====

  // まだ同期を始めていない端末に出す案内です。
  function loginNotice() {
    if (!PortalSync.configured || state.settings.syncUser || state.settings.hideLoginNotice) return [];
    return [h('section', { class: 'section glass login-notice', 'aria-label': '同期の案内' },
      h('p', {}, 'ログインすると、Macとスマホで同じリンクを使えます。'),
      h('button', { type: 'button', class: 'button primary', onclick: openLogin }, 'ログイン'),
      h('button', { type: 'button', class: 'button', onclick: () => save([saveSetting('hideLoginNotice', true)]) }, '今はしない'))];
  }

  function openLogin() {
    $('#login-form').reset();
    $('#login-form .form-error').textContent = '';
    $('#login-dialog').showModal();
  }

  async function submitLogin(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $('[type="submit"]', form);
    const error = $('.form-error', form);
    if (!form.elements.email.value.trim() || !form.elements.password.value) {
      error.textContent = 'メールアドレスとパスワードを入力してください。';
      return;
    }
    button.disabled = true;
    error.textContent = '';
    error.textContent = await PortalSync.signIn(form.elements.email.value.trim(), form.elements.password.value);
    button.disabled = false;
    if (!error.textContent) {
      form.reset();
      $('#login-dialog').close();
      toast('ログインしました。同期しています…');
    }
  }

  function syncPanel() {
    if (!PortalSync.configured) return null;
    const { state: syncState, email, message } = PortalSync.getStatus();
    const text = { 'signed-out': 'ログインすると、ほかの端末と同じリンクを使えます。', syncing: '同期しています…', synced: '同期済みです。変更は自動でほかの端末に届きます。' };
    return h('div', { class: 'panel-group' },
      h('h3', {}, '端末どうしの同期'),
      email && h('p', {}, `ログイン中：${email}`),
      h('p', { role: 'status' }, text[syncState] ?? message),
      h('div', { class: 'button-line' },
        email ? h('button', { type: 'button', class: 'button', onclick: () => PortalSync.signOut() }, 'ログアウト')
          : h('button', { type: 'button', class: 'button primary', onclick: openLogin }, 'ログイン'),
        ['error', 'offline'].includes(syncState) && h('button', { type: 'button', class: 'button', onclick: () => PortalSync.retry() }, 'もう一度試す')));
  }

  // 別々の端末で同時に編集した結果、行き先がなくなったリンクを直します。
  function repairChanges() {
    const changes = [];
    const lost = state.pages.filter((page) => !findById(state.categories, page.categoryId));
    if (lost.length && !findById(state.categories, UNCATEGORIZED)) changes.push(put('categories', uncategorized()));
    changes.push(...lost.map((page) => put('pages', { ...page, categoryId: UNCATEGORIZED })));
    const missingSites = new Map(state.pages.filter((page) => !findById(state.sites, page.siteId)).map((page) => [page.siteId, page]));
    missingSites.forEach((page, id) => changes.push(put('sites', { id, name: PortalNames.guess('', page.url).siteName })));
    return changes;
  }

  const syncHandlers = {
    onStatus({ state: syncState, message }) {
      if (syncState === 'error' && message) toast(message, true);
      if (syncState === 'synced') shortenOnce();
      if ($('#panel').open && panelTab === 'settings') renderPanel();
    },
    async onRemoteChange() {
      await reload();
      const repairs = repairChanges();
      if (repairs.length) await save(repairs);
      else if (!dragged) render();
    },
    chooseFirstSync: () => ask('この端末のリンクをどうしますか？',
      'クラウドに、ほかの端末のリンクがあります。\n\n【両方を合わせる】この端末のリンクも残して、全部の端末でそろえます。\n【クラウドに合わせる】この端末のリンクと背景画像を消して、クラウドの内容にします。', [
        { label: 'クラウドに合わせる', value: 'download', className: 'danger' },
        { label: '両方を合わせる', value: 'merge' },
      ]),
    async mergeLocal(local) {
      await reload();
      await save(addChanges({ ...local, pages: local.pages.filter((page) => !page.sample), categories: local.categories.filter((category) => !category.sample || local.pages.some((page) => page.categoryId === category.id && !page.sample)), sites: local.sites.filter((site) => local.pages.some((page) => page.siteId === site.id && !page.sample)) }), 'この端末のリンクも合わせました');
    },
  };

  // ===== 編集パネル =====

  const canSplit = thisDevice === 'pc' && !PortalSplitView.embedded;
  const PANEL_TABS = {
    menu: ['メニュー', () => []], // 中身は index.html にあります
    categories: ['カテゴリ', categoryPanel],
    sites: ['サイト・ページ', sitePanel],
    backgrounds: ['背景画像', backgroundPanel],
    // 分割ビューはパソコンのChrome用の拡張機能なので、スマホには出しません。
    ...(canSplit && { split: ['分割ビュー', splitPanel] }),
    settings: ['設定', settingsPanel],
  };

  // サイドバーか入力欄が開いている間は、隠れないようにリンクの一覧を左に寄せます。
  function updateSide() {
    const open = $('#panel').open || $('#link-dialog').open;
    document.body.classList.toggle('side-open', open);
    $('#open-panel').setAttribute('aria-expanded', open);
  }

  function closeSide() {
    $('#link-dialog').close();
    $('#panel').close();
    updateSide();
  }

  // 歯車を押すと開き、もう一度押すと閉じます。
  function toggleSide() {
    if ($('#panel').open || $('#link-dialog').open) return closeSide();
    panelTab = 'menu';
    renderPanel();
    $('#panel').show();
    updateSide();
  }

  function renderPanel() {
    $('.tabs').replaceChildren(...Object.entries(PANEL_TABS).map(([key, [label]]) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(key === panelTab), 'data-key': `tab-${key}`,
      onclick: () => {
        panelTab = key;
        render();
        if (key === 'split') PortalSplitView.check();
      },
    }, label)));
    $('#panel-menu').hidden = panelTab !== 'menu';
    const body = $('#panel-body');
    body.hidden = panelTab === 'menu';
    const { scrollTop } = body;
    body.replaceChildren(...PANEL_TABS[panelTab][1]());
    body.scrollTop = scrollTop;
  }

  function categoryPanel() {
    const categories = sortedCategories();
    const small = (label, name, action, options = {}) => h('button', {
      type: 'button', class: `button slim ${options.danger ? 'danger' : ''}`, 'aria-label': name, disabled: options.disabled,
      'data-key': `panel-${name}`, onclick: action,
    }, label);
    return [
      h('div', { class: 'panel-tools' }, h('button', { type: 'button', class: 'button primary', onclick: addCategory }, '＋ カテゴリを追加')),
      h('ul', { class: 'rows' }, categories.map((category, index) => h('li', { class: 'row' },
        h('span', { class: 'row-name', title: category.name }, category.name, ' ', h('small', {}, `${pagesIn(category.id).length}件`)),
        h('select', {
          'aria-label': `${category.name}の表示形式`, 'data-key': `panel-view-${category.id}`,
          onchange: (event) => save([put('categories', { ...category, view: event.target.value })]),
        }, h('option', { value: 'card', selected: category.view === 'card' }, 'カード型'), h('option', { value: 'list', selected: category.view === 'list' }, 'リスト型')),
        small('↑', `${category.name}を上へ`, () => moveCategory(category, -1), { disabled: index === 0 }),
        small('↓', `${category.name}を下へ`, () => moveCategory(category, 1), { disabled: index === categories.length - 1 }),
        small('名前', `${category.name}の名前を変更`, () => renameCategory(category)),
        small('削除', `${category.name}を削除`, () => deleteCategory(category), { danger: true })))),
    ];
  }

  const openSites = new Set(); // 編集パネルで開いているサイト
  function sitePanel() {
    const sites = [...state.sites].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    const button = (label, action, danger) => h('button', {
      type: 'button', class: `button slim ${danger ? 'danger' : ''}`, onclick: (event) => { event.preventDefault(); action(); },
    }, label);
    return [
      h('div', { class: 'panel-tools' }, h('button', { type: 'button', class: 'button primary', onclick: () => openLinkDialog() }, '＋ リンクを追加'), ' ',
        h('button', { type: 'button', class: 'button', onclick: openBulkDialog }, 'まとめて追加'), ' ',
        lastBulkPages().length > 0 && h('button', { type: 'button', class: 'button danger', onclick: undoBulk }, `まとめて追加を取り消す（${lastBulkPages().length}件）`)),
      sites.length ? null : h('p', { class: 'empty' }, 'まだサイトがありません。'),
      ...sites.map((site) => {
        const pages = state.pages.filter((page) => page.siteId === site.id).sort(byOrder);
        return h('details', {
          class: 'site-group', open: openSites.has(site.id),
          ontoggle: (event) => (event.target.open ? openSites.add(site.id) : openSites.delete(site.id)),
        },
        h('summary', { 'data-key': `site-${site.id}` },
          h('span', { class: 'row-name', title: site.name }, site.name, ' ', h('small', {}, `${pages.length}ページ`)),
          button('＋ ページ', () => openLinkDialog({ siteId: site.id })), button('名前', () => renameSite(site)), button('削除', () => deleteSite(site), true)),
        h('ul', { class: 'rows' }, pages.map((page) => h('li', { class: 'row' },
          h('span', { class: 'row-name', title: `${page.name}\n${page.url}` }, page.name, ' ', h('small', {}, findById(state.categories, page.categoryId)?.name ?? '')),
          button('編集', () => openLinkDialog({ page })), button('複製', () => duplicatePage(page)), button('削除', () => deletePage(page), true)))));
      }),
    ].filter(Boolean);
  }

  let newImageTarget = thisDevice; // 次に追加する画像を使う端末
  function targetSelect(value, label, key, onChange) {
    return h('select', { 'aria-label': label, 'data-key': key, onchange: (event) => onChange(event.target.value) },
      Object.entries(TARGETS).map(([target, name]) => h('option', { value: target, selected: target === value }, name)));
  }

  function backgroundPanel() {
    const value = currentTransparency();
    const output = h('span', {}, `${value}%`);
    return [
      h('div', { class: 'panel-group' },
        h('label', {}, '追加する画像を使う端末',
          targetSelect(newImageTarget, '追加する画像を使う端末', 'new-target', (target) => { newImageTarget = target; })),
        h('button', { type: 'button', class: 'button primary', 'data-key': 'add-image', onclick: () => $('#image-file').click() }, '＋ 背景画像を追加'),
        h('p', {}, '一度に何枚でも選べます。ページを開くたびに、その端末用の画像から、前回と違うものを表示します。スマホ用は縦長、PC用は横長の画像が合います。')),
      h('div', { class: 'panel-group' },
        h('label', { class: 'slider' }, h('span', {}, 'リンクの枠の透明度 ', output),
          h('input', {
            type: 'range', min: '0', max: '100', step: '5', value: String(value), 'data-key': 'transparency',
            oninput: (event) => { output.textContent = `${event.target.value}%`; showTransparency(Number(event.target.value)); },
            onchange: (event) => saveTransparency(Number(event.target.value)),
          })),
        h('p', {}, '100%で完全に透明です。文字が読みにくい背景では、数字を下げてください。背景画像ごとに覚えます。')),
      state.backgrounds.length
        ? h('ul', { class: 'thumbs' }, sortedBackgrounds().map((background) => {
          const current = background.id === backgroundId;
          const usable = isUsable(background);
          const fixed = usable && background.id === state.settings.fixedBackgroundId;
          return h('li', { class: `thumb${current ? ' current' : ''}${usable ? '' : ' unused'}` },
            h('img', { src: imageUrl(background), alt: '' }),
            h('div', {},
              h('span', { class: 'row-name', title: background.name }, background.name),
              targetSelect(targetOf(background), `${background.name}を使う端末`, `target-${background.id}`, (target) => changeTarget(background, target)),
              h('div', { class: 'button-line' },
                h('button', { type: 'button', class: 'button slim', disabled: current || !usable, onclick: () => showBackground(background.id) }, current ? '表示中' : '表示'),
                h('button', { type: 'button', class: 'button slim', disabled: !usable, 'aria-pressed': String(fixed), onclick: () => toggleFixedBackground(background.id) }, fixed ? '固定中' : '固定'),
                h('button', { type: 'button', class: 'button slim danger', onclick: () => deleteBackground(background) }, '削除'))));
        }))
        : h('p', { class: 'empty' }, 'まだ画像がありません。今は標準の背景を表示しています。'),
      state.backgrounds.length > 0 && !usableBackgrounds().length && h('p', { class: 'empty' }, `${TARGETS[thisDevice]}の画像がないため、この端末では標準の背景を表示しています。`),
    ].filter(Boolean);
  }

  // 分割ビュー（Chromeの拡張機能）とのつながりを示し、ここから開けるようにします。
  function splitPanel() {
    const { state: splitState, version, busy } = PortalSplitView.getStatus();
    const text = {
      checking: '分割ビューを確かめています…',
      ready: `つながっています（版 ${version}）。`,
      missing: '分割ビューとつながりません。Chromeに拡張機能が入っていないか、0.3.0より古い版です。拡張機能を更新しても直らないときは、このページを読み直してください。',
      noreply: '分割ビューから返事がありません。このページを読み直してください。直らないときは、Chromeの拡張機能の画面で「Split_screen_feature」がオンかを確かめてください。',
      outdated: `分割ビューの更新が必要です（今の版 ${version}）。`,
    };
    const button = (label, action, options = {}) => h('button', { type: 'button', class: `button ${options.primary ? 'primary' : ''}`, 'data-key': options.key, disabled: options.disabled, onclick: action }, label);
    return [
      h('div', { class: 'panel-group' },
        h('h3', {}, '分割ビュー'),
        h('p', {}, 'YouTube・Twitch・Kickの配信を、1つのタブに2〜4画面で並べます。'),
        h('p', { role: 'status' }, text[splitState]),
        h('div', { class: 'button-line' },
          splitState === 'ready' && button(busy ? '開いています…' : '分割ビューを開く', openSplitView, { primary: true, key: 'split-open', disabled: busy }),
          !['ready', 'checking'].includes(splitState) && button('もう一度確かめる', () => PortalSplitView.check(), { primary: true, key: 'split-check' }),
          !['ready', 'checking'].includes(splitState) && button('このページを読み直す', () => location.reload(), { key: 'split-reload' }))),
    ];
  }

  async function openSplitView() {
    if (await PortalSplitView.openViewer()) return;
    // つながらない理由と直し方を、サイドバーに表示します。
    $('#link-dialog').close();
    panelTab = 'split';
    if (!$('#panel').open) $('#panel').show();
    renderPanel();
    updateSide();
    toast('分割ビューを開けませんでした。', true);
  }

  let includeImages = true; // バックアップに背景画像を含めるかどうか
  function settingsPanel() {
    const { lastBackupAt } = state.settings;
    const samples = state.pages.filter((page) => page.sample);
    const imageSize = state.backgrounds.reduce((total, background) => total + background.blob.size, 0) * 4 / 3 / 1_000_000;
    return [
      syncPanel(),
      h('div', { class: 'panel-group' },
        h('h3', {}, 'バックアップ'),
        h('p', {}, lastBackupAt ? `最後に書き出した日時：${new Date(lastBackupAt).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })}` : 'まだ一度も書き出していません。'),
        state.backgrounds.length > 0 && h('label', { class: 'check' },
          h('input', { type: 'checkbox', checked: includeImages, onchange: (event) => { includeImages = event.target.checked; } }),
          `背景画像も含める（約${Math.max(1, Math.round(imageSize))}MB増えます）`),
        h('div', { class: 'button-line' },
          h('button', { type: 'button', class: 'button primary', 'data-key': 'export', onclick: () => exportBackup(includeImages && state.backgrounds.length > 0) }, 'ファイルに書き出す'),
          h('button', { type: 'button', class: 'button', 'data-key': 'import', onclick: () => $('#backup-file').click() }, 'ファイルから復元する'))),
      h('div', { class: 'panel-group' },
        h('h3', {}, 'サイトのアイコン'),
        h('label', { class: 'check' },
          h('input', {
            type: 'checkbox', checked: state.settings.favicons !== false, 'data-key': 'favicons',
            onchange: (event) => save([saveSetting('favicons', event.target.checked)]),
          }), 'アイコンを自動で取得する'),
        h('p', {}, '取得のため、登録したサイトのドメイン名（例：youtube.com）だけがGoogleに送られます。オフにすると、サイト名の頭文字を表示します。')),
      h('div', { class: 'panel-group' },
        h('h3', {}, 'サイト名とページ名'),
        h('p', {}, '長い名前を短くします。自分で付けた短い名前は変えません。'),
        h('div', { class: 'button-line' },
          h('button', { type: 'button', class: 'button', 'data-key': 'shorten', onclick: shortenNames }, '長い名前を短くする'),
          shortened().length > 0 && h('button', { type: 'button', class: 'button', 'data-key': 'restore', onclick: restoreNames }, '短くする前に戻す'))),
      samples.length > 0 && h('div', { class: 'panel-group' },
        h('h3', {}, '見本のリンク'),
        h('button', { type: 'button', class: 'button danger', onclick: () => deleteSamples(samples) }, `見本をまとめて削除（${samples.length}件）`)),
      h('div', { class: 'panel-group' },
        h('h3', {}, 'データの保存場所'),
        h('p', {}, state.settings.syncUser ? 'この端末の中と、ログインしたFirebaseの両方に保存されます。同期は写しではないため、間違えて消すと全部の端末から消えます。ときどきファイルにも書き出しておくと安心です。' : 'リンクも画像も、この端末の、このブラウザの中だけに保存されます。ブラウザの「閲覧データの削除」でサイトのデータを消すと、一緒に消えます。大事な変更のあとは、ファイルに書き出しておくと安心です。')),
    ].filter(Boolean);
  }

  async function deleteSamples(samples) {
    if (!await confirmDelete('見本を削除しますか？', '最初から入っていた見本のリンクと、空になった見本のカテゴリを削除します。自分で登録や編集をしたものは残ります。')) return;
    const categories = state.categories.filter((category) => category.sample && pagesIn(category.id).every((page) => page.sample));
    await save([...samples.map((page) => remove('pages', page.id)), ...removeEmptySites(samples), ...categories.map((category) => remove('categories', category.id))], '見本を削除しました');
  }

  // ===== 起動 =====

  function setUpEvents() {
    $('#add-link').addEventListener('click', () => openLinkDialog());
    $('#open-panel').addEventListener('click', toggleSide);
    $('#menu-bulk').addEventListener('click', openBulkDialog);
    $('#menu-category').addEventListener('click', addCategory);
    const toggleSort = () => {
      sortMode = !sortMode;
      query = $('#search').value = '';
      if (sortMode) closeSide();
      render();
    };
    $('#sort-toggle').addEventListener('click', toggleSort);
    $('#sort-end').addEventListener('click', toggleSort);
    for (const dialog of [$('#panel'), $('#link-dialog')]) dialog.addEventListener('close', updateSide);
    // サイドバーを見出しのすぐ下に置くため、見出しの下端の位置を測ります。
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--header-bottom', `${Math.round($('.header').getBoundingClientRect().bottom)}px`);
    }).observe($('.header'));
    $('#search').addEventListener('input', (event) => {
      query = event.target.value.trim();
      if (query) sortMode = false;
      render();
    });
    $('#next-background').addEventListener('click', () => {
      showBackground(pickBackground(backgroundId));
      if (matchMedia('(max-width: 679px)').matches) closeSide(); // スマホでは背景が隠れるので閉じます。
    });
    $('#fix-background').addEventListener('click', () => toggleFixedBackground(backgroundId));
    // 同じファイルをもう一度選べるように、読み込んだあとは選択を空にします。
    $('#image-file').addEventListener('change', async (event) => {
      const files = [...event.target.files];
      event.target.value = '';
      await addBackgrounds(files);
    });
    $('#backup-file').addEventListener('change', async (event) => {
      const [file] = event.target.files;
      event.target.value = '';
      if (file) await importBackup(file);
    });
    $('#link-form').addEventListener('submit', submitLink);
    $('#link-form').elements.url.addEventListener('input', fillNames);
    // 自動で入った名前は、欄を選んで打ち始めるとそのまま置き換わります。
    for (const key of ['siteName', 'pageName']) {
      $('#link-form').elements[key].addEventListener('focus', (event) => { if (event.target.value && event.target.value === autoNames[key]) event.target.select(); });
    }
    $('#link-form').elements.siteName.addEventListener('input', updateSiteQuestion);
    $('#open-bulk').addEventListener('click', () => {
      $('#link-dialog').close();
      openBulkDialog();
    });
    $('#bookmark-file').addEventListener('change', async (event) => {
      const [file] = event.target.files;
      event.target.value = '';
      if (!file) return;
      const result = prepareBulk(readBookmarks(await file.text()));
      if (result.items.length) showBulkList(result);
      else toast('ブックマークが見つかりませんでした。ブラウザから書き出したファイルを選んでください。', true);
    });
    $('#login-form').addEventListener('submit', submitLogin);
    $('#name-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const name = form.elements.name.value.trim();
      const result = name ? await onNameSave(name) : '名前を入力してください。';
      if (result === true) $('#name-dialog').close();
      else if (typeof result === 'string') $('.form-error', form).textContent = result;
    });
    document.querySelectorAll('[data-close]').forEach((button) => {
      button.addEventListener('click', () => button.closest('dialog').close());
    });
    document.addEventListener('pointerdown', (event) => {
      if (!event.target.closest('#menu') && !menuOwner?.contains(event.target)) closeMenu();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      if (!$('#menu').hidden) closeMenu(true);
      else if ($('dialog:modal') || event.target.id === 'search') return; // 手前の確認画面や検索欄の操作を優先します。
      else if ($('#link-dialog').open) $('#link-dialog').close();
      else $('#panel').close();
    });
    // 別のタブで編集した内容を、このタブに戻ってきたときに反映します。
    window.addEventListener('focus', async () => {
      PortalSync.retry();
      if ($('#panel').open && panelTab === 'split') PortalSplitView.check();
      try {
        const revision = await PortalStorage.readRevision();
        if (revision === state.settings.revision) return;
        await reload();
        render();
      } catch (error) {
        console.error(error);
      }
    });
    $('#open-split').hidden = !canSplit;
    $('#open-split').addEventListener('click', openSplitView);
    PortalSplitView.onChange(({ busy }) => {
      $('#open-split').disabled = busy;
      if ($('#panel').open && panelTab === 'split') renderPanel();
    });
    setUpSorting();
  }

  async function start() {
    try {
      await PortalStorage.open();
      await reload();
      if (!state.settings.started) {
        await PortalStorage.write(sampleData());
        await reload();
      }
      // 固定した画像があればそれを、なければ前回と違う画像を選びます。
      const { fixedBackgroundId, lastBackgroundId } = state.settings;
      backgroundId = findById(usableBackgrounds(), fixedBackgroundId)?.id ?? pickBackground(lastBackgroundId);
      if (backgroundId && backgroundId !== lastBackgroundId) {
        await PortalStorage.write([saveSetting('lastBackgroundId', backgroundId)]);
        await reload();
      }
    } catch (error) {
      console.error(error);
      document.querySelectorAll('.header button, .header input').forEach((element) => { element.disabled = true; });
      $('#main').replaceChildren(h('section', { class: 'section glass' },
        h('h2', {}, 'データを読み込めませんでした'),
        h('p', {}, 'プライベートブラウズ（シークレット）ではない普通のウィンドウで、もう一度開いてください。')));
      return;
    }
    setUpEvents();
    render();
    if (!state.settings.syncUser) await shortenOnce(); // 同期中の端末では、最新の内容を受け取ってから行います。
    PortalSync.start(syncHandlers);
    navigator.storage?.persist?.().catch(() => {}); // データを自動で消さないよう、ブラウザに頼みます。
  }

  start();
})();
