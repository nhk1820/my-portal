// サイト名とページ名を短くするためのファイルです。
// よく使われるサイトは下の一覧の名前を使い、一覧にないサイトは題名から短い名前を取り出します。
const PortalNames = (() => {
  'use strict';

  const TOP_PAGE = 'トップページ';
  const MAX_WIDTH = 24; // 名前の長さの上限。全角は2、半角は1と数えるので、全角12文字分です。

  // 「ドメイン名 サイト名」の一覧です。サブドメインにも当てはまり、より長く一致するものを優先します。
  const SITES = new Map(`
google.com Google
google.co.jp Google
mail.google.com Gmail
drive.google.com Google ドライブ
docs.google.com Google ドキュメント
calendar.google.com Google カレンダー
photos.google.com Google フォト
maps.google.com Google マップ
translate.google.com Google 翻訳
translate.google.co.jp Google 翻訳
news.google.com Google ニュース
meet.google.com Google Meet
keep.google.com Google Keep
play.google.com Google Play
gemini.google.com Gemini
notebooklm.google.com NotebookLM
search.google.com Search Console
analytics.google.com Google アナリティクス
ads.google.com Google 広告
youtube.com YouTube
youtu.be YouTube
music.youtube.com YouTube Music
studio.youtube.com YouTube Studio
yahoo.co.jp Yahoo! JAPAN
news.yahoo.co.jp Yahoo!ニュース
mail.yahoo.co.jp Yahoo!メール
shopping.yahoo.co.jp Yahoo!ショッピング
auctions.yahoo.co.jp Yahoo!オークション
finance.yahoo.co.jp Yahoo!ファイナンス
weather.yahoo.co.jp Yahoo!天気
transit.yahoo.co.jp Yahoo!路線情報
chiebukuro.yahoo.co.jp Yahoo!知恵袋
map.yahoo.co.jp Yahoo!マップ
paypayfleamarket.yahoo.co.jp Yahoo!フリマ
bing.com Bing
duckduckgo.com DuckDuckGo
amazon.co.jp Amazon
amazon.com Amazon.com
aws.amazon.com AWS
music.amazon.co.jp Amazon Music
primevideo.com Prime Video
rakuten.co.jp 楽天市場
books.rakuten.co.jp 楽天ブックス
travel.rakuten.co.jp 楽天トラベル
fril.jp 楽天ラクマ
rakuten-card.co.jp 楽天カード
rakuten-bank.co.jp 楽天銀行
rakuten-sec.co.jp 楽天証券
mercari.com メルカリ
kakaku.com 価格.com
tabelog.com 食べログ
gnavi.co.jp ぐるなび
hotpepper.jp ホットペッパーグルメ
beauty.hotpepper.jp ホットペッパービューティー
cookpad.com クックパッド
kurashiru.com クラシル
delishkitchen.tv デリッシュキッチン
yodobashi.com ヨドバシ.com
biccamera.com ビックカメラ
yamada-denkiweb.com ヤマダウェブコム
zozo.jp ZOZOTOWN
uniqlo.com ユニクロ
gu-global.com GU
nitori-net.jp ニトリネット
muji.com 無印良品
ikea.com IKEA
askul.co.jp アスクル
lohaco.yahoo.co.jp LOHACO
monotaro.com モノタロウ
buyma.com BUYMA
suruga-ya.jp 駿河屋
booth.pm BOOTH
qoo10.jp Qoo10
aliexpress.com AliExpress
ebay.com eBay
apple.com Apple
icloud.com iCloud
music.apple.com Apple Music
microsoft.com Microsoft
office.com Microsoft 365
outlook.com Outlook
outlook.live.com Outlook
onedrive.live.com OneDrive
teams.microsoft.com Microsoft Teams
adobe.com Adobe
x.com X
twitter.com X
facebook.com Facebook
instagram.com Instagram
threads.net Threads
threads.com Threads
tiktok.com TikTok
linkedin.com LinkedIn
pinterest.com Pinterest
pinterest.jp Pinterest
reddit.com Reddit
discord.com Discord
slack.com Slack
zoom.us Zoom
chatwork.com Chatwork
line.me LINE
bsky.app Bluesky
misskey.io Misskey.io
nicovideo.jp ニコニコ動画
live.nicovideo.jp ニコニコ生放送
seiga.nicovideo.jp ニコニコ静画
dic.nicovideo.jp ニコニコ大百科
netflix.com Netflix
hulu.jp Hulu
disneyplus.com Disney+
unext.jp U-NEXT
video.unext.jp U-NEXT
abema.tv ABEMA
tver.jp TVer
dmm.com DMM.com
animestore.docomo.ne.jp dアニメストア
twitch.tv Twitch
vimeo.com Vimeo
dailymotion.com Dailymotion
bilibili.com bilibili
spotify.com Spotify
soundcloud.com SoundCloud
radiko.jp radiko
pixiv.net pixiv
fanbox.cc pixivFANBOX
skeb.jp Skeb
note.com note
ameblo.jp アメブロ
ameba.jp Ameba
hatena.ne.jp はてな
b.hatena.ne.jp はてなブックマーク
hatenablog.com はてなブログ
livedoor.jp ライブドア
fc2.com FC2
togetter.com Togetter
syosetu.com 小説家になろう
kakuyomu.jp カクヨム
aozora.gr.jp 青空文庫
shonenjumpplus.com 少年ジャンプ＋
piccoma.com ピッコマ
cmoa.jp コミックシーモア
bookwalker.jp BOOK☆WALKER
wikipedia.org Wikipedia
weblio.jp Weblio
ejje.weblio.jp 英和辞典 Weblio
kotobank.jp コトバンク
goo.ne.jp goo
deepl.com DeepL
okwave.jp OKWAVE
nhk.or.jp NHK
nhk.jp NHK
nikkei.com 日本経済新聞
asahi.com 朝日新聞
yomiuri.co.jp 読売新聞
mainichi.jp 毎日新聞
sankei.com 産経ニュース
toyokeizai.net 東洋経済オンライン
diamond.jp ダイヤモンド・オンライン
itmedia.co.jp ITmedia
impress.co.jp Impress Watch
gigazine.net GIGAZINE
gizmodo.jp ギズモード
famitsu.com ファミ通.com
4gamer.net 4Gamer
natalie.mu ナタリー
oricon.co.jp ORICON NEWS
smartnews.com SmartNews
jma.go.jp 気象庁
tenki.jp tenki.jp
weathernews.jp ウェザーニュース
jorudan.co.jp ジョルダン
navitime.co.jp NAVITIME
ekitan.com 駅探
jreast.co.jp JR東日本
eki-net.com えきねっと
jr-central.co.jp JR東海
westjr.co.jp JR西日本
expy.jp スマートEX
ana.co.jp ANA
jal.co.jp JAL
jalan.net じゃらんnet
ikyu.com 一休.com
booking.com Booking.com
airbnb.jp Airbnb
airbnb.com Airbnb
tripadvisor.jp トリップアドバイザー
kuronekoyamato.co.jp ヤマト運輸
sagawa-exp.co.jp 佐川急便
japanpost.jp 日本郵便
jp-bank.japanpost.jp ゆうちょ銀行
bk.mufg.jp 三菱UFJ銀行
smbc.co.jp 三井住友銀行
smbc-card.com 三井住友カード
mizuhobank.co.jp みずほ銀行
netbk.co.jp 住信SBIネット銀行
sbisec.co.jp SBI証券
monex.co.jp マネックス証券
paypay.ne.jp PayPay
paypal.com PayPal
moneyforward.com マネーフォワード
freee.co.jp freee
nta.go.jp 国税庁
e-tax.nta.go.jp e-Tax
myna.go.jp マイナポータル
mhlw.go.jp 厚生労働省
docomo.ne.jp ドコモ
au.com au
softbank.jp ソフトバンク
ntt.com NTT
suumo.jp SUUMO
homes.co.jp LIFULL HOME'S
indeed.com Indeed
rikunabi.com リクナビ
mynavi.jp マイナビ
github.com GitHub
gist.github.com GitHub Gist
gitlab.com GitLab
stackoverflow.com Stack Overflow
qiita.com Qiita
zenn.dev Zenn
developer.mozilla.org MDN
npmjs.com npm
firebase.google.com Firebase
console.firebase.google.com Firebase
cloud.google.com Google Cloud
notion.so Notion
notion.com Notion
figma.com Figma
canva.com Canva
trello.com Trello
dropbox.com Dropbox
evernote.com Evernote
miro.com Miro
chatgpt.com ChatGPT
chat.openai.com ChatGPT
openai.com OpenAI
claude.ai Claude
anthropic.com Anthropic
perplexity.ai Perplexity
irasutoya.com いらすとや
photo-ac.com 写真AC
unsplash.com Unsplash
pexels.com Pexels
steampowered.com Steam
steamcommunity.com Steam コミュニティ
nintendo.com 任天堂
nintendo.co.jp 任天堂
playstation.com PlayStation
xbox.com Xbox
epicgames.com Epic Games
gamewith.jp GameWith
game8.jp Game8
speedtest.net Speedtest
`.trim().split('\n').map((line) => [line.slice(0, line.indexOf(' ')), line.slice(line.indexOf(' ') + 1)]));

  const hostOf = (url) => new URL(url).hostname.replace(/^www\./, '');
  const isTop = (url) => { const { pathname, search } = new URL(url); return pathname === '/' && !search; };
  const widthOf = (text) => [...text].reduce((total, letter) => total + (/[\u0020-\u007e\uff61-\uff9f]/.test(letter) ? 1 : 2), 0);
  // 大文字と小文字、全角と半角、空白や点の違いを気にせずに比べるための形です。
  const compact = (text) => text.normalize('NFKC').toLowerCase().replace(/[\s.]/g, '');

  function wellKnown(url) {
    const labels = hostOf(url).split('.');
    for (let i = 0; i < labels.length - 1; i += 1) {
      const name = SITES.get(labels.slice(i).join('.'));
      if (name) return name;
    }
    return undefined;
  }

  // ドメイン名から、サイト名の候補を作ります。例：www.example.co.jp → Example
  function fromHost(url) {
    const host = hostOf(url);
    if (/^[\d.]+$|^\[/.test(host)) return host;
    const labels = host.split('.');
    const suffix = /^(co|ne|or|go|ac|ed|lg|gr|com|org|net)\.[a-z]{2}$/.test(labels.slice(-2).join('.')) ? 2 : 1;
    const label = labels[Math.max(0, labels.length - suffix - 1)];
    return label[0].toUpperCase() + label.slice(1);
  }

  // 「ページ名 - サイト名」のような題名を、区切りの記号で分けます。
  const split = (title) => title.replace(/^\(\d+\+?\)\s*/, '')
    .split(/\s+[-–—|:•·»]\s+|\s*[｜|»：]\s*|\s*[－―]\s*/).map((part) => part.trim()).filter(Boolean);

  // 「公式サイト」「ホームページ」など、名前そのものではない言葉を除きます。
  function strip(text) {
    const result = text
      .replace(/[【［\[(（](公式|オフィシャル)[^】］\])）]*[】］\])）]/g, ' ')
      .replace(/\s*の?(公式|オフィシャル)?\s*(トップページ|ホームページ|ウェブサイト|webサイト|公式サイト|オフィシャルサイト|サイト)(へようこそ)?$/i, '')
      .replace(/^(公式|オフィシャル)\s+|\s+(公式|オフィシャル)$/g, '')
      .trim();
    return result || text;
  }
  const isGeneric = (text) => /^(ホーム|トップ(ページ)?|home|top|homepage|ホームページ|公式(サイト)?|ようこそ|welcome|ログイン|login|index)$/i.test(text);

  // 長い文字を、句読点や空白、または言葉の切れ目で短くします。
  function cut(text) {
    if (widthOf(text) <= MAX_WIDTH) return text;
    let end = 0;
    let used = 0;
    const letters = [...text];
    while (used + widthOf(letters[end]) <= MAX_WIDTH) { used += widthOf(letters[end]); end += 1; }
    const head = letters.slice(0, end).join('');
    const isBreak = (letter) => /[\s、。，．,!！?？:：;・/／（(「『【\[~～〜]/.test(letter);
    // かっこの途中で切れるときは、かっこの前までにします。
    const open = head.search(/[（(「『【\[][^）)」』】\]]*$/);
    if (open > 0 && widthOf(head.slice(0, open)) >= 8) return head.slice(0, open).trim();
    if (isBreak(letters[end])) return head.trim();
    const last = [...head].findLastIndex(isBreak);
    if (last > 0 && widthOf(letters.slice(0, last).join('')) >= 8) return letters.slice(0, last).join('').replace(/[\s、。，．,:：;・/／]+$/, '');
    if (!Intl.Segmenter) return head;
    const words = [];
    let length = 0;
    for (const { segment } of new Intl.Segmenter('ja', { granularity: 'word' }).segment(text)) {
      length += segment.length;
      if (length > head.length) break;
      words.push(segment);
    }
    while (words.length > 1 && /^(\d+|の|を|が|は|に|で|と|へ|や|も|から|まで|より|な|する|した)$/.test(words.at(-1))) words.pop();
    // 「〜を」のあとの言葉が途中で切れそうなときは、「を」の前までにします。
    const object = words.lastIndexOf('を');
    if (object > 1 && words.length - object <= 3) words.splice(object);
    return words.join('') || head;
  }

  // 題名とURLから、短いサイト名とページ名を作ります。
  // known は登録済みのサイト名、shared は同じサイトのほかのページの題名にも付いている名前です。
  function guess(title, url, { known, shared } = {}) {
    const parts = split(title);
    const isHostName = (part) => compact(part).length >= 2 && [compact(hostOf(url)), compact(fromHost(url))].includes(compact(strip(part)));
    const listed = wellKnown(url);
    const top = isTop(url);
    const short = (part) => part && !isGeneric(strip(part)) && widthOf(strip(part)) <= MAX_WIDTH;

    let used = parts.findLastIndex((part) => (known && compact(strip(part)) === compact(known))
      || (listed && compact(strip(part)) === compact(listed)) || isHostName(part) || part === shared);
    let siteName = known ?? listed;
    if (!siteName) {
      const bracket = title.match(/^【([^】]+)】/)?.[1];
      if (used < 0 && top) used = parts.findIndex(short);
      if (used < 0 && parts.length > 1 && short(parts.at(-1))) used = parts.length - 1;
      if (used >= 0 && widthOf(strip(parts[used])) <= MAX_WIDTH) siteName = strip(parts[used]);
      else if (bracket && !/公式|送料|新着|\d/.test(bracket) && widthOf(bracket) <= MAX_WIDTH) siteName = bracket;
      else siteName = fromHost(url);
      if (compact(siteName) === compact(hostOf(url))) siteName = fromHost(url);
    }
    return { siteName, pageName: pageNameOf(parts.filter((part, i) => i !== used && compact(part) !== compact(siteName)), url) };
  }

  function pageNameOf(parts, url) {
    if (isTop(url)) return TOP_PAGE;
    const text = (parts.find((part) => !isGeneric(part)) ?? parts[0] ?? '');
    const plain = text.replace(/【[^】]*】/g, ' ').replace(/\s+/g, ' ').trim() || text.replace(/[【】]/g, '');
    if (plain) return cut(plain);
    const last = new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? 'ページ';
    let name = last;
    try { name = decodeURIComponent(last); } catch { /* 読めない文字は、そのまま使います。 */ }
    return cut(name.replace(/\.(html?|php|aspx?)$/i, '') || 'ページ');
  }

  // 自動で付いた長い名前かどうか。人が付けた短い名前は、そのまま残します。
  const isLong = (name) => widthOf(name) > MAX_WIDTH || split(name).length > 1;

  // 登録済みのサイト名を短くします。変える必要がなければ、同じ名前を返します。
  function shortenSite(name, url) {
    if (compact(name) === compact(fromHost(url)) || compact(name) === compact(hostOf(url))) return wellKnown(url) ?? name;
    if (!isLong(name)) return name;
    return guess(name, `${new URL(url).origin}/`).siteName;
  }

  // 登録済みのページ名を短くします。
  function shortenPage(name, url, siteName) {
    if (isTop(url) && compact(name) === compact(siteName)) return TOP_PAGE;
    return isLong(name) ? guess(name, url, { known: siteName }).pageName : name;
  }

  return { TOP_PAGE, hostOf, fromHost, split, compact, isLong, guess, shortenSite, shortenPage };
})();
