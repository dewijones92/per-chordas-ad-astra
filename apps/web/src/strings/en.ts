import { compactCount, formatNotedOn, type FileKind, type RampMode } from '@pcaa/shared';
import type { Removable, RemovalFacts } from '../piece/file-removal.ts';

const soundNames = { click: '🔊 Click', drums: '🥁 Drums' } as const;
const gapClickName = '🤫 Gap click';

export const fileIcons = {
  scores: '📄',
  tracks: '🎧',
  music: '🎹',
} as const satisfies Record<FileKind, string>;

const goesWithFile: Readonly<Record<Removable, { its: (n: number) => string; any: string }>> = {
  drawings: { its: () => 'its drawings', any: 'drawings' },
  turnedPages: { its: () => 'its turned pages', any: 'turned pages' },
  hardSpots: {
    its: (n) =>
      n === 1
        ? 'its 1 hard spot (with its target tempo and everyone’s best)'
        : `its ${String(n)} hard spots (with their target tempos and everyone’s bests)`,
    any: 'hard spots',
  },
  bookmarks: {
    its: (n) => (n === 1 ? 'its 1 bookmark' : `its ${String(n)} bookmarks`),
    any: 'bookmarks',
  },
  pageBars: { its: () => 'its bars per page', any: 'bars per page' },
  loops: {
    its: (n) => (n === 1 ? 'its 1 saved loop' : `its ${String(n)} saved loops`),
    any: 'saved loops',
  },
  hardBits: {
    its: (n) =>
      n === 1
        ? 'its 1 hard bit (with everyone’s best speed)'
        : `its ${String(n)} hard bits (with everyone’s best speeds)`,
    any: 'hard bits',
  },
  fingering: { its: () => 'its fingering', any: 'fingering' },
  hands: { its: () => 'its hand moves', any: 'hand moves' },
  transpose: { its: () => 'its key change', any: 'key change' },
  described: {
    its: () => 'what is written about it (description, level and checks)',
    any: 'words about it',
  },
  recordingOf: {
    its: (n) =>
      n === 1
        ? 'its place as the recording of 1 version'
        : `its place as the recording of ${String(n)} versions`,
    any: 'versions it is the recording of',
  },
  performance: { its: () => 'its note-by-note performance', any: 'note-by-note performance' },
  source: { its: () => 'its source link', any: 'source link' },
};

const inEnglish = (items: readonly string[]): string =>
  items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} and ${items.slice(-1).join('')}`;

function whatGoes(facts: RemovalFacts): string {
  const all = Object.keys(goesWithFile) as Removable[];
  const unsure = all.filter((what) => facts[what] === null).map((what) => goesWithFile[what].any);
  const goes = all.flatMap((what) => {
    const held = facts[what] ?? 0;
    return held > 0 ? [goesWithFile[what].its(held)] : [];
  });
  if (unsure.length > 0)
    goes.push(`any ${inEnglish(unsure)} it has (this could not be checked just now)`);
  return goes.length === 0 ? '' : ` and ${inEnglish(goes)}`;
}

const afterwards = (inHistory: boolean): string =>
  inHistory ? 'It stays in the GitHub history.' : 'This cannot be undone.';

export const strings = {
  common: {
    play: '▶️ Play',
    pause: '⏸️ Pause',
    retry: '🔄 Retry',
    speed: '🐢 Speed',
    loading: '⏳ Loading…',
    done: '✅ Done',
    delete: '🗑️ Delete',
    metronome: '⏱️ Metronome',
    practiceLog: '📝 Practice log',
    stuttered: (times: number) =>
      `⚠️ The sound stuttered ${times === 1 ? 'once' : `${String(times)} times`}`,
  },
  fileCheck: {
    label: '🔎 File check',
    verdict: {
      piano: '✅ written for piano',
      guitar: '🎸 written for guitar',
      unclear: '⚠️ not clearly piano',
    },
    declared: {
      piano: '🎹 names piano',
      guitar: '🎸 names guitar',
      other: '🎼 names another instrument',
      unknown: '❔ names no instrument',
    },
    layout: {
      grand: '🎹 one part on two joined staves',
      tab: '🎸 has guitar tab',
      single: '🎼 single staves, like guitar music',
    },
    noFingers: '✋ no fingering',
    pianoFingers: (n: number) => `✋ ${String(n)} piano fingering ${n === 1 ? 'mark' : 'marks'}`,
    guitarFingers: (n: number) => `🎸 ${String(n)} guitar fingering ${n === 1 ? 'mark' : 'marks'}`,
    bothFingers: (piano: number, guitar: number) =>
      `✋ ${String(piano)} piano and ${String(guitar)} guitar fingering marks`,
    help: [
      '🔎 No file says for certain who it was written for, so this shows the three clues a file carries.',
      '🎹 The instrument the file names. A guitar piece can still be saved as Piano, as the popular Gran Vals file is.',
      '🎼 The layout. Piano music is one part on two staves joined by a brace, right hand above and left below; separate single staves, or guitar tab, point to guitar.',
      '✋ Fingering. 1 to 5 are piano fingers (1 is the thumb); p i m a, string numbers and 0 for an open string are guitar fingering. Piano fingering in the file shows as red numbers on the notes.',
      '✅ Written for piano needs piano named and the two-staff layout, with no guitar clues.',
    ],
  },
  keys: {
    button: '⌨️ Keys',
    playPause:
      '⏯️ Space or K: play or pause (the play-along when it shows, otherwise the metronome)',
    metronome: '⏱️ M: start or stop the metronome, anywhere',
    speed: '🐢 [ and ]: play-along slower or faster',
    bars: '⏮️ , and .: previous or next bar',
    loop: '🔁 I and N: loop from here / to here; B: loop on or off',
    compact: '🔼 C: fewer or more controls',
    distractionFree:
      '🧘 \\ (backslash): distraction-free, just the music full screen; press it again or Esc to leave',
    take: '⏺️ Q: record a take on or off (not in Wait for me)',
    selfCheck: '✋ ; (semicolon): in Self-check, mark the pass playing now as wrong',
    piano:
      '🎹 With Wait for me on: A W S E D F T G Y H U J play C to B (K stays play and pause); Z and X move the octave. After a click on the score they pick its drawing tools until you click the falling notes or press Play',
    fingers:
      '✋ Click a falling note or a note on the stave, then 1 to 5: its finger; Backspace clears it, Enter lets go',
    pages: '📄 ← and →, Page Up and Page Down: turn the page',
    tempo: '⏱️ + and −: metronome tempo, on a score page',
    zoom: '🔍 Ctrl + and Ctrl −, or Ctrl + scroll: zoom',
    tools: '✏️ V P H E T L A R O S: drawing tools, while drawing',
    undo: '↩️ Ctrl+Z and Ctrl+Y: undo and redo a drawing',
  },
  distractionFree: {
    enter: '🧘 Distraction-free',
    leave: '🚪 Show everything',
  },
  newPiece: {
    title: '✨ New piece',
    intoFolder: (folder: string) => `📁 It goes into the folder ${folder}`,
    pieceTitle: '🏷️ Title',
    artist: '🎤 Artist / composer',
    tags: '🔖 Tags (comma separated)',
    pdf: '📄 Score PDF (optional)',
    music: '🎹 MuseScore / MusicXML / MIDI for Play-along (optional)',
    unreadable: (error: string) => `⚠️ This file could not be read for its title: ${error}`,
    createdButFailed: '⚠️ The piece was created. Pick another file and press Create again, or',
    openAsIs: '➡️ open it as it is',
    create: '✅ Create',
    creating: '⏳ Creating…',
    cancel: '✖️ Cancel',
  },
  find: {
    summary: '🔍 Find a score (free, public domain or openly licensed)',
    intro:
      '💡 Searches Mutopia and Wikimedia Commons for scores you may legally use. Nothing is paid for, and nothing is imported until you press Import.',
    introStatic:
      '💡 Searches Wikimedia Commons for scores you may legally use. Nothing is paid for, and nothing is imported until you press Import.',
    search: '🔍 Search',
    searching: '⏳ Searching…',
    found: (n: number) => `✅ ${String(n)} found`,
    nothingFound:
      '🤷 Nothing found. Try the composer and one word of the title, for example “chopin nocturne”.',
    failed: (message: string) => `❌ ${message}`,
    siteFailed: (site: string, message: string) => `⚠️ ${site} could not be searched: ${message}`,
    siteHidden: (site: string, n: number) =>
      `💡 ${site}: ${String(n)} more hidden because the licence is not clearly open or the file is too big.`,
    licence: (name: string) => `📜 ${name}`,
    sourcePage: '🔗 Source page',
    scoreFormat: (label: string) => `📄 ${label}`,
    musicFormat: (label: string) => `🎹 ${label}`,
    choose: '👉 Choose',
    chosen: '⬅️ Back to the results',
    checking: '⏳ Checking the file…',
    checked: '✅ File read',
    checkFailed: (message: string) => `❌ This file could not be read for a check: ${message}`,
    noMusic: '💡 This result is a PDF only, so there is no File check and no Play-along.',
    willImport: (parts: string) => `⬇️ Will import: ${parts}`,
    import: '⬇️ Import',
    importing: '⏳ Importing…',
    imported: (title: string) => `✅ Imported “${title}”`,
    importFailed: (message: string) => `❌ Could not import: ${message}`,
    skipped: (label: string, reason: string) => `⚠️ ${label} was skipped: ${reason}`,
    keyNotChanged: (message: string) =>
      `⚠️ Imported, but it could not be moved to C major or A minor: ${message}`,
    open: '➡️ Open the piece',
    attribution: (licence: string) => `📜 Shared under ${licence}`,
    fromSite: (name: string) => `🔗 From ${name}`,
    cannotSearch: '🚫 Sites this app cannot search',
    cannotSearchIntro:
      '💡 These sites do not let automated tools in, so the app leaves them alone. Search them yourself:',
    museScoreWhy:
      '🎼 MuseScore.com: its robots.txt asks automated tools to stay out of search and downloads, and it blocks them.',
    imslpWhy: '📚 IMSLP: it blocks automated downloads.',
    searchMuseScore: '🔎 Search MuseScore.com ↗',
    searchImslp: '🔎 Search IMSLP ↗',
    thenSource:
      '🔗 Found one there? Download it, add it as a New piece, then paste its link under 🔗 Source on the piece page and type the stars you saw.',
  },
  source: {
    add: '🔗 Add a source link',
    edit: '✏️ Edit',
    urlLabel: '🔗 Link',
    starsLabel: '⭐ Stars',
    ratingsLabel: '🗳️ Ratings',
    viewsLabel: '👀 Views',
    hint: '💡 Type what the page shows, once. The day you save it is kept with the numbers.',
    save: '✅ Save',
    saving: '⏳ Saving…',
    cancel: '✖️ Cancel',
    remove: '🗑️ Remove',
    removeConfirm: (site: string) =>
      `🗑️ Remove the link to ${site} and its rating from this piece?`,
    badLink: '⚠️ That is not a web link. Paste an address that starts with https://',
    badStars: '⚠️ Stars must be a number from 0 to 5, for example 4.8',
    badCount: (what: string) => `⚠️ ${what} must be a whole number such as 120, 15k or 1.2M`,
    saveFailed: (message: string) => `❌ Could not save: ${message}`,
    forLabel: '🎯 For',
    forPiece: '🎼 The whole piece',
    forFile: {
      scores: (name: string) => `${fileIcons.scores} ${name}`,
      music: (name: string) => `${fileIcons.music} ${name}`,
      tracks: (name: string) => `${fileIcons.tracks} ${name}`,
    } satisfies Record<FileKind, (name: string) => string>,
    fileLabel: {
      scores: (name: string) => `${fileIcons.scores} ${name}:`,
      music: (name: string) => `${fileIcons.music} ${name}:`,
      tracks: (name: string) => `${fileIcons.tracks} ${name}:`,
    } satisfies Record<FileKind, (name: string) => string>,
    removeFileConfirm: (site: string, name: string) =>
      `🗑️ Remove the link to ${site} and its rating from ${name}?`,
  },
  library: {
    title: '📚 Your library',
    newPiece: '➕ New piece',
    sort: '🔃 Sort',
    reverse: '⬇️ Reverse',
    reversed: '⬆️ Reversed',
    bestMatch: '🔎 Best match first while searching',
    pickForMe: '🎲 Pick for me',
    loading: '⏳ Loading your library…',
    emptyTitle: '🎸 Nothing here yet',
    emptyHint:
      '💡 Add your first piece: give it a title and drop in a PDF score or a MuseScore file.',
    setlistEmpty: '📭 This setlist is empty. Open a piece and tick this setlist to add it.',
    noMatch: '🔍 No pieces match.',
    allFolders: '📚 All folders',
    folder: (name: string) => `📁 ${name}`,
    folderPieces: (n: number) => `🎼 ${String(n)} ${n === 1 ? 'piece' : 'pieces'}`,
    folderEmpty: '📭 There is nothing in this folder.',
    versions: (n: number) => `🎹 ${String(n)} ${n === 1 ? 'version' : 'versions'}`,
    scores: (n: number) => `📄 ${String(n)} ${n === 1 ? 'score' : 'scores'}`,
    tracks: (n: number) => `🎧 ${String(n)} ${n === 1 ? 'track' : 'tracks'}`,
    notPractised: '🌱 Not practised yet',
    added: (ago: string) => `🆕 Added ${ago}`,
    edited: (ago: string) => `✏️ Edited ${ago}`,
    opened: (ago: string) => `👀 Opened ${ago}`,
    notOpened: '👀 Not opened yet',
    practised: (ago: string, total: string) => `🕘 Practised ${ago} · ⏱ ${total}`,
    removeFromSetlist: '➖ Remove from setlist',
    today: {
      title: '📅 Practise today',
      done: '✅ Done for today',
      bit: (bit: string, piece: string, detail: string) => `📌 ‘${bit}’ in ${piece}: ${detail}`,
      piece: (piece: string, detail: string) => `⭐ ${piece}: ${detail}`,
      warmUp: (piece: string, detail: string) => `🎼 ${piece}: ${detail}`,
      warmUpMarker: '🔥 Warm-up',
      note: (text: string) => `📝 Next time: ${text}`,
    },
    continue: '▶️ Continue',
    setlists: '🗂️ Setlists',
    allPieces: '🎼 All pieces',
    newSetlist: '➕ New setlist',
    rename: '✏️ Rename',
    setlistNamePrompt: '🗂️ Setlist name',
    renamePrompt: '✏️ Rename setlist',
    deleteConfirm: (name: string) => `🗑️ Delete the setlist “${name}”? Pieces are kept.`,
    sorts: {
      setlist: '🗂️ Setlist order',
      title: '🔤 Title A–Z',
      artist: '🎤 Artist A–Z',
      added: '🆕 Recently added',
      edited: '✏️ Recently edited',
      opened: '👀 Recently opened',
      practised: '🕘 Recently practised',
      neglected: '🌱 Needs practice',
      'most-practised': '🏆 Most practised',
      tempo: '🐢 Target tempo, slowest first',
    },
  },
  piece: {
    library: '⬅️ Library',
    closeTools: '✖️ Close',
    renamePrompt: '✏️ Title',
    pinned: '⭐ Pinned',
    pin: '📌 Pin',
    layouts: { page: '📃 Page', spread: '📖 Two', width: '↔️ Width' },
    views: { score: '📄 Score', split: '📄🎹 Both', notes: '🎹 Notes' },
    addScore: '📄 Add a score',
    addScoreHint: '💡 Upload a PDF and draw fingerings, strum arrows and notes straight onto it.',
    uploadPdf: '⬆️ Upload PDF',
    uploading: '⏳ Uploading…',
    bookmark: '🔖 Bookmark',
    bookmarkPrompt: '🔖 Name this spot (e.g. "Bars 17–32")',
    jumpTo: '🎯 Jump to',
    sections: {
      practise: '🎯 Practise',
      looper: '🔁 Slow-down looper',
      playAlong: '🎹 Play-along',
      notes: '📝 Notes',
      tags: '🏷 About, folder, tags & setlists',
      files: '📁 Files',
    },
    useTarget: (bpm: number) => `🎯 Use target (${String(bpm)} bpm)`,
    spotTargetPrompt: (name: string) =>
      `🎯 Target tempo for “${name}” in bpm (leave empty to make it a plain bookmark again)`,
    spotBestPrompt: (name: string) => `📈 How fast did you play “${name}” today, in bpm?`,
    tempoInvalid: '⚠️ Enter a tempo between 20 and 400 bpm.',
    spotTarget: '🎯 Make a hard spot',
    spotSaving: (name: string) => `⏳ Saving “${name}”…`,
    spotSaved: (name: string) => `✅ Saved “${name}”`,
    spotFailed: (name: string, why: string) => `❌ Could not save “${name}”: ${why}`,
    bookmarkRemoving: (name: string) => `⏳ Removing “${name}”…`,
    bookmarkRemoved: (name: string) => `✅ Removed “${name}”`,
    bookmarkRemoveFailed: (name: string, why: string) => `❌ Could not remove “${name}”: ${why}`,
    spotNotFaster: (name: string, best: number) =>
      `⚠️ Not faster than your best of ${String(best)} bpm, so “${name}” is unchanged`,
    spotRecord: '📈 I managed…',
    ladder: '🪜 Ladder',
    ladderStop: '⏹️ Stop ladder',
    ladderNow: (bpm: number, target: number) =>
      `🪜 ${String(bpm)} bpm, climbing to ${String(target)}`,
    ladderHolding: (bpm: number) => `🪜 Holding at ${String(bpm)} bpm`,
    ladderRecord: (bpm: number) => `🏆 Record ${String(bpm)} bpm as best`,
    ladderStopped: (bpm: number, best: number) =>
      `⏹️ Stopped at ${String(bpm)} bpm, not faster than your best of ${String(best)}`,
    spotChip: (name: string, best: number, target: number) =>
      `🔥 ${name}: ${best > 0 ? String(best) : '–'} of ${String(target)} bpm`,
    sessionsTotal: (count: number, total: string) =>
      `📊 ${String(count)} sessions · ${total} in total`,
    targetTempo: '🎯 Target tempo',
    about: '💬 About',
    aboutLabel: '💬 About this piece',
    folder: '📁 Folder (a / makes a folder inside a folder)',
    folderClear: '✖️ No folder',
    folderInvalid: (levels: number, letters: number) =>
      `⚠️ Not saved: at most ${String(levels)} folders inside each other, and ${String(letters)} letters in a name.`,
    draftNotSaved: '❌ Not saved yet. Trying again.',
    addTrack: '➕ Add backing track',
    addMusic: '➕ Add MuseScore / MusicXML / MIDI',
    addPdf: '➕ Add PDF',
    playAlongEmpty:
      '🎹 Add a MuseScore (.mscz, .mscx), MusicXML (.mxl, .musicxml) or MIDI (.mid, .midi) file to watch its notes fall onto a keyboard, transpose it and play along.',
    noSetlists: '🗂️ Create setlists from the library.',
    setlistAdding: (name: string) => `⏳ Adding to “${name}”…`,
    setlistAdded: (name: string) => `✅ Added to “${name}”`,
    setlistAddFailed: (name: string, why: string) => `❌ Could not add to “${name}”: ${why}`,
    setlistRemoving: (name: string) => `⏳ Removing from “${name}”…`,
    setlistRemoved: (name: string) => `✅ Removed from “${name}”`,
    setlistRemoveFailed: (name: string, why: string) =>
      `❌ Could not remove from “${name}”: ${why}`,
    removeConfirm: (name: string, facts: RemovalFacts, inHistory: boolean) =>
      `🗑️ Remove “${name}”${whatGoes(facts)}? ${afterwards(inHistory)}`,
    removeChecking: '⏳',
    removeFileFailed: (name: string, why: string) => `❌ Could not remove “${name}”: ${why}`,
    deleteSpotConfirm: (name: string, inHistory: boolean) =>
      `🗑️ Delete the hard spot “${name}”? This removes its target tempo and everyone’s best tempos on it. ${afterwards(inHistory)}`,
    deleteConfirm: (title: string, inHistory: boolean) =>
      inHistory
        ? `🗑️ Delete “${title}”? It stays in the GitHub history, but leaves your library.`
        : `🗑️ Delete “${title}”, with everything saved on it? This cannot be undone.`,
    deletePiece: '🗑️ Delete piece',
  },
  musicKeys: {
    name: (key: string) => `🎵 ${key}`,
    reading: '⏳ Finding out which key this is in…',
    unknown: '🤷 This file does not say which key it is in',
    original: (key: string) => `🎵 ${key} · the original key`,
    written: (key: string) => `🎵 ${key} · the key it is written in`,
    moved: (key: string, from: string, keys: number) =>
      `🎵 ${key} · moved from ${from} (${String(Math.abs(keys))} ${Math.abs(keys) === 1 ? 'key' : 'keys'} ${keys > 0 ? 'higher' : 'lower'} on the piano, counting the black ones)`,
    fingers: '☝️ The finger numbers were chosen for the written key, so some may fit less well.',
    changes: '🔀 The key changes in the middle, so expect a few more black keys there.',
    choose: '🎵 Which key would you like?',
    learning: '🎹 Learning key (C major / A minor)',
    originalKey: '🎼 Original key',
    asWritten: '🎼 The key it is written in',
    alreadyEasy:
      '🎵 This is already in the learning key: C major or A minor, nearly all white keys.',
    originalLabel: '🎼 Original key (the one the composer wrote it in)',
    notSaid: '➖ Not said',
  },
  versions: {
    levels: {
      first: '🌱 First steps',
      easy: '🟢 Easy',
      middle: '🟡 Middle',
      hard: '🔴 Hard',
    },
    all: '🎼 Versions',
    choose: '🎹 Which one do you want to play?',
    carryOn: (name: string) => `▶️ Carry on with “${name}”`,
    open: '🎹 Open the notes',
    openScore: '📄 Open the score',
    listen: '🎧 Listen',
    stopListening: '⏸️ Stop listening',
    listenLoading: '⏳ Getting the notes ready…',
    pianoLoading: (loaded: number, total: number) =>
      `⏳ Loading the piano… ${String(loaded)} of ${String(total)}`,
    listenFailed: '❌ This version could not be played. Press Listen to try again.',
    playsAsking: '⏳ Checking how it will be played…',
    plays: {
      original: '🎯 Plays every note exactly as recorded',
      'from-score': '🎼 Performance made from the written notes',
      score: '🎹 Played straight from the score',
    },
    how: {
      title: '❓ How does this work?',
      list: '📝 Many versions come with a list of key presses. It says when each key goes down, how hard it is pressed and how long it rings.',
      piano:
        '🎹 When you press Listen, the app plays that list on its own piano, which is built from recordings of single notes on a real one.',
      score:
        '🎼 If a version has no list, the app reads the written notes and works out how to play them.',
      stored:
        '💡 So no recording of the music is kept here. The app plays it for you each time, a bit like a self-playing piano reading its paper roll.',
    },
    aboutLabel: '💬 What this version is like',
    levelLabel: '🎚️ How hard it is',
    noLevel: '➖ Not said',
    save: '💾 Save',
    saving: '⏳ Saving…',
    cancel: '✖️ Cancel',
    saveFailed: (why: string) => `❌ Not saved: ${why}`,
    checks: (n: number, day: string) =>
      `🔍 ${String(n)} ${n === 1 ? 'check' : 'checks'} · last ${day}`,
    stillOpen: (note: string) => `⚠️ Still open: ${note}`,
    results: {
      passed: '✅ Passed',
      fixed: '🛠️ Found and fixed',
      open: '⚠️ Still open',
    },
    kinds: {
      program: (by: string) => `⚙️ ${by} (a program)`,
      agent: (by: string) => `🤖 ${by} (an AI)`,
      person: (by: string) => `🧑 ${by} (a person)`,
    },
    checkedOn: (day: string) => `📅 ${day}`,
  },
  playAlong: {
    couldNotRead: (name: string, error: string) => `❌ Could not read ${name}: ${error}`,
    reading: (name: string) => `⏳ Reading ${name}…`,
    key: '🎵 Key',
    reset: '↩️ Reset',
    capo: (fret: number) => `🎸 Capo ${String(fret)} + written shapes`,
    export: '💾 Export',
    exportXml: '💾 MusicXML',
    exportMidi: '💾 MIDI',
    loopBars: (from: string, to: string) => `📍 Bars ${from}–${to}`,
    loopBeats: (fromBar: number, fromBeat: number, toBar: number, toBeat: number) =>
      `📍 Bar ${String(fromBar)} beat ${String(fromBeat)} – bar ${String(toBar)} beat ${String(toBeat)}`,
    loopOff: '⚪ Off',
    fromHere: '⏮️ From here',
    toHere: '⏭️ To here',
    loopFromHere: '⏮️ Loop from here',
    loopToHere: '⏭️ Loop to here',
    saveAsHardBit: '📌 Save as hard bit',
    clearLoop: '❌ Clear loop',
    ramp: '📈 Speed up each loop',
    rampModes: { fixed: '➕ points', relative: '✖️ % of current' },
    rampDone: (percent: number) => `✅ At your target: ${String(percent)}%`,
    clean: '✅ Only after a clean pass',
    cleanMiss: { hold: '⏸️ Hold', back: '⏪ Step back' },
    cleanYes: (percent: number) => `✅ Clean: next pass ${String(percent)}%`,
    cleanRun: (done: number, needs: number, percent: number) =>
      `✅ Clean (${String(done)} of ${String(needs)}): staying at ${String(percent)}%`,
    cleanNo: (accuracy: number, percent: number) =>
      `⏸️ Not clean (${String(accuracy)}%): staying at ${String(percent)}%`,
    cleanBack: (accuracy: number, percent: number) =>
      `⏪ Not clean (${String(accuracy)}%): back to ${String(percent)}%`,
    cleanNoMarked: (percent: number) => `⏸️ Not a clean pass: staying at ${String(percent)}%`,
    cleanBackMarked: (percent: number) => `⏪ Not a clean pass: back to ${String(percent)}%`,
    grow: '🌱',
    growBy: { beat: '🥢 1 beat', bar: '📏 1 bar' },
    growDir: { forward: '➡️ From the start', backward: '⬅️ From the end' },
    growNow: (done: number, total: number, unit: string) =>
      `🌱 ${String(done)} of ${String(total)} ${unit}`,
    growWhole: '🌳 Whole loop',
    shuffle: '🔀 Shuffle',
    shuffleStop: '⏹️ Stop shuffle',
    shufflePasses: '🔁',
    shuffleNow: (name: string, pass: number, of: number, left: number) =>
      `🔀 ${name} · pass ${String(pass)} of ${String(of)} · ${
        left === 0
          ? 'the last bit of this round'
          : `${String(left)} ${left === 1 ? 'bit' : 'bits'} still to come`
      }`,
    fullKeyboard: '🎹 All 88 keys',
    countIn: '🥁 Count-in',
    countInBar: '📏 A bar',
    countInBeats: (n: number) => `🥢 ${String(n)} ${n === 1 ? 'beat' : 'beats'}`,
    click: soundNames.click,
    gap: gapClickName,
    drums: soundNames.drums,
    perBeat: '🎶 Per beat',
    playOn: '🙋 I play on',
    hands: '🖐️ Hands',
    handModes: { auto: '✨ Auto', parts: '🎼 As written', hands: '🖐️ Split for piano' },
    playOnModes: { auto: '✨ Auto', piano: '🎹 Piano', guitar: '🎸 Guitar' },
    autoChose: (choice: string, why: string) => `✨ Auto chose ${choice}: ${why}`,
    handsHelp: [
      "🎼 As written: the file decides. A piano score's treble staff is your right hand and its bass staff your left.",
      '🖐️ Split for piano: the app works out which hand plays each note so your hands never cross. Use it for music written for guitar (like Gran Vals) or another instrument.',
      '✨ Auto: Split for piano when you play the piece on piano and the file has no piano staves of its own; otherwise As written.',
    ],
    playOnHelp: [
      '🎹 Piano: no capo hints, and music written for guitar is split between your hands.',
      '🎸 Guitar: shows a fretboard with the notes on it, and when you transpose, the capo fret that keeps the written shapes. If the fretboard is below the window, 🔼 Fewer controls or 🧘 Distraction-free makes room for it.',
      '✨ Auto: Guitar when a part in the file is named guitar, otherwise Piano.',
    ],
    playStyle: '🎭 How it plays',
    playStyles: { person: '🧑‍🎹 Like a person', written: '🤖 Plain' },
    playedBy: {
      performance: (matched: number, notes: number) =>
        `🎯 Own key presses: ${String(matched)} of ${String(notes)}`,
      app: (swell: boolean, pedal: boolean) =>
        `💡 By the app: tune${swell ? ', swells' : ''}${pedal ? ', pedal' : ''}`,
      file: '📄 As loud as the file says',
      'no-piano': '🎼 No two-staff piano part',
      plain: '🤖 Only what the score says',
    },
    playStyleHelp: [
      '🧑‍🎹 Like a person: loud and soft notes, chords that are not perfectly together, and the pedal.',
      '🎯 Own key presses: this version comes with a list of every key press, so each note is as loud and rings as long as in the performance. The numbers say how many notes of the score were found in that list.',
      '💡 By the app: there is no such list, so the app works out the human touch itself. The tune is brought out, phrases swell and fade, and the pedal is added, unless the file has its own.',
      '📄 As loud as the file says: the file already says how loud each note is, so the app plays it that way and adds nothing.',
      '🎼 No two-staff piano part: there is no piano part with two staves here, so nothing is added.',
      '🤖 Plain: only what the score says. Every note exactly on time, and both hands as loud as each other unless the score says otherwise. Handy when you want to hear the plain notes.',
      '✅ What you see, the speed, the click and how your playing is marked are the same in both.',
    ],
    tails: '🔔 Ringing tails',
    thinOctaves: '✂️ Thin octaves',
    lookAhead: '🔭 Look ahead',
    learnKey: '🎵 Start in C major or A minor',
    fingerFor: (note: string) =>
      `✋ ${note}: press 1 to 5 for its finger, Backspace to clear, Enter when done`,
    fewerControls: '🔼 Fewer controls',
    moreControls: '🔽 More controls',
    handNames: { right: '🫱 Right hand', left: '🫲 Left hand' },
    otherHand: '🔁 Other hand',
    otherHandChord: '🔁 Chord to other hand',
    autoHand: '↩️ Auto hand',
    autoHandChord: '↩️ Auto chord',
    handSaving: '⏳ Saving the hand…',
    handSaved: '✅ Hand saved',
    handSaveFailed: (why: string) => `❌ Could not save the hand: ${why}`,
    iPlay: '👐 I play',
    iPlayModes: {
      none: '🎧 Nothing',
      both: '👐 Both',
      right: '🖐️ Right',
      left: '🤚 Left',
    },
    iPlayCustom: '⚙️ Custom: set by the 👁 and 🔊 buttons',
    iPlayHelp: [
      '🖐️ Right: you play the right hand, so it goes quiet but stays on screen to follow, and the app plays the left hand for you. 🤚 Left is the other way round.',
      '👐 Both: you play both hands, so both go quiet but stay on screen. 🎧 Nothing: the app plays everything, for listening.',
      '⚙️ This is a shortcut for the 👁 and 🔊 buttons on each hand below; change one of those yourself and it reads Custom.',
    ],
    chordNames: '🎸 Chord names',
    notation: '🎼 Notation',
    noteNames: '🔤 Note names',
    suggest: '🤖 Suggested fingering',
    waitForMe: '🎹 Wait for me',
    rhythm: '🎮 Rhythm',
    selfCheck: '✋ Self-check',
    record: '⏺️ Record',
    myTake: '🎧 My take',
    recording: (notes: number) => `⏺️ ${String(notes)} notes`,
    takeReady: (notes: number) => `✅ ${String(notes)} notes`,
    midiSoundOn: '🔊 Piano sound',
    midiSoundOff: '🔇 Piano muted',
    midiAllDevices: '🎹 All MIDI keyboards',
    midiSustain: '🦶 Sustain',
    wait: {
      midiAsking: '⏳ Asking the browser for MIDI…',
      midiUnsupported:
        '🚫 This browser has no MIDI, so only the on-screen keys and your computer keyboard play (Chrome and Edge have MIDI)',
      midiDenied:
        '🚫 MIDI was refused. Allow it in the site settings to use a keyboard; the on-screen keys and your computer keyboard still work',
      midiFailed: (error: string) =>
        `⚠️ MIDI could not start (${error}); the on-screen keys and your computer keyboard still work`,
      midiNone: '🔌 No MIDI keyboard yet: plug one in and it connects by itself',
      midiDevices: (names: string) => `🎹 MIDI keyboard: ${names}`,
      mic: '🎤 Microphone',
      micAsking: '⏳ Asking for the microphone…',
      micListening: (note: string | null) =>
        note === null ? '✅ Listening' : `✅ Listening · ${note}`,
      computerKeys: (from: string, to: string) =>
        `⌨️ Computer keys play ${from} to ${to} (Z and X move the octave)`,
      keysOnScore:
        '✏️ Letter keys pick the score’s drawing tools: click the falling notes or press Play to play again',
      keysDrawing: '✏️ Letter keys pick drawing tools while you draw; finish drawing to play again',
      ready: '▶️ Press Play: the notes stop at each of your notes until you play it',
      waitingFor: (notes: string) => `🎯 Play ${notes}`,
      playing: '🎶 Playing along; it stops at your next note',
      live: (right: number, notes: number, wrong: number, seconds: number) =>
        `✅ ${String(right)}/${String(notes)} first time · ❌ ${String(wrong)} wrong · ⏳ ${String(seconds)} s waited`,
      doneTitle: '🏁 Finished',
      soFarTitle: '⏸️ So far',
      rightFirstTime: (right: number, notes: number) =>
        `✅ ${String(right)} of ${String(notes)} notes right first time`,
      wrongNotes: (count: number) => `❌ ${String(count)} wrong ${count === 1 ? 'note' : 'notes'}`,
      waited: (seconds: number) => `⏳ Waited ${String(seconds)} s`,
      memory: '🧠 From memory',
      memoryCover: '🧠 The stave is covered while you play from memory',
      memoryUseNotes: '🧠 The PDF still shows the score: switch to Notes to play from memory',
      recalled: (recalled: number, of: number) =>
        `🧠 ${String(recalled)} of ${String(of)} recalled from memory`,
      again: '🔄 Start again',
    },
    rhythmBar: {
      ready: '▶️ Press Play and hit the notes in time as they reach the keys',
      playing: '🎶 Play in time as the notes reach the keys',
      grade: {
        perfect: '✨ Perfect!',
        early: '⏪ Early',
        late: '⏩ Late',
        missed: '💨 Missed',
        wrong: '❌ Wrong key',
      },
      live: (accuracy: number, streak: number, perfect: number, good: number, missed: number) =>
        `🎯 ${String(accuracy)}% · 🔥 ${String(streak)} streak · ✨ ${String(perfect)} · 👌 ${String(good)} · 💨 ${String(missed)} missed`,
      accuracy: (percent: number) => `🎯 ${String(percent)}% accuracy`,
      hits: (perfect: number, good: number) =>
        `✨ ${String(perfect)} perfect · 👌 ${String(good)} good`,
      bestStreak: (streak: number) => `🔥 Best streak ${String(streak)}`,
      misses: (missed: number, wrong: number) =>
        `💨 ${String(missed)} missed · ❌ ${String(wrong)} wrong`,
      rush: (ms: number) => `🐇 You rush by about ${String(ms)} ms`,
      drag: (ms: number) => `🐢 You drag by about ${String(ms)} ms`,
      onBeat: '🎯 Right on the beat',
      handBias: (right: string, left: string) => `🫱 Right hand: ${right} · 🫲 Left hand: ${left}`,
      anyKey: '👆 Any key counts',
      timingOnly: '👆 Timing only',
    },
    selfCheckBar: {
      ready: '▶️ Press Play and play on your own instrument; press ; or ❌ whenever it goes wrong',
      playing: '🎶 Playing: press ; or ❌ whenever it goes wrong; a pass with none is clean',
      wrong: '❌ It went wrong',
      marks: (count: number) => `❌ ${String(count)} marked this pass`,
      lastClean: '✅ Last pass: clean',
      lastWrong: (count: number) => `❌ Last pass: ${String(count)} marked`,
      none: '▶️ No pass finished yet',
    },
    showHands: '🖐️ Show hands',
    fretboard: '🎸 Fretboard',
    neckGiven: (notes: number) => `🔴 ${String(notes)} from the file`,
    neckGuessed: (notes: number) => `⚪ ${String(notes)} worked out by the app`,
    neckOff: (notes: number) => `🚫 ${String(notes)} not playable on this neck`,
    neckCut: (notes: number) => `✂️ ${String(notes)} cut short`,
    neckLow: (note: string) => `⬇️ ${note} is too low`,
    neckHigh: (note: string) => `⬆️ ${note} is too high`,
    neckCrowded: (note: string) => `🚫 ${note} is out of reach`,
    neckStopped: (note: string) => `✂️ ${note} is cut short`,
    neckMore: (notes: number) => `➕ ${String(notes)} more`,
    suggestHelp: [
      "🤖 The grey numbers are the app's guess. Click a falling note and press 1 to 5 to put your own there; yours are red and always win over the guess.",
      '🧹 With a note picked, 0, Backspace or Delete takes your number off again, and Enter lets go of the note.',
    ],
    hardBits: '📌 Hard bits',
    hardBitsFailed: '❌ Saved hard bits could not be loaded:',
    hardBitsNotSaved: '❌ Hard bits',
    hardBitsEmpty: '💡 Loop a passage, then save it here to come back to it.',
    best: (percent: number) => `🏆 best ${String(percent)}%`,
    bestHands: (...parts: string[]) => `🏆 ${parts.join(' · ')}`,
    cold: (speed: string, clean?: boolean) =>
      `🧊 cold ${speed}${clean === undefined ? '' : clean ? ' ✅' : ' ❌'}`,
    saveHardBit: '📌 Save loop as hard bit',
    hardBitPrompt: '📌 Name this hard bit',
    hardBitLost: (name: string, from: number, to: number) =>
      `⚠️ “${name}”: bars ${String(from)}–${String(to)} have moved or gone in this score, so it is not looped. Loop the right bars and save them again.`,
    hardBitLostOk: '👍 OK',
    forgetConfirm: (name: string) => `🗑️ Forget the hard bit “${name}”?`,
    heat: '🔥 Trouble spots',
    ribbons: '🎗️ Ribbons',
    ribbonCount: (passes: number) => `🎗️ ×${String(passes)}`,
    rhythmVariation: '🎭 Rhythm variation',
    rhythmVariations: {
      off: '➖ Off',
      longShort: '⏳ Long–short',
      shortLong: '⚡ Short–long',
    },
    variationNoBest: '🎭 varied: no best',
    saveWorst: '🔥 Save the worst bars',
    clearHeat: '🧹 Clear trouble spots',
    clearHeatConfirm: '🧹 Forget which bars you find hard in this piece?',
    worstName: (from: number, to: number) => `🔥 Bars ${String(from)}–${String(to)}`,
    warning: (first: string) => `⚠️ ${first}`,
    samplesFailed: '⚠️ Piano sound unavailable; using a simple synth',
    samplesLoading: (loaded: number, total: number) =>
      `⏳ Piano ${String(loaded)}/${String(total)}`,
    samplesWaiting: '🎹 Piano ready · the fuller sound loads when you pause',
    position: (bar: number, now: string, total: string) =>
      `📍 Bar ${String(bar)} · ${now} / ${total}`,
  },
  sync: {
    authExpired: '🔒 Sign-in expired',
    notSaved: '❌ Not saved',
    offline: '📡 Server unreachable',
    saving: '⏳ Saving…',
    checking: '🔍 Checking…',
    github: '✅ In GitHub',
    notCommitted: '⚠️ Not committed',
    githubUnreachable: '📡 GitHub unreachable',
    savedOnPi: '🥧 Saved on Pi',
    placeNotSynced: '📍 Place not synced',
    changedElsewhere: '⚠️ Changed elsewhere',
  },
  setlistEdits: {
    held: '⚠️ This setlist was changed in another tab or on another device, so your change was not saved. You now see the newest version. Not saved:',
    add: (name: string) => `➕ Add “${name}”`,
    rename: (from: string, to: string) => `✏️ Rename “${from}” to “${to}”`,
    remove: (name: string) => `🗑️ Delete “${name}”`,
    move: (piece: string, name: string) => `🔀 Move ‘${piece}’ in “${name}”`,
    notSaved: (what: string, why: string) => `❌ Still not saved: ${what} (${why})`,
    doAgain: '🔁 Do it again',
    leave: '👍 Leave it',
  },
  changedElsewhere: {
    what: {
      notes:
        '⚠️ These notes were changed in another tab or on another device after you opened them here. What you typed is still in the box above, but it is not saved yet.',
      tags: '⚠️ These tags were changed in another tab or on another device after you opened them here. What you typed is still in the box above, but it is not saved yet.',
      targetBpm:
        '⚠️ This target tempo was changed in another tab or on another device after you opened it here. What you typed is still in the box above, but it is not saved yet.',
      folder:
        '⚠️ This folder was changed in another tab or on another device after you opened it here. What you typed is still in the box above, but it is not saved yet.',
      about:
        '⚠️ This description was changed in another tab or on another device after you opened it here. What you typed is still in the box above, but it is not saved yet.',
    },
    theirs: '📄 The other version:',
    nothing: '🫥 Nothing: it was emptied.',
    keepMine: '✅ Keep mine',
    takeTheirs: '📥 Use the other one',
    keepBoth: '➕ Keep both',
    earlier: '📝 You also typed this here, and it is not saved either:',
    putBack: '🔄 Put this in the box',
    kept: '⚠️ This piece could not be opened, and you have work for it that is not saved. If the piece comes back, for example once Google Drive is connected again, open it to choose what to keep. If it was deleted, copy your text from here first.',
    keptInBrowser:
      '💾 You typed this while the app used browser storage, so the piece may be kept there and not on Google Drive. Switch to browser storage to open it. Pieces that are only in this browser are copied to Google Drive when you connect it again.',
    keptWhat: {
      folder: '📁 Folder you typed:',
      about: '💬 Description you typed:',
      notes: '📝 Notes you typed:',
      tags: '🏷️ Tags you typed:',
      targetBpm: '🎯 Target tempo you typed:',
    },
    throwAway: '🗑️ Throw this away',
  },
  build: {
    dev: '🛠️ Local build',
  },
  noteValues: {
    auto: '✨ Auto',
  },
  metronome: {
    start: '▶️ Start',
    stop: '⏹️ Stop',
    tap: '👆 Tap',
    beats: '🥁 Beats',
    sound: '🎚️ Sound',
    sounds: soundNames,
    groove: '🎼 Groove',
    grooves: {
      rock: '🎸 Rock/pop',
      ballad: '🌙 Ballad',
      waltz: '💃 Waltz',
      sixeight: '🌊 6/8',
      swing: '🎷 Swing/shuffle',
      bossa: '🌴 Bossa nova',
    },
    accent: '💥 Accent 1',
    trainer: '🏋️ Speed trainer',
    gap: gapClickName,
    gapOn: '🔊',
    gapOff: '🔇',
    gapNow: (bar: number, of: number) => `🤫 Silent bar ${String(bar)} of ${String(of)}`,
    startFailed: (why: string) => `❌ Could not start the sound: ${why}`,
  },
  looper: {
    loadingWaveform: '⏳ Loading waveform…',
    empty:
      '🎧 Add a backing track (MP3, M4A, OGG, WAV or FLAC), or record yourself, to slow it down and loop sections.',
    markStart: '🅰️ Set loop start',
    markEnd: '🅱️ Set loop end',
    save: '💾 Save loop',
    clear: '🧹 Clear',
    loadFailed: (error: string) => `❌ Saved loops could not be loaded: ${error}`,
    trackFailed: (why: string) => `❌ This track could not be loaded: ${why}`,
    trackFailedUnknown: '❌ This track could not be loaded. The file may be damaged or not audio.',
    playFailed: (why: string) => `❌ This track could not be played: ${why}`,
    notSaved: (error: string) => `⚠️ Loops not saved: ${error}`,
    saved: (name: string) => `🔁 ${name}`,
    namePrompt: '🏷️ Name this loop',
  },
  recording: {
    record: '🎙️ Record myself',
    starting: '⏳ Waiting for the microphone…',
    countingIn: (beat: number) => `🥁 ${String(beat)}…`,
    countInFailed: (error: string) =>
      `❌ Could not play the count-in, so nothing was recorded: ${error}`,
    recording: (time: string) => `⏺️ Recording ${time}`,
    stop: '⏹️ Stop recording',
    preparing: '⏳ Preparing your recording…',
    yours: (time: string) => `🎧 Your recording · ${time}`,
    option: '🎙️ Your recording',
    keep: '💾 Keep as a track',
    saving: '⏳ Saving the track…',
    saved: (name: string) => `✅ Saved as the track ${name}`,
    keepFailed: (error: string) => `❌ Could not save the track: ${error}`,
    discard: '🗑️ Discard recording',
    failed: (error: string) => `❌ Could not record: ${error}`,
    unsupported: '❌ This browser cannot record audio.',
    recorderError: '❌ The recording failed and was thrown away. Try again.',
    nothingRecorded: '❌ Nothing was recorded. Check the microphone and try again.',
    limit: (minutes: number) =>
      `⏱️ Recording stopped at ${String(minutes)} minutes, the biggest a track can be.`,
  },
  session: {
    start: '⏱️ Start a timed session',
    minutesLabel: '⏲️ Minutes per item',
    twoRounds: '🔁 2 rounds',
    round: (round: number, rounds: number) => `🔁 Round ${String(round)} of ${String(rounds)}`,
    title: '⏱️ Timed session',
    item: (n: number, total: number, name: string) =>
      `📌 ${String(n)} of ${String(total)}: ${name}`,
    left: (clock: string) => `⏳ ${clock} left`,
    finishing: '⏰ Time’s up: finishing this pass',
    timeUp: '⏰ Time’s up',
    itemGone: '⚠️ This item is gone, so there is nothing to practise here. Open the next item.',
    next: '➡️ Next item',
    unkeptTakeConfirm:
      '🎙️ Your recording has not been kept as a track, and opening the next item throws it away. Open the next item anyway?',
    finishList: '🏁 Finish the list',
    more: (minutes: number) => `➕ ${String(minutes)} more minutes`,
    end: '⏹️ End session',
    summaryTitle: '🏁 Session finished',
    summary: (done: number, total: number, minutes: number) =>
      `✅ ${String(done)} of ${String(total)} items · ⏱️ ${String(minutes)} min`,
    close: '👍 Close',
    noteLabel: '📝 Next time…',
    noteSave: '💾 Save note',
    noteSaved: (name: string) => `✅ Saved for next time: ${name}`,
    noteCleared: (name: string) => `✅ Note cleared: ${name}`,
    notesTitle: '📝 Notes for next time',
    pieceNotes: '📝 Next time on this piece',
    pieceNote: (label: string, text: string) => `📝 ${label}: ${text}`,
  },
  timer: {
    practise: '▶️ Practise',
    resume: '▶️ Resume',
    topTempo: '🎯 Top clean tempo (bpm, optional)',
    note: '📝 Note',
    log: '💾 Log',
    keepGoing: '💪 Keep going',
    slept: (minutes: number) =>
      `💤 The computer was asleep, so about ${String(minutes)} min was left out. Press Resume to carry on.`,
    discard: '🗑️ Discard',
  },
  log: {
    streak: '🔥 Day streak',
    week: '⏱️ Minutes this week',
    sessions: '📚 Sessions logged',
    lastFourWeeks: '📅 Last four weeks',
    recent: '🕘 Recent sessions',
    empty: '📭 Nothing logged yet. Open a piece and press Practise.',
    bpm: (bpm: number) => `🎯 ${String(bpm)} bpm`,
  },
  nav: {
    library: '📚 Library',
    tools: '⏱️ Metronome & tuner',
    support: '💖 Support',
    privacy: '🔒 Privacy',
    metronomeRunning: (bpm: number) => `⏱️ ${String(bpm)} bpm ■`,
    finding: '⏳ Finding your place…',
    lost: '🌌 Lost in space',
    backToLibrary: '⬅️ Back to the library',
  },
  tools: {
    title: '🧰 Tools',
    tuner: '🎤 Tuner',
    metronomeHint: '💡 Space or M starts and stops it; + and − nudge the tempo on a score page.',
  },
  pwa: {
    install: '📲 Install the app',
    installHint:
      '💡 Puts the app on your Home Screen, where it opens like any other app, with the whole screen for the music.',
    installIos: '💡 In Safari, tap Share, then “Add to Home Screen”.',
    newVersion: '🆕 New version',
    reload: '🔄 Reload',
    later: '⏰ Later',
  },
  problem: {
    start: '🐞 Record a sound problem',
    collects: (minutes: number) =>
      `💡 Press it, then play until the sound goes wrong. It writes down the app’s own log and measurements of the sound, for ${String(minutes)} minutes at most, and sends them to the agent who looks after the app. It records no sound and never uses the microphone.`,
    running: '🔴 A recording is running. Its buttons float over every page.',
    recording: (time: string) => `🔴 Recording ${time}`,
    mark: '💥 It crackled now',
    marked: (times: number) => `💥 It crackled now ×${String(times)}`,
    stop: '⏹️ Stop and send',
    sending: '⏳ Sending the recording…',
    sent: (id: string) => `✅ Sent. This is report ${id}; tell the agent that number.`,
    atTheLimit: (minutes: number) => `⏱️ It stopped by itself after ${String(minutes)} minutes.`,
    kept: '📴 Not sent yet, but safe: it is kept on this device and goes by itself when it can.',
    notStored:
      '⚠️ Not sent yet, and this device could not store it. Keep this page open until it is sent: closing or reloading the page loses the recording.',
    waiting: (n: number) =>
      n === 1
        ? '📴 1 recording of a problem is waiting on this device. It goes by itself when it can.'
        : `📴 ${String(n)} recordings of problems are waiting on this device. They go by themselves when they can.`,
    why: (message: string) => `⚠️ ${message}`,
    sendAgain: '📤 Send again',
    throwAway: '🗑️ Throw away',
    throwAwayConfirm: (n: number) =>
      n === 1
        ? '🗑️ Throw away the recording that is waiting? This removes only the copy on this device. If it has already arrived, the agent keeps it.'
        : `🗑️ Throw away the ${String(n)} recordings that are waiting? This removes only the copies on this device. Any that have already arrived, the agent keeps.`,
    close: '👌 Close',
  },
  libraryZip: {
    title: '📦 Your library',
    download: '📦 Download my library',
    preparing: '⏳ Preparing your library…',
    downloaded: (name: string) => `✅ Downloaded ${name}`,
    downloadFailed: (reason: string) => `❌ Could not download your library: ${reason}`,
    downloadHint:
      '💡 One zip of every piece, score, recording and drawing, with your own practice log, best speeds and place. Keep it as a copy, or import it into the public app to keep your library in your own Google Drive.',
    import: '📥 Import a library',
    importing: '⏳ Importing…',
    importingProgress: (done: number, total: number) =>
      `⏳ Importing… ${String(done)} of ${String(total)} pieces`,
    imported: (copied: number, alreadyThere: number) =>
      `✅ ${String(copied)} ${copied === 1 ? 'piece' : 'pieces'} imported${alreadyThere > 0 ? ` (${String(alreadyThere)} already here, left as they are)` : ''}`,
    importFailed: (reason: string) => `❌ Could not import: ${reason}`,
    importHintDrive:
      '💡 Pick a library zip (📦 Download my library in the Pi app) to copy its pieces into your Google Drive. Pieces already here are left as they are.',
    importHintLocal:
      '💡 Pick a library zip (📦 Download my library in the Pi app) to copy its pieces into this browser. Sign in with Google Drive first to keep them in your Drive.',
  },
  tuner: {
    start: '🎤 Start tuner',
    stop: '⏹️ Stop listening',
    reading: (cents: number, hz: string) =>
      `🎯 ${cents > 0 ? '+' : ''}${cents.toFixed(1)} cents · ${hz} Hz`,
    playString: '🎸 Play a string',
    notListening: '🔇 Not listening',
    tuning: '🎼 Tuning',
    micUnavailable: (error: string) => `❌ Microphone unavailable: ${error}`,
    droneFailed: (error: string) => `❌ Could not play the note: ${error}`,
    tunings: {
      standard: '🎸 Standard (E A D G B E)',
      'drop-d': '🎸 Drop D (D A D G B E)',
      'half-down': '🎸 Half step down (E♭ A♭ D♭ G♭ B♭ E♭)',
      dadgad: '🎸 DADGAD',
      'open-g': '🎸 Open G (D G D G B D)',
      'open-d': '🎸 Open D (D A D F♯ A D)',
    },
  },
  drawings: {
    loadFailed: '❌ Could not load the drawings, so drawing is paused to protect them:',
    notSaved: '⚠️ Drawings not saved yet:',
    loading: '⏳ Loading drawings…',
    undo: '↩️ Undo',
    redo: '↪️ Redo',
  },
  score: {
    openFailed: '❌ Could not open this PDF:',
    opening: '⏳ Opening score…',
    turnPage: '🔄 Turn',
  },
  practiceChart: {
    empty: '📈 Log a session with a tempo to see your progress here.',
    target: (bpm: number) => `🎯 ${String(bpm)}`,
  },
  turnBars: {
    toggle: '📖 Turn by bars',
    countdown: (bars: number) => `📖 Turn in ${String(bars)} bar${bars === 1 ? '' : 's'}`,
    unset: (page: number) => `📖 Set the bars on page ${String(page)} to turn it`,
    saving: '⏳ Saving…',
    saved: '✅ Saved',
    failed: (why: string) => `❌ Not saved: ${why}`,
    invalid: '⚠️ 1 to 64',
  },
  history: {
    button: '📈 History',
    title: (name: string) => `📈 History: ${name}`,
    loading: '⏳ Loading the history…',
    failed: (why: string) => `❌ Could not load the history: ${why}`,
    empty: '📈 No new best yet. Beat the best and it shows here.',
    summary: (bests: number, days: number) =>
      `📈 ${String(bests)} new best${bests === 1 ? '' : 's'} on ${String(days)} day${days === 1 ? '' : 's'}`,
  },
  loop: {
    switch: '🔁 Loop',
  },
  notation: {
    draw: '✏️ Draw',
    drawFailed: '❌ Could not draw the notation:',
    drawing: '⏳ Drawing the notation…',
    zoom: '🔍 Notation',
    barsDiffer:
      '⚠️ The drawing layer is off for this file: the notation and the music disagree on its bars.',
  },
  storage: {
    localOnly: '💾 Saved in browser',
    connectDrive: '☁️ Sign in with Google Drive',
    connecting: '⏳ Connecting Drive…',
    reconnectDrive: '🔑 Reconnect Google Drive',
    driveFirst:
      '🔌 Google Drive is not connected yet, so this cannot be saved now. When it is connected again (use the button at the top), you can choose here.',
    driveConnected: '☁️ Google Drive',
    driveAccount: (who: string) => `👤 ${who}`,
    driveFolder: '📁 Stored in Drive: Per Chordas Ad Astra',
    refreshDrive: '🔄 Refresh from Drive',
    disconnectDrive: '🚪 Switch to browser storage',
    copiedToDrive: (copied: number, alreadyThere: number) =>
      `✅ ${String(copied)} ${copied === 1 ? 'piece' : 'pieces'} from this browser copied to Google Drive${alreadyThere > 0 ? ` (${String(alreadyThere)} already there, left as they are)` : ''}`,
    error: (message: string) => `⚠️ ${message}`,
  },
} as const;

export const tips = {
  fileCheck: {
    title: 'What the file says about the instrument it was written for',
  },
  keys: {
    help: 'Every keyboard shortcut. Keys never fire while you type in a text box; Space still plays after you click a tick box, slider or button',
  },
  distractionFree: {
    button:
      'Distraction-free: only the music, full screen. The controls come back when the mouse moves or Tab is pressed (backslash turns it on and off, Esc leaves)',
  },
  common: {
    help: (what: string) => `Explain: ${what}`,
  },
  source: {
    urlPlaceholder: 'https://musescore.com/user/…/scores/…',
    starsPlaceholder: '4.8',
    ratingsPlaceholder: '120',
    viewsPlaceholder: '15k',
    form: 'Where this piece came from',
    open: 'Opens the page this piece came from, in a new tab',
    edit: 'Change the link or the rating',
    add: 'Paste a link to where this piece came from, and what it is rated there',
    forTarget: 'Whether this link is for the whole piece or for one of its files',
    cardStars: (site: string) => `Rated on ${site}`,
  },
  find: {
    placeholder: 'chopin nocturne',
    searchLabel: 'Search free scores by composer or title',
    sourcePage: 'Opens the page this score came from, in a new tab',
    licence: 'Opens the licence this score is shared under, in a new tab',
    results: 'Scores found',
  },
  library: {
    tagsPlaceholder: 'fingerstyle, learning',
    pin: (title: string) => `Pin ${title}`,
    unpin: (title: string) => `Unpin ${title}`,
    pinTitle: 'Pin to the top',
    unpinTitle: 'Unpin',
    versions: 'Versions you can hear and play along with',
    key: 'The key all the versions are in now',
    scores: 'PDF scores',
    tracks: 'Backing tracks',
    target: 'Target tempo',
    moveUp: 'Move up',
    moveDown: 'Move down',
    continue: 'Continue where you left off',
    setlists: 'Setlists',
    search: 'Search…  ( / )',
    searchLabel: 'Search pieces',
    sortLabel: 'Sort pieces',
    reverse: 'Reverse order',
    pickForMe: 'Open a piece at random, favouring ones you have not practised lately',
    tagFilter: 'Filter by tag',
    folders: 'Folders',
    folderTrail: 'Where you are in the folders',
    today: {
      list: 'Suggestions for what to practise today',
      doneFor: (what: string) => `Hide ${what} until tomorrow`,
      warmUp:
        'Tagged warm-up, so it comes first in Practise today and in a timed session until you mark it done for the day',
    },
  },
  pwa: {
    install: 'Put the app on this device',
    reload: 'Loads the new version; what you saved stays',
    later: 'Hides this; the new version comes the next time the app opens',
  },
  problem: {
    bar: 'Recording a sound problem',
    start:
      'Starts writing down what the app and its sound do, so that an agent can see why it crackled',
    mark: 'Press it the moment you hear a crackle; press it as often as it happens',
    stop: 'Stops, and sends the log and the measurements',
    sendAgain: 'Tries to send what is waiting now',
    throwAway: 'Deletes what is waiting on this device, without sending it',
    close: 'Hides this message',
  },
  piece: {
    layoutGroup: 'Page layout',
    about: 'What this piece is about',
    aboutPlaceholder: 'A slow waltz in two halves, good for evenings',
    folderPlaceholder: 'Guitar to piano/Tárrega',
    folderPicks: 'Your folders',
    scoreCompact: 'Hide or show the top menu and the title bar, to give the score more room (C)',
    turnPage: 'Turn this page a quarter turn clockwise, for everyone who opens this score',
    layouts: {
      page: 'Fit one whole page',
      spread: 'Two pages side by side',
      width: 'Fit the page width',
    },
    viewGroup: 'View',
    views: {
      score: 'The PDF score only',
      split: 'The PDF beside the falling notes',
      notes: 'Falling notes and keyboard only (Space plays)',
    },
    musicFile: 'Music file',
    bookmark: 'Bookmark the current position',
    bookmarks: 'Bookmarks',
    deleteBookmark: (name: string) => `Delete bookmark ${name}`,
    spotTarget: (name: string) =>
      `Give ${name} a target tempo so it shows up in Practise today, or change or clear its target`,
    spotRecord: (name: string) =>
      `Record the tempo you managed ${name} at today; only a faster tempo than your best is kept`,
    ladder: (name: string) =>
      `Play ${name} with the metronome starting below your target and stepping up every few bars until the target, then holding there`,
    ladderStop: (name: string) => `Stop the tempo ladder on ${name}`,
    ladderRecord: (name: string, bpm: number) =>
      `Record ${String(bpm)} bpm, the tempo the ladder reached, as your best on ${name}; nothing is saved until you press this`,
    spotChip: (name: string, best: number, target: number) =>
      `Hard spot ${name}: your best is ${best > 0 ? String(best) : 'not set'} of a ${String(target)} bpm target. Click to jump there`,
    notesPlaceholder: 'Practice notes, chord shapes, what to focus on…',
    rename: 'Click to rename',
    pin: 'Pin to the top of the library',
    unpin: 'Unpin from the top of the library',
    dock: 'Practice tools',
    tools: 'Show or hide the practice tools',
    bar: 'Tools, view and playing',
    fingerDraws: 'Draw with a finger; when this is off, a finger scrolls, pinches and turns pages',
    remove: (name: string) => `Remove ${name}`,
  },
  musicKeys: {
    line: 'The key you will see, play and hear, and the key it came from',
    choose: 'Key of every version of this piece',
    learning:
      'Moves every version by the shortest way to C major, or to A minor when the piece is in a minor key. Those use the white keys most',
    originalKey: 'Moves every version to the key the composer wrote the piece in',
    asWritten: 'Shows and plays every version in the key its own file is written in',
    original:
      'With this filled in, every version can say how far it was moved from the key the composer chose',
  },
  versions: {
    open: 'Open this version in Play-along',
    edit: 'Say what this version is like and how hard it is',
    all: 'All the versions of this piece, to pick another one',
    choose: 'Versions of this piece',
    carryOn: 'Goes back to where you were in this piece',
    openScore: 'Shows the PDF pages',
    listen: 'The app plays this version on its own piano',
    plays: {
      original:
        'This version has a list of every key press in the recorded performance: when, how hard and how long it rings. The app plays that list on its own piano',
      'from-score':
        'The timing, loudness and pedal were worked out from the written notes and kept as a list of key presses. The app plays that list on its own piano',
      score:
        'This version has no list of key presses, so the app reads the written notes and works out the loudness and pedal itself',
    },
    seek: 'Place in the music',
    form: 'What this version is like',
    aboutPlaceholder: 'The tune in the right hand, no big stretches',
  },
  playAlong: {
    panel: 'Play-along',
    lookAhead:
      'How many seconds of music the falling notes show; Ctrl + scroll over the falling notes zooms too, and the names and finger numbers stay the same size',
    lookAheadLess: 'Show fewer seconds, with bigger notes',
    lookAheadMore: 'Show more seconds, to see further ahead',
    resize:
      'Drag to give the stave or the falling notes more room; double-click to go back to automatic',
    waitForMe:
      'The falling notes stop at each note or chord of yours until you play it, then carry on; play on a MIDI keyboard, the on-screen keys or your computer keyboard. With nothing muted you play every note you can see; mute a hand to play just that one, and a hidden hand is left to the app',
    rhythm:
      'Continuous rhythm mode: the music keeps moving and grades each note you play in real time as Perfect, Early, Late or Missed, tracking your streak and accuracy',
    selfCheck:
      'For playing on a real guitar or piano with no keyboard connected: the music keeps moving and you press ; or the ❌ button whenever you slip. A pass you marked nothing on counts as clean, so Only after a clean pass, Grow the loop, hard-bit best speeds and Trouble spots all work as they do in Rhythm',
    selfCheckWrong:
      'Mark the pass playing now as wrong (;). The bar you were playing about a third of a second ago is the one counted, because that is how long it takes to react, and a pass with any mark is not clean',
    takeRecording: (notes: number) => `Recording a take: ${String(notes)} notes so far`,
    takeReady: (notes: number, time: string) =>
      `Take ready: ${String(notes)} notes over ${time}; My take plays it`,
    record:
      'Record what you play while the piece plays, from a MIDI keyboard, the on-screen keys or your computer keyboard; it replaces the last take, and with a loop only the last pass is kept. Press again to stop, or press Pause; Q does the same',
    recordNotInWait:
      'Wait for me stops the music for you, so there is nothing to time a take against; switch it off, or use Rhythm, to record',
    myTake:
      'Hear your last take with the other parts, at the current speed; Space or this button stops it. Your notes show as teal outlines on the falling notes',
    myTakeEmpty:
      'Nothing recorded yet: press Record, play the piece and play some notes, then Pause. A take is forgotten when you change the transposition or the loop, or reload',
    midiSound:
      'Play live keys through the browser piano; mute this if your digital piano already has its own speakers',
    midiDevice: 'Choose which connected MIDI keyboard to listen to',
    midiSustain: 'Sustain pedal is held down',
    anyKey:
      'Any key counts: tap the rhythm on any key and each tap is judged on timing alone, sounding the notes written at that moment; a tap with no note due is wrong and silent. A pass played this way never raises the best speed of a hard bit',
    memory:
      'From memory: the notes you have not played yet are hidden on the falling notes and the stave, with their fingering and key outlines. A wrong key, or four seconds stuck at a note, shows it and counts as not recalled. The PDF is not covered, so use the Notes view',
    rhythmResult: 'How that rhythm run went: accuracy, hits, best streak and misses',
    bias: 'The middle of how early or late your hits were, in real time at any speed; it includes any delay in your keyboard or speakers',
    waitResult: 'How that went: notes right first time, wrong notes and time spent waiting',
    waitInputs: 'Where your playing comes from',
    mic: 'Listen through the microphone and wait for the notes you play on a real guitar or piano, one note at a time. Only the note counts, not its octave, and one note of a chord is enough. Use headphones for the piano sound, or switch it off',
    micNotInRhythm:
      'The microphone hears a note 60 to 120 ms late, too slow to be graded in time, so it works in Wait for me only',
    micHeadphones:
      'The microphone also hears the app’s own piano sound from your speakers: wear headphones, or mute the piano sound',
    showHands:
      'Two see-through hands drawn over the keyboard that glide to each new position, with the finger numbers on the fingertips, and a finger that dips and lights up when it presses; the fingers are the same ones as the numbers on the falling notes',
    fretboard:
      'A guitar neck under the keys that shows where each sounding note is played, at the pitch you hear. A red ring is a string and fret written in the file, a grey dashed ring is the app’s own choice. When you transpose up, the capo is drawn where the capo hint says and the shapes stay as written. If the neck is below the window, Fewer controls or Distraction-free makes room for it',
    neck: 'Guitar neck with the notes sounding now, the thinnest string at the top',
    neckGiven:
      'Notes with a red ring: the file says which string and fret. A written position is used only when it sounds the note being played',
    neckGuessed:
      'Notes with a grey dashed ring: the file does not say where to play them, so the app picked one note per string, within reach of one hand and close to the notes before',
    neckOff:
      'Notes you hear that this guitar cannot play here: lower or higher than the neck, or more than one hand can hold at once. Each is named beside the neck while it sounds',
    neckCut:
      'Notes that are written to ring on while their string or your hand is needed for a new note. Each is named beside the neck from that moment on',
    suggestName: 'Suggested fingering',
    suggest:
      'Grey finger numbers worked out by the app wherever neither the file nor you has given one; red numbers always win',
    learnKey:
      'When music is added, set its key to C major (or A minor for a minor key) by the nearest way; the file is not changed and the Key control can put it back',
    compact: 'Hide or show the settings rows, to give the falling notes more room (C)',
    barStrip: 'Bars: click to jump, drag across bars to loop them, right-click for loop options',
    play: 'Play or pause (K)',
    toStart: 'Back to the start',
    previousBar: 'Previous bar',
    previousBarTitle: 'Previous bar (,)',
    nextBar: 'Next bar',
    nextBarTitle: 'Next bar (.)',
    speed: 'Speed ([ and ])',
    speedLabel: 'Play-along speed',
    slower: 'Half a percent slower ([)',
    faster: 'Half a percent faster (])',
    exactSpeed: 'Exact speed in percent; press Enter to apply',
    rampStep: {
      relative: 'How much faster each time round, as a percent of the current speed',
      fixed: 'How many percentage points faster each time round',
    },
    rampMode: 'Whether the step is added as percentage points or as a percent of the current speed',
    rampModes: {
      fixed: 'The same number of points each time: 60% then 61% then 62% with a step of 1',
      relative:
        'A percent of the current speed each time: 60% then 63% then 66.15% with a step of 5',
    },
    rampTarget: 'Stop speeding up at this speed, in percent',
    rampNext: (percent: number) => `Next loop pass will play at ${String(percent)}%`,
    rampDone: 'The speed has reached your target, so every pass from here plays at it',
    clean:
      'Speed up only after a pass you played cleanly, and raise the best speed of a hard bit only for such a pass. Needs Rhythm or Self-check, and Speed up each loop',
    cleanNeedsRhythm: 'Switch on Rhythm or Self-check, and Speed up each loop, to use this',
    cleanAccuracy:
      'How much of the pass counts as clean, in percent: the notes you hit on time or nearly on time, out of every note you were asked for and every wrong key. In Self-check any mark makes a pass not clean, so this does not apply',
    cleanRuns: 'How many clean passes in a row it takes before the loop speeds up',
    cleanMiss: 'What a pass that was not clean does to the speed',
    cleanMisses: {
      hold: 'Stay at the same speed until a pass is clean',
      back: 'Go back down by one step, never below the speed you started at',
    },
    cleanVerdict: (accuracy: number) => `The last pass scored ${String(accuracy)}%`,
    growLabel: 'Grow the loop',
    grow: 'Start with one bar or beat of the loop and add one after each clean pass, until the whole loop plays. It never shrinks; the speed is held until the whole loop plays',
    growBy: 'How much each clean pass adds to the part of the loop that plays',
    growDir: 'Add bars or beats after the start of the loop, or before its end',
    growUnjudged:
      'With no Rhythm, Wait for me or Self-check on, nothing judges a pass, so the loop grows after every pass',
    shuffle:
      'Play your hard bits in a shuffled order, each one for the number of passes you choose and then the next, without stopping. Every bit comes up once before any comes round again. Picking a bit, changing the loop or pressing this again turns it off',
    shuffleStop:
      'Stop the shuffle and keep looping the hard bit that is playing now; the loop and the speed stay as they are',
    shuffleNeedsTwo: 'Save at least two hard bits to shuffle between them',
    shuffleHoldsRamp:
      'While hard bits shuffle the speed is held, so it does not speed up each loop',
    shufflePasses: 'How many passes each hard bit gets before the shuffle moves on to the next',
    down: 'Transpose down a semitone',
    up: 'Transpose up a semitone',
    capo: (fret: number, key: string) =>
      `On guitar: capo on fret ${String(fret)} and play the written shapes to sound ${key}`,
    exportXml: (key: string) => `MusicXML in ${key}, for MuseScore or any notation program`,
    exportMidi: (key: string) => `MIDI in ${key}, repeats played out`,
    barEdge:
      'Drag up or down along the bar numbers to loop from one beat to another; click a bar number to go to that bar; right-click for loop options',
    loopMenu: 'Loop actions',
    fromHere: 'Start the loop at the current beat (I)',
    toHere: 'End the loop at the beat line nearest to here (N)',
    clearLoop: 'Clear the loop',
    ramp: (step: number, target: number, mode: RampMode) =>
      mode === 'fixed'
        ? `Each time the loop comes round, add ${String(step)} percentage points to the speed until ${String(target)}%`
        : `Each time the loop comes round, play it ${String(step)}% faster until ${String(target)}%`,
    countIn: 'Clicks before the music starts, and again each time a loop goes back round',
    countInLength: 'How long the count-in is: a bar, or a number of beats',
    click: 'A metronome click on every beat while it plays',
    gap: 'Play the click for some bars, then leave it silent for some, over and over, counting from the loop start or the bar you pressed Play at, so you keep the time yourself',
    gapPlay: 'How many bars the click plays',
    gapMute: 'How many bars the click is silent',
    drums:
      'A drum beat on every beat while it plays, instead of the click: waltz for three beats, 6/8 for compound time, rock/pop otherwise; the count-in becomes side sticks and a hat',
    playOn: 'The instrument you play this on; guitar shows a fretboard and capo hints',
    hands: 'Which hand plays each note',
    handModes: {
      auto: 'Let the app choose',
      parts: "Use the file's own staves: treble is the right hand, bass the left",
      hands: 'Work out the hands so they never cross; for guitar music played on piano',
    },
    playStyle: 'How the app plays the notes: with a human touch, or only what the score says',
    playStyles: {
      person: 'Loud and soft, the hands a hair apart, and the pedal, like somebody at the piano',
      written: 'Every note exactly on time and as loud as the score says, with nothing added',
    },
    playOnModes: {
      auto: 'Let the app choose from the part names',
      piano: 'You play this on piano',
      guitar: 'You play this on guitar; shows a fretboard and capo hints',
    },
    handNames: { right: 'right hand', left: 'left hand' },
    handBar: 'Which hand the picked note is in',
    otherHand:
      'Move the picked note to the other hand; its neighbours are split again around it, and it is kept for this piece',
    otherHandChord:
      'Move every note struck with the picked note in the same hand to the other hand, in one go',
    autoHand: 'Give the picked note back to the hands the app works out',
    autoHandChord:
      'Give the notes of this chord that you moved back to the hands the app works out',
    handsNotLoaded: 'The saved hands have not loaded yet',
    iPlay:
      'Which hand you play yourself; the app plays the other, and yours stays on screen but silent',
    iPlayModes: {
      none: 'You play nothing; the app plays both hands',
      both: 'You play both hands; the app is silent and both hands stay on screen',
      right: 'You play the right hand; the app plays the left',
      left: 'You play the left hand; the app plays the right',
    },
    chordNames:
      'Name each new harmony of the left hand (G, Am, D7, C/E) on the falling notes, one chord a bar, spelled for the key it now sounds in',
    thinOctaves:
      'Where the tune is written in octaves, leave out the lower copy (not drawn, not played), so one hand is not stretched over an octave and the other is free for the bass and chords',
    tails:
      'Draw each note as a short strike with a thin tail while it rings, so long notes do not look like keys to hold down; catch them with the pedal',
    perBeat:
      'How many clicks or hi-hat hits in each beat. Auto adds more as you slow down so the gaps stay short; ♫ is eighths (three a beat in 6/8), ♬ sixteenths. The drums keep their own pattern at every setting',
    groove:
      "The drum pattern this piece's time signature calls for. The metronome's Groove menu is separate and only plays with the metronome",
    hardBits: 'Hard bits',
    hardBitsNotSaved: (why: string) =>
      `The last change to your hard bits was not saved: ${why}. They were put back as the server holds them. The next save that works clears this`,
    hardBit: (from: number, to: number) => `Loop bars ${String(from)}–${String(to)}`,
    hardBitBeats: (fromBar: number, fromBeat: number, toBar: number, toBeat: number) =>
      `Loop bar ${String(fromBar)} beat ${String(fromBeat)} to bar ${String(toBar)} beat ${String(toBeat)}`,
    forget: (name: string) => `Forget ${name}`,
    heat: 'Colour the bars you keep getting wrong on the bar strip. A missed or wrong note in Rhythm, a wrong key or a wait of two seconds or more in Wait for me, or a mark you press in Self-check, counts against a bar. It shows once the bar has been played twice and fades as you play it well. It only fills in while Rhythm, Wait for me or Self-check is on, and is kept for you on every device',
    heatCell: (level: number, plays: number) =>
      `Trouble level ${String(level)} of 3 after ${String(plays)} plays`,
    ribbons:
      'Loop ribbons: a ribbon under the bars for each stretch you loop, from its exact start to its exact end. The number counts whole rounds, played from the first note to the last without a pause, a jump or a speed change. Darker blue means more rounds. A ribbon goes hollow after 14 days without a round and leaves the strip after 45, and it comes back with its count when you loop it again. Click one to loop it, right-click for more. Kept for you on every device',
    rhythmVariation:
      'Practise a fast passage in other rhythms: each pair of equal notes inside a beat is played long then short, or short then long, and the falling notes, the sound, the notation and Rhythm, Wait for me and Self-check all follow. Notes that have no equal partner, triplets and notes held across the beat stay as written, and the bars, loops and ribbons stay on the written bars. A pass played this way never raises the best speed of a hard bit. Kept for this piece and for you',
    rhythmVariations: {
      off: 'Play the rhythm as written',
      longShort:
        'Long then short: the first note of each pair gets three quarters of the pair, the second a quarter',
      shortLong:
        'Short then long: the first note of each pair gets a quarter of the pair, the second three quarters',
    },
    variationNoBest:
      'Rhythm variation is on, so a pass played now does not count towards the best speed of a hard bit',
    ribbon: (passes: number, today: number, last: string, top: number) =>
      `Looped ${String(passes)} ${passes === 1 ? 'time' : 'times'}, ${String(today)} today. Last looped ${last}. Fastest whole round ${String(top)}%`,
    ribbonBitCount: (passes: number) => `Whole rounds looped: ${String(passes)}`,
    cold: (day: string, when: string, speed: string, clean?: boolean) =>
      `Cold try: the first whole pass of ${day} (${when}), played at ${speed}${clean === undefined ? '' : clean ? ' and clean' : ' and not clean'}. It is what you could do before warming up; the first whole pass of the next day you play this bit replaces it`,
    saveWorstEmpty:
      'No bar has been marked as a trouble spot yet. Play a bar in Rhythm, Wait for me or Self-check a few times and the bars you get wrong show up on the bar strip',
    parts: 'Parts',
    show: (part: string) => `Show ${part}`,
    hide: (part: string) => `Hide ${part}`,
    mute: (part: string) => `Mute ${part}`,
    unmute: (part: string) => `Unmute ${part}`,
  },
  sync: {
    authExpired: 'Your Google sign-in has expired. Click to reload and sign in again.',
    offline: 'Changes cannot be saved until it is back.',
    saving: 'Sending your change to the Pi.',
    github: (lastPush: string) =>
      lastPush ? `Everything is in GitHub (last push ${lastPush}).` : 'Everything is in GitHub.',
    notCommitted: (retry: string, error: string) =>
      `Saved on the Pi, but git could not commit it. Retrying ${retry}. ${error}`,
    githubUnreachable: (waiting: number, retry: string, error: string) =>
      `Saved on the Pi; ${String(waiting)} commit(s) waiting. Retrying ${retry}. ${error}`,
    savedOnPi: (pending: number) =>
      `Committing to GitHub shortly (${String(pending)} change(s) pending).`,
    placeNotSynced: (why: string) =>
      `Your place (where you were, your zoom and your looper) is kept in this browser but could not be sent to the server, so another device will not see it yet: ${why}. It is sent again with the next change.`,
    changedElsewhere: (alsoFailing: string) =>
      `Something you changed here was also changed in another tab or on another device, so yours is not saved yet. Click to choose which one to keep.${alsoFailing === '' ? '' : ` ${alsoFailing}`}`,
  },
  setlistEdits: {
    doAgain: 'Make your change on top of the newest version',
    leave: 'Keep the newest version as it is and drop your change',
  },
  changedElsewhere: {
    keepMine: 'Save what is in the box above in place of the other version',
    takeTheirs: 'Put the other version in the box and drop what you typed here',
    keepBoth: 'Save the other version with what you typed added below it',
    putBack: 'Swap this with what is in the box above; nothing is lost',
    throwAway: 'Drop this text for good; it is not stored anywhere else',
  },
  language: {
    group: 'Language',
    choose: {
      'en-GB': 'Show the app in English',
      'zh-Hant-TW': 'Show the app in Mandarin, as written in Taiwan',
    },
  },
  build: {
    version: (sha: string, date: string) =>
      date === ''
        ? `Build ${sha}. Each letter of its short hash is coloured by a fixed palette, so a photo of this badge names the build.`
        : `Build ${sha}, built ${date}. Each letter of its short hash is coloured by a fixed palette, so a photo of this badge names the build.`,
  },
  stamps: {
    '1': 'Finger 1',
    '2': 'Finger 2',
    '3': 'Finger 3',
    '4': 'Finger 4',
    T: 'Thumb',
    '↑': 'Up-strum',
    '↓': 'Down-strum',
    P: 'Pull-off',
    H: 'Hammer-on',
    S: 'Slide',
    '𝄆': 'Repeat start',
    '𝄇': 'Repeat end',
    '✓': 'Got it',
    '!': 'Watch out',
  },
  noteValues: {
    auto: 'More hits in each beat as you slow down, never more than about 0.6 s apart',
  },
  metronome: {
    panel: 'Metronome',
    slower: 'Slower',
    faster: 'Faster',
    tempo: 'Tempo',
    subdivision: 'Subdivision',
    tap: 'Tap at least twice',
    quarter: 'Quarter notes',
    eighth: 'Eighth notes',
    triplet: 'Triplets',
    sixteenth: 'Sixteenth notes',
    thirtySecond: 'Thirty-second notes',
    sound: 'What the beat sounds like',
    sounds: {
      click: 'A plain click on every tick',
      drums: 'A drum beat; the note buttons set how busy the hi-hat is',
    },
    gap: 'Play the click for some bars, then leave it silent for some, over and over, so you keep the time yourself; the beats keep moving while it is quiet',
    gapPlay: 'How many bars the click plays',
    gapMute: 'How many bars the click is silent',
    trainerStep: 'How many bpm the speed trainer adds each time',
    trainerEvery: 'How many bars pass between each step',
    trainerUpTo: 'The tempo the speed trainer stops at',
    groove: 'The drum pattern; picking one sets the beats per bar to match',
    grooves: {
      rock: 'Kick on 1 and 3, snare on 2 and 4, in four',
      ballad: 'Sparse: kick on 1, side stick on 2 and 4, in four',
      waltz: 'Kick on 1, snare chips on 2 and 3, in three',
      sixeight: 'Six eighth notes: kick on 1, snare on 4, in six',
      swing: 'A swung ride, hat on 2 and 4, in four; eighths swing and triplets shuffle',
      bossa: 'A lilting kick over a rim clave, in four',
    },
  },
  looper: {
    panel: 'Slow-down looper',
    mark: 'Mark the loop start here, then press again at the end',
    deleteLoop: (name: string) => `Delete loop ${name}`,
  },
  recording: {
    panel: 'Record myself',
    record:
      'Record myself from the microphone, then play it back here, slowed down and looped. It counts in one bar at the metronome’s tempo first, then records with no click. Use headphones if a backing track is playing. Nothing is saved unless you keep it as a track: leaving this piece or reloading discards it.',
    cancelCount: 'Cancel the count-in; nothing is recorded',
    stop: 'Stop recording and open it in the looper',
    yours:
      'This recording lives in this page only. Keep it as a track to save it with the piece; leaving this piece or reloading discards it.',
    keep: 'Save this recording as a track of this piece, so it is still here after you leave',
    discard: 'Throw this recording away',
    loopsNeedTrack: 'Keep this recording as a track to save loops on it',
  },
  session: {
    start:
      'Walk through the suggestions above, a few minutes each. It chimes when time is up, lets a looping pass finish, then waits for you. It carries on while you move between pages; a reload ends it.',
    minutes: 'Minutes to spend on each item. Remembered for next time.',
    rounds:
      'Walk the list twice in the same order, each item for half the minutes (rounded up to a whole minute, at least one), so every item is come back to. Remembered for next time.',
    panel: 'Timed practice session',
    countdown: 'Time left on this item',
    next: 'Open the next item; nothing moves on by itself',
    more: 'Keep going on this item for a little longer',
    end: 'Stop the session and see how it went',
    note: 'One short line for the next time you practise this item. It shows in Practise today and on the piece until you finish the item in a later session. Empty saves nothing.',
    notePlaceholder: 'What to remember next time',
    noteSave: 'Save this line, or clear the note by saving it empty',
    pieceNotes:
      'Lines you left yourself for this piece’s items. Each goes when you next finish that item in a timed session.',
  },
  timer: {
    panel: 'Practice timer',
    note: 'What went well? What next?',
  },
  log: {
    perDay: 'Minutes practised per day',
    day: (day: string, minutes: number) => `${day}: ${String(Math.round(minutes))} min`,
  },
  nav: {
    brand: 'Per chordas ad astra: library',
    stopMetronome: 'Stop metronome',
    support: 'Support Per chordas ad astra on Ko-fi (opens in a new tab)',
    privacy: 'Read the privacy policy (opens in a new tab)',
  },
  tuner: {
    panel: 'Tuner',
    strings: 'Strings',
    drone: (note: string) => `Hold ${note} as a steady tone to tune by ear; tap again to stop it`,
  },
  tools: {
    select: 'Select & move',
    pen: 'Pen',
    highlighter: 'Highlighter',
    eraser: 'Eraser',
    text: 'Text',
    line: 'Line',
    arrow: 'Arrow',
    rect: 'Box',
    ellipse: 'Circle',
    stamp: 'Stamp',
  },
  drawings: {
    toolbar: 'Annotation tools',
    tool: (label: string, key: string) => `${label} (${key})`,
    colour: (colour: string) => `Colour ${colour}`,
    size: (size: string) => `Size ${size}`,
    undo: 'Undo (Ctrl+Z)',
    redo: 'Redo (Ctrl+Shift+Z)',
    delete: 'Delete (Del)',
    stamps: 'Stamps',
    textPlaceholder: 'Type a note… (Ctrl+Enter to finish)',
  },
  zoom: {
    out: 'Zoom out',
    in: 'Zoom in',
  },
  practiceChart: {
    summary: (first: number, last: number) =>
      `Best tempo rose from ${String(first)} to ${String(last)} bpm`,
    point: (day: string, bpm: number) => `${day}: ${String(bpm)} bpm`,
    summaryPercent: (first: number, last: number) =>
      `Best speed rose from ${String(first)}% to ${String(last)}%`,
    pointPercent: (day: string, percent: number) => `${day}: ${String(percent)}%`,
  },
  turnBars: {
    toggle:
      'Turn the page by itself while the metronome runs, on the last beat of the last bar of each page. Set the bars on each page first',
    pageBars: (page: number) => `Bars on page ${String(page)} before the page turns`,
  },
  history: {
    button: (name: string) => `Show how the best of ${name} rose, day by day`,
    panel: (name: string) => `History of ${name}`,
  },
  loop: {
    switch: 'Loop on or off (B); switching it off keeps the loop for later',
  },
  notation: {
    draw: 'Draw on the notation and the falling notes (pauses playback)',
    zoom: 'Zoom the notation (Ctrl+scroll or pinch over it)',
  },
  storage: {
    localOnly: 'Your library is saved in this browser using IndexedDB',
    connectDrive:
      'Your library is saved in this browser right now. Click to sign in with Google Drive and store it in your own Drive folder across devices.',
    reconnectDrive: 'Your Google Drive sign-in expired. Click to reconnect.',
    driveConnected: 'Saved in your Google Drive folder (Per Chordas Ad Astra). Click for options.',
    refreshDrive: 'Reload your library from Google Drive',
    disconnectDrive: 'Sign out of Google Drive and switch back to browser-only storage',
    copyFailed: (copied: number, total: number, reason: string) =>
      `Copied ${String(copied)} of ${String(total)} pieces from this browser to Google Drive before it stopped: ${reason}. Sign in again to carry on where it stopped.`,
    signInFailed: (reason: string) =>
      `Google Drive sign-in did not finish (${reason}). Click Sign in with Google Drive to try again.`,
  },
  libraryZip: {
    download:
      'Download a zip of your library: every piece, with your own log, best speeds and place',
    import: 'Choose a library zip to copy its pieces here',
    importStopped: (copied: number, total: number, reason: string) =>
      `imported ${String(copied)} of ${String(total)} pieces before it stopped (${reason}); import the same zip again to carry on`,
    notALibrary: (detail: string) => `that file is not a library zip: ${detail}`,
  },
} as const;

export const names = {
  app: { first: 'per chordas', second: 'ad astra' },
  languages: { 'en-GB': 'English', 'zh-Hant-TW': '中文' },
  libraryFile: 'per-chordas-ad-astra-library.zip',
  pianoCredit: 'Piano sound: Salamander Grand Piano by Alexander Holm,',
  pianoLicence: 'CC BY 3.0',
} as const;

export const units = {
  turnBars: {
    bars: 'bars',
  },
  session: {
    nameIn: (name: string, piece: string) => `‘${name}’ in ${piece}`,
  },
  today: {
    best: (percent: number) => `best ${String(percent)}%`,
    noBest: 'no best speed yet',
    noBestTempo: (target: number) => `no best tempo yet, aiming for ${String(target)} bpm`,
    lastTried: (ago: string) => `last tried ${ago}`,
    lastPractised: (ago: string) => `last practised ${ago}`,
    notPractised: 'not practised yet',
    bpm: (best: number, target: number) => `best ${String(best)} of ${String(target)} bpm`,
  },
  seconds: (n: number) => `${String(n)} s`,
  loopName: (n: number) => `Loop ${String(n)}`,
  bestRight: (percent: number) => `Right ${String(percent)}%`,
  bestLeft: (percent: number) => `Left ${String(percent)}%`,
  bestBoth: (percent: number) => `Both ${String(percent)}%`,
  rushMs: (ms: number) => `rush ${String(ms)} ms`,
  dragMs: (ms: number) => `drag ${String(ms)} ms`,
  onBeat: 'on the beat',
  noteInBar: (note: string, bar: number) => `${note} in bar ${String(bar)}`,
  chordWith: (note: string) => `the chord with ${note}`,
  loopBars: (from: number, to: number) => `bars ${String(from)}–${String(to)}`,
  loopBeats: (fromBar: number, fromBeat: number, toBar: number, toBeat: number) =>
    `bar ${String(fromBar)} beat ${String(fromBeat)} – bar ${String(toBar)} beat ${String(toBeat)}`,
  times: (passes: number) => `×${String(passes)}`,
  loopedTimes: (label: string, passes: number) => `${label} ×${String(passes)}`,
  growBars: (n: number) => (n === 1 ? 'bar' : 'bars'),
  growBeats: (n: number) => (n === 1 ? 'beat' : 'beats'),
  ago: {
    justNow: 'just now',
    minutes: (n: number) => `${String(n)} min ago`,
    hours: (n: number) => `${String(n)} h ago`,
    yesterday: 'yesterday',
    days: (n: number) => `${String(n)} days ago`,
    weeks: (n: number) => `${String(n)} weeks ago`,
    months: (n: number) => `${String(n)} months ago`,
    years: (n: number) => `${String(n)} years ago`,
  },
  writtenIn: 'written in',
  now: 'now',
  writtenKey: 'written key',
  semitone: 'semitone',
  semitones: 'semitones',
  moreWarnings: (count: number) => ` (+${String(count)})`,
  settingsOutOfRange: (why: string) => `these settings are out of range (${why})`,
  bpm: 'bpm',
  plusBpm: '+bpm',
  everyBars: 'every bars',
  upTo: 'up to',
  atLeast: 'at least',
  inARow: 'in a row',
  passesEach: 'passes each',
  barsOn: 'bars on',
  barsOff: 'bars off',
  autoWhy: {
    noPianoStaves: 'this file has no piano staves',
    pianoStaves: 'this file has its own piano staves',
    guitar: 'you play it on guitar',
    guitarPart: 'a part is named guitar',
    noGuitarPart: 'no part is named guitar',
  },
  by: 'by',
  percent: '%',
  nextPass: (percent: number) => `→ ${String(percent)}%`,
  rhythmPop: {
    perfect: 'Perfect',
    early: 'Early',
    late: 'Late',
    missed: 'Miss',
    wrong: 'Wrong',
  },
  source: {
    ratings: (n: number) => (n === 1 ? '1 rating' : `${compactCount(n)} ratings`),
    views: (n: number) => (n === 1 ? '1 view' : `${compactCount(n)} views`),
    noted: (date: string) => `noted ${date}`,
    day: formatNotedOn,
  },
  message: (text: string) => text,
  practiceNote: (note: string) => note,
  itemLabel: (label: string) => label,
  partName: (name: string) => name,
  comma: ', ',
  keyName: (tonic: string, minor: boolean) => `${tonic} ${minor ? 'minor' : 'major'}`,
  minutes: (minutes: number) => `${String(minutes)} min`,
  hours: (hours: number, minutes: number) =>
    minutes === 0 ? `${String(hours)} h` : `${String(hours)} h ${String(minutes)} min`,
  newSetlistName: 'Warm-ups',
  bookmarkName: (page: number) => `Page ${String(page)}`,
} as const;
