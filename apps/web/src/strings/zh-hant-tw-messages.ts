type Say = (...parts: string[]) => string;

const NOT_SAVED: Readonly<Record<string, string>> = {
  'new piece': '新曲目沒有建立成功',
  piece: '曲目的變更沒有儲存成功',
  delete: '曲目沒有刪除成功',
  bookmark: '書籤沒有儲存成功',
  'page bars': '這一頁的小節數沒有儲存成功',
  'hard spot': '困難點沒有儲存成功',
  upload: '檔案沒有上傳成功',
  'remove file': '檔案沒有移除成功',
  drawing: '畫記沒有儲存成功',
  'page turn': '頁面方向沒有儲存成功',
  loops: '循環沒有儲存成功',
  metronome: '節拍器設定沒有儲存成功',
  'hard bits': '困難片段沒有儲存成功',
  fingering: '指法沒有儲存成功',
  'hand moves': '換手設定沒有儲存成功',
  setlists: '曲目單沒有儲存成功',
  'practice log': '練習紀錄沒有儲存成功',
  import: '匯入沒有成功',
};

const THINGS: Readonly<Record<string, string>> = {
  'hard bit': '困難片段',
  bookmark: '書籤',
  setlist: '曲目單',
  file: '檔案',
  'music file': '音樂檔案',
  track: '音軌',
  score: '樂譜',
  piece: '曲目',
  'piece(s)': '曲目',
};

const DRIVE_JOBS: Readonly<Record<string, string>> = {
  download: '下載',
  delete: '刪除',
  'delete folder': '刪除資料夾',
  read: '讀取',
  update: '更新',
  create: '建立檔案',
  'create folder': '建立資料夾',
  list: '列出檔案',
  query: '查詢',
};

const EXACT: ReadonlyMap<string, string> = new Map([
  ['Sign-in expired', '登入已過期'],
  ['Forbidden', '沒有權限'],
  ['Invalid request', '送出的資料不正確'],
  ['A data file is invalid; see the server log', '有一個資料檔案的內容不正確，詳情請看伺服器紀錄'],
  ['Internal error', '伺服器發生錯誤'],
  ['Send JSON (Content-Type: application/json)', '送出的資料必須是 JSON 格式'],
  ['That address is too long', '這個網址太長了'],
  ['This browser cache belongs to someone else', '這個瀏覽器裡暫存的是另一個人的資料'],
  ['No such API route', '伺服器沒有這個功能，請重新整理頁面'],
  ['Missing the X-File-Name header', '上傳時少了檔名'],
  ['The upload was empty', '上傳的檔案是空的'],
  ['The recording is too big to send', '這份紀錄太大，無法送出'],
  ['The recording is not valid JSON', '這份紀錄的內容不完整'],
  ['The report box not found', '伺服器沒有開啟問題回報'],
  ['The server could not reach the report box', '伺服器連不上收取回報的地方'],
  ['The report box is full or busy; try again later', '收取回報的地方正在忙或已經滿了，請稍後再試'],
  ['The report box did not take the recording', '收取回報的地方沒有收下這份紀錄'],
  ['X-File-Name must be URI-encoded', '上傳的檔名格式不正確'],
  ['That file is not a PDF', '這個檔案不是 PDF'],
  ['A score must be a .pdf file', '樂譜必須是 .pdf 檔案'],
  ['Only music has falling notes to draw on', '只有音樂檔案才有下落音符可以畫記'],
  [
    'Cannot hide the PDF marks without importing them',
    '必須先匯入 PDF 裡的標記，才能把它們隱藏起來',
  ],
  ['A loop must end after it starts', '循環的終點必須在起點之後'],
  ['A hard bit must end at or after its start', '困難片段的終點不能在起點之前'],
  [
    'Give that bookmark a target tempo before recording a best',
    '請先幫這個書籤設定目標速度，才能記錄最佳速度',
  ],
  ['it holds no pieces (no pieces/<piece>/piece.json)', '裡面沒有任何曲目'],
  ['Wikimedia Commons sent an answer this app could not read', '無法讀取 Wikimedia Commons 的回應'],
  [
    'That address is not a MuseScore, MusicXML or MIDI file',
    '這個網址不是 MuseScore、MusicXML 或 MIDI 檔案',
  ],
  ['That is not a web address this app can fetch', '這個 App 無法從這個網址下載'],
  ['Nothing could be imported', '沒有任何檔案可以匯入'],
  ['This result has no file the app can import', '這個結果沒有可以匯入的檔案'],
  ['Could not store any downloaded file', '下載的檔案都無法儲存'],
  ['File is too large', '檔案太大'],
  ['File too large', '檔案太大'],
  [
    'Google Drive client ID is not configured for this build',
    '這個版本沒有設定 Google 雲端硬碟的登入代碼',
  ],
  ['Google Drive sign-in expired', 'Google 雲端硬碟的登入已過期'],
  ['Google sign-in script did not initialise', 'Google 登入程式沒有啟動'],
  ['Could not load Google sign-in script', '無法載入 Google 登入程式'],
  ['Google did not return an access token', 'Google 沒有傳回登入憑證'],
  ['Google sign-in was cancelled', '你取消了 Google 登入'],
  ['Google sign-in helper sent an odd reply', 'Google 登入服務的回應不正確'],
  ['sign-in was not started here', '這次登入不是從這個分頁開始的'],
  ['no pass from Google', 'Google 沒有傳回登入憑證'],
  ['access_denied', '你沒有同意授權'],
  ['exchange_failed', 'Google 沒有完成登入'],
  ['signed_out', '已經登出'],
  ['google_unavailable', '暫時連不上 Google'],
  ['IndexedDB request failed', '瀏覽器的儲存空間無法讀寫'],
  ['IndexedDB transaction failed', '瀏覽器的儲存空間無法寫入'],
  ['IndexedDB transaction aborted', '瀏覽器中斷了寫入，可能是空間不足'],
  ['Could not open IndexedDB', '無法開啟瀏覽器的儲存空間'],
  ['No score inside this archive', '這個壓縮檔裡沒有樂譜'],
  [
    'Timewise MusicXML is not supported; export it as partwise MusicXML',
    '不支援 timewise 格式的 MusicXML，請改用 partwise 格式匯出',
  ],
  ['Not a MuseScore file', '這不是 MuseScore 檔案'],
  ['This MuseScore file has no score in it', '這個 MuseScore 檔案裡沒有樂譜'],
  ['This MuseScore file has no staves', '這個 MuseScore 檔案裡沒有五線譜'],
  ['Not a partwise MusicXML file', '這不是 partwise 格式的 MusicXML 檔案'],
  ['This MusicXML file has no parts', '這個 MusicXML 檔案裡沒有聲部'],
  ['No pitched notes found', '找不到有音高的音符'],
  ['No tempo marking; playing at 120 bpm', '沒有標示速度，以 120 bpm 播放'],
  [
    'The repeats never end; stopped after 20,000 bars',
    '反覆記號會無止盡地重複，已在 20,000 小節後停止',
  ],
  ['The MusicXML could not be read', '無法讀取這份 MusicXML'],
  ['Not a MIDI file (it does not start with MThd)', '這不是 MIDI 檔案（開頭沒有 MThd）'],
  [
    'MIDI format 2 (independent songs) is not supported; export it as format 0 or 1',
    '不支援 MIDI 格式 2（各自獨立的樂曲），請改用格式 0 或 1 匯出',
  ],
  [
    'This MIDI file counts time in SMPTE frames, which is not supported; export it with ticks per quarter note',
    '這個 MIDI 檔案以 SMPTE 影格計時，目前不支援，請改用「每個四分音符的 tick 數」匯出',
  ],
  ['This MIDI file has zero ticks per quarter note', '這個 MIDI 檔案的每個四分音符是 0 個 tick'],
  ['This MIDI file has no notes to play', '這個 MIDI 檔案裡沒有可以彈的音符'],
  ['the header is incomplete', '檔頭不完整'],
  ['the notation engine failed to load', '五線譜繪製程式無法載入'],
  ['the audio context is not available', '瀏覽器的音效系統無法使用'],
  ['Failed to fetch', '連不上網路或伺服器'],
  ['signal timed out', '等太久了，伺服器沒有回應'],
  ['NetworkError when attempting to fetch resource.', '連不上網路或伺服器'],
  ['Load failed', '連不上網路或伺服器'],
  ['Permission denied', '沒有取得權限'],
  ['Permission dismissed', '你還沒有同意授權'],
  ['Permission denied by system', '電腦的系統設定不允許使用'],
  [
    'The request is not allowed by the user agent or the platform in the current context.',
    '瀏覽器沒有允許使用',
  ],
  ['Requested device not found', '找不到裝置'],
  ['The object can not be found here.', '找不到裝置'],
  ['Could not start audio source', '無法啟動麥克風，可能有其他程式正在使用'],
  ['Unable to decode audio data', '無法解讀這個音訊檔案'],
  ['The element has no supported sources.', '瀏覽器不支援這個音訊檔案'],
  ['Failed to load because no supported source was found.', '瀏覽器不支援這個音訊檔案'],
  ['The user aborted a request.', '要求已中斷'],
  ['The operation was aborted.', '操作已中斷'],
  ['signal is aborted without reason', '等候太久，已中斷'],
]);

const AUDIO_KINDS: Readonly<Record<string, string>> = {
  'an MP3': 'MP3 音訊檔案',
  'an M4A': 'M4A 音訊檔案',
  'an Ogg': 'Ogg 音訊檔案',
  'a WAV': 'WAV 音訊檔案',
  'a FLAC': 'FLAC 音訊檔案',
};

const lookUp = (words: Readonly<Record<string, string>>, word: string): string =>
  words[word] ?? word;

export const relayed = {
  settingsOutOfRange: (why: string) => `這些設定超出範圍（${why}）`,
  importStopped: (copied: number | string, total: number | string, reason: string) =>
    `已匯入 ${String(copied)} 首，共 ${String(total)} 首，之後就停了（${inMandarin(reason)}）。再匯入同一個 zip 檔就會接著做`,
  notALibrary: (detail: string) => `這個檔案不是曲庫的 zip 檔：${inMandarin(detail)}`,
  copyFailed: (copied: number | string, total: number | string, reason: string) =>
    `從這個瀏覽器複製到 Google 雲端硬碟時中斷了，已複製 ${String(copied)} 首，共 ${String(total)} 首：${inMandarin(reason)}。重新登入就會從中斷的地方繼續。`,
  signInFailed: (reason: string) =>
    `Google 雲端硬碟的登入沒有完成（${inMandarin(reason)}）。點一下「登入 Google 雲端硬碟」再試一次。`,
  copiedToDrive: (copied: number | string, alreadyThere: number | string) =>
    `✅ 已從這個瀏覽器複製 ${String(copied)} 首曲目到 Google 雲端硬碟${Number(alreadyThere) > 0 ? `（${String(alreadyThere)} 首原本就在那裡，維持不變）` : ''}`,
} as const;

const PATTERNS: readonly (readonly [pattern: RegExp, say: Say])[] = [
  [/^Could not save ([a-z ]+): (.+)$/s, (what, why) => notSaved(what, why)],
  [/^(.+) \(retrying\)$/s, (why) => `${inMandarin(why)}（會自動重試）`],
  [
    /^✅ (\d+) pieces? from this browser copied to Google Drive(?: \((\d+) already there, left as they are\))?$/,
    (copied, there) => relayed.copiedToDrive(copied, there),
  ],
  [
    /^Copied (.+) of (.+) pieces from this browser to Google Drive before it stopped: (.+)\. Sign in again to carry on where it stopped\.$/s,
    (copied, total, why) => relayed.copyFailed(copied, total, why),
  ],
  [
    /^Google Drive sign-in did not finish \((.+)\)\. Click Sign in with Google Drive to try again\.$/s,
    (why) => relayed.signInFailed(why),
  ],
  [
    /^imported (.+) of (.+) pieces before it stopped \((.+)\); import the same zip again to carry on$/s,
    (copied, total, why) => relayed.importStopped(copied, total, why),
  ],
  [/^that file is not a library zip: (.+)$/s, (why) => relayed.notALibrary(why)],
  [/^these settings are out of range \((.+)\)$/s, (why) => relayed.settingsOutOfRange(why)],
  [/^not a zip file \((.+)\)$/s, (why) => `不是 zip 檔（${why}）`],
  [/^Commit failed: (.+)$/s, (why) => `提交到 git 失敗：${inMandarin(why)}`],
  [/^Push failed: (.+)$/s, (why) => `推送到 GitHub 失敗：${inMandarin(why)}`],
  [
    /^Local and GitHub copies have diverged: (.+)$/s,
    (why) => `Pi 上的版本和 GitHub 上的版本分岔了：${why}`,
  ],
  [
    /^Could not reach GitHub at startup: (.+)$/s,
    (why) => `啟動時連不上 GitHub：${inMandarin(why)}`,
  ],
  [
    /^Edits made while GitHub changed conflict with GitHub's copy \((.+)\); they are kept in the git stash on the Pi/s,
    (files) =>
      `GitHub 有更新時你也做了修改，兩邊互相衝突（${files === 'files in the working tree' ? '工作目錄裡的檔案' : files}）。你的修改保留在 Pi 的 git stash 裡。在有人解決衝突、對這些檔案執行 git add 再執行 git stash drop 之前，不會提交任何變更`,
  ],
  [/^(.+) changed since this copy was opened$/s, (what) => `${changed(what)}在你開啟之後已被更改`],
  [
    /^(hard bit|bookmark|setlist) (.+) not found$/s,
    (what, id) => `找不到${lookUp(THINGS, what)} ${id}`,
  ],
  [/^(.+) not found$/s, (what) => `找不到 ${what}`],
  [/^(.+) is not valid: (.+)$/s, (path, why) => `${path} 的內容不正確：${why}`],
  [/^Piece (.+) still exists$/s, (id) => `曲目 ${id} 還在`],
  [
    /^Unknown (music file|file|track|score|piece\(s\)|piece): (.+)$/s,
    (what, name) => `找不到這個${lookUp(THINGS, what)}：${name}`,
  ],
  [/^(.+) may only be renamed or reordered here$/s, (what) => `這裡只能更改 ${what} 的名稱或順序`],
  [/^That (\.\S+) file is not a zip archive$/, (ext) => `這個 ${ext} 檔案不是壓縮檔，可能已損壞`],
  [/^That (\.\S+) file is not a MIDI file$/, (ext) => `這個 ${ext} 檔案不是 MIDI 檔案`],
  [/^That (\.\S+) file is not XML$/, (ext) => `這個 ${ext} 檔案不是 XML`],
  [
    /^That (\.\S+) file is not (.+) audio file$/,
    (ext, kind) => `這個 ${ext} 檔案不是${lookUp(AUDIO_KINDS, kind)}`,
  ],
  [/^PDF is over (.+) MB$/, (size) => `PDF 超過 ${size} MB`],
  [
    /^Audio is over (.+) MB \(GitHub rejects files over 100 MB\)$/,
    (size) => `音訊超過 ${size} MB（GitHub 不接受超過 100 MB 的檔案）`,
  ],
  [/^Music file is over (.+) MB$/, (size) => `音樂檔案超過 ${size} MB`],
  [/^Audio must be one of: (.+)$/s, (kinds) => `音訊必須是這些格式之一：${kinds}`],
  [/^Music must be one of: (.+)$/s, (kinds) => `音樂檔案必須是這些格式之一：${kinds}`],
  [/^Unsupported file name: (.+)$/s, (name) => `不支援這個檔名：${name}`],
  [
    /^Search for between (.+) and (.+) characters$/,
    (least, most) => `請輸入 ${least} 到 ${most} 個字元來搜尋`,
  ],
  [/^(.+) sent a redirect with nowhere to go$/, (host) => `${host} 轉址時沒有給新的網址`],
  [/^(.+) redirected too many times$/, (host) => `${host} 轉址太多次`],
  [/^Not a web address: (.+)$/s, (href) => `這不是網址：${href}`],
  [
    /^(.+) is not one of the sites this app searches$/,
    (site) => `${site} 不是這個 App 會搜尋的網站`,
  ],
  [/^Could not reach (.+?): (.+)$/s, (host, why) => `連不上 ${host}：${inMandarin(why)}`],
  [
    /^(.+) offered a file over the (.+) byte limit$/,
    (host, size) => `${host} 提供的檔案超過 ${size} 位元組的上限`,
  ],
  [
    /^(.+) sent more than the (.+) byte limit$/,
    (host, size) => `${host} 傳來的資料超過 ${size} 位元組的上限`,
  ],
  [/^(.+) stopped sending: (.+)$/s, (host, why) => `${host} 傳到一半就停了：${inMandarin(why)}`],
  [/^(\S+) answered (.+)$/, (host, status) => `${host} 回應 ${status}`],
  [/^(\S+) did not send a real (.+) file$/, (host, ext) => `${host} 傳來的不是真正的 ${ext} 檔案`],
  [/^Could not fetch (.+): (.+)$/s, (file, status) => `無法取得 ${file}：${inMandarin(status)}`],
  [
    /^Google Drive (.+) failed \((.+?)\)(?: for (.+))?$/s,
    (job, status, key) =>
      `Google 雲端硬碟${lookUp(DRIVE_JOBS, job)}失敗（${status}）${key ? `：${key}` : ''}`,
  ],
  [
    /^Google sign-in helper unavailable \((.+)\)$/,
    (status) => `Google 登入服務無法使用（${status}）`,
  ],
  [
    /^Not a MuseScore or MusicXML file \(found <(.*)>\)$/s,
    (tag) => `這不是 MuseScore 或 MusicXML 檔案（內容是 <${tag}>）`,
  ],
  [
    /^Staff (.+) has (.+) bars, the first has (.+)$/,
    (staff, bars, first) => `第 ${staff} 行五線譜有 ${bars} 小節，第一行則有 ${first} 小節`,
  ],
  [
    /^Bar (.+): no "(.+)" to jump to; carried on$/,
    (bar, label) => `第 ${bar} 小節：找不到要跳到的「${label}」，已繼續往下播放`,
  ],
  [/^This MIDI file is cut short: (.+)$/s, (why) => `這個 MIDI 檔案不完整：${inMandarin(why)}`],
  [/^track (.+) stops in the middle of an event$/, (track) => `第 ${track} 軌在事件中途就結束了`],
  [
    /^a chunk says it holds (.+) bytes but only (.+) are left$/,
    (says, left) => `有一段資料說有 ${says} 位元組，但只剩下 ${left} 位元組`,
  ],
  [
    /^Track (.+) has a time or length that is too long to be MIDI$/,
    (track) => `第 ${track} 軌有一個時間或長度太長，不符合 MIDI 格式`,
  ],
  [
    /^Track (.+) has a byte \((.+)\) that MIDI files do not use$/,
    (track, byte) => `第 ${track} 軌有一個 MIDI 檔案不會用到的位元組（${byte}）`,
  ],
  [
    /^Track (.+) has data with no status byte before it$/,
    (track) => `第 ${track} 軌有一段資料前面少了狀態位元組`,
  ],
  [/^Unknown MIDI file format (.+)$/, (format) => `不認得的 MIDI 檔案格式：${format}`],
  [/^Only the first (.+) bars are shown$/, (bars) => `只顯示前 ${bars} 小節`],
  [/^Not valid XML: (.*)$/s, (why) => `XML 內容不正確：${why}`],
  [/^Verovio could not read the score: (.*)$/s, (why) => `Verovio 無法讀取這份樂譜：${why}`],
  [
    /^play\(\) failed because the user didn't interact with the document first/,
    () => '瀏覽器要你先在頁面上點一下，才能播放聲音',
  ],
  [/^The play\(\) request was interrupted/, () => '播放被中斷了'],
  [/^Failed to execute 'fetch' on 'Window': (.+)$/s, (why) => `無法連線：${inMandarin(why)}`],
  [/^(?:HTTP )?([1-5]\d\d)(?: .*)?$/s, (status) => `伺服器回應 ${status}`],
  [/^([A-Z]\w*(?:Error|Exception)|Error): (.+)$/s, (kind, why) => named(kind, why)],
];

const PLAY_ALONG_NOTE = /^Play-along: (.+), up to (\d+)% speed$/s;
const LOOPED = /^(.+?), looped ((?:bar.+?)(?:, bar.+?)*)$/s;
const LOOP_BEATS = /^bar (\d+) beat (\d+) – bar (\d+) beat (\d+)( ×\d+)?$/;
const LOOP_BARS = /^bars (\S+)–(\S+?)( ×\d+)?$/;
const ITEM_IN_PIECE = /^‘(.+)’ in (.+)$/s;
const PART_NUMBER = /^Part (\d+)( (?:RH|LH))?$/;
const PART_HAND = /^(.+) (RH|LH)$/s;

function notSaved(what: string, why: string): string {
  return `${NOT_SAVED[what] ?? `${what} 沒有儲存成功`}：${inMandarin(why)}`;
}

function changed(what: string): string {
  if (what === 'The setlists') return '曲目單';
  const title = /^“(.+)”$/s.exec(what)?.[1];
  return title === undefined ? `${what} ` : `「${title}」`;
}

function named(kind: string, why: string): string {
  const told = inMandarin(why);
  return told === why ? `${kind}: ${why}` : told;
}

function loopInMandarin(label: string): string {
  const beats = LOOP_BEATS.exec(label);
  if (beats) {
    const [, fromBar = '', fromBeat = '', toBar = '', toBeat = '', times = ''] = beats;
    return `第 ${fromBar} 小節第 ${fromBeat} 拍 – 第 ${toBar} 小節第 ${toBeat} 拍${times}`;
  }
  const bars = LOOP_BARS.exec(label);
  if (!bars) return label;
  const [, from = '', to = '', times = ''] = bars;
  return `第 ${from}–${to} 小節${times}`;
}

export function inMandarin(text: string): string {
  const exact = EXACT.get(text);
  if (exact !== undefined) return exact;
  for (const [pattern, say] of PATTERNS) {
    const found = pattern.exec(text);
    if (found) return say(...found.slice(1));
  }
  return text;
}

export function practiceNoteInMandarin(note: string): string {
  const found = PLAY_ALONG_NOTE.exec(note);
  if (!found) return note;
  const [, played = '', percent = ''] = found;
  const loops = LOOPED.exec(played);
  const name = loops?.[1] ?? played;
  const looped = loops?.[2]?.split(', ').map(loopInMandarin).join('、');
  return `跟彈：${name}${looped === undefined ? '' : `，循環${looped}`}，最快 ${percent}% 速度`;
}

export function itemLabelInMandarin(label: string): string {
  const found = ITEM_IN_PIECE.exec(label);
  if (!found) return label;
  const [, item = '', piece = ''] = found;
  return `${piece} 的「${item}」`;
}

export function partNameInMandarin(name: string): string {
  const hand = (side: string | undefined): string =>
    side === undefined ? '' : side.trim() === 'RH' ? ' 右手' : ' 左手';
  const numbered = PART_NUMBER.exec(name);
  if (numbered) return `聲部 ${numbered[1] ?? ''}${hand(numbered[2])}`;
  const sided = PART_HAND.exec(name);
  if (sided) return `${partNameInMandarin(sided[1] ?? '')}${hand(sided[2])}`;
  if (name === 'Piano') return '鋼琴';
  if (name === 'Music') return '樂曲';
  return name;
}
