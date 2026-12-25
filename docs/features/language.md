---
title: English and Taiwanese Mandarin
status: shipped
updated: 2026-12-25
---

# English and Taiwanese Mandarin

Dewi, 25 Dec 2026: _"I want a language option within the piano app … obvious … like, Great Britain flag and Taiwan, for
Mandarin."_ How it is built and why: [ADR 0058](../adr/0058-english-and-taiwanese-mandarin.md).

- Two joined buttons in the header, right after the logo, on every page of both builds: the British flag with `English` and the
  Taiwanese flag with `中文`. The one that is on is sun-yellow. They hide only when the whole header does (fewer controls,
  distraction-free).
- A press changes every word at once, without a reload. The score, the page you are on, drawings, half-typed notes, music,
  metronome, recording and practice timer carry on.
- The choice is yours, not the browser's: it is kept with your place ([resume.md](resume.md)), follows you to your other devices
  and does not change the other person's.
- Dates, times and big numbers follow the language. The order of the library does not.
- Errors and warnings are translated too, including those from the server and from reading a music file. One nobody
  translated shows in English.
- What you typed stays as you typed it. So do names the app suggested and you accepted, such as a hard bit's `bars 5–8`.

## What stays in English

The privacy page, Google's sign-in window, the browser's own buttons in a dialog, technical errors (git, network codes), licence names, and
the files and commit messages in the data repo.

## Words

One word per thing. When a better one turns up, change it everywhere in `apps/web/src/strings/zh-hant-tw.ts` and
`zh-hant-tw-messages.ts`.

- Places: library 曲庫, piece 曲目, setlist 曲目單, score 樂譜, bookmark 書籤, practice log 練習紀錄, tools 工具
- Practice: hard bit 困難片段, hard spot 困難點, target tempo 目標速度, take 演奏錄音, clean pass 過關 (a pass
  counts from 90% right, so never "no mistakes"), cold try 暖身前, shuffle 隨機輪流, tempo ladder 速度階梯, warm-up 暖身, trouble spots 易錯處, history 進步紀錄
- Play-along 跟彈: wait for me 等我彈, rhythm mode 節奏模式, self-check 自我檢查, falling notes 下落音符, count-in 預備拍,
  gap click 靜音小節, loop 循環, ribbon 彩帶
- Music: bar 小節, beat 拍, key 調, transpose 移調, semitone 半音, capo 移調夾, fretboard 指板, fingering 指法, notation 五線譜,
  repeat 反覆, chord 和弦, sustain pedal 延音踏板
- Tools: metronome 節拍器, tuner 調音器, looper 慢速循環播放, backing track 伴奏音軌, practice timer 練習計時器
- Drawing: drawings 畫記 (notes you type are 筆記, notes you play are 音符)

## Tests

`apps/web/test/strings.test.ts` (both sets of words), `messages.test.ts` (nothing left in English), `language-switch.test.tsx`,
`language-pull.test.ts`, `e2e/language.spec.ts` (with pictures in `evidence/`) and a step in `e2e/static-mode.spec.ts`. See
[the test map](../tests/_index.md).
