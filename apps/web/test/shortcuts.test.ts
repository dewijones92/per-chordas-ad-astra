import { describe, expect, it } from 'vitest';
import { TOOL_KEYS } from '../src/annotate/tools.ts';
import { computerKeyPitch, octaveShiftOf } from '../src/music/computer-keys.ts';
import { fingerKeyOf, ownsKey, shortcutOf } from '../src/ui/shortcuts.ts';

function press(key: string, target: EventTarget | null, mods: KeyboardEventInit = {}) {
  const e = new KeyboardEvent('keydown', { key, ...mods });
  Object.defineProperty(e, 'target', { value: target });
  return e;
}

function input(type: string): HTMLInputElement {
  const el = document.createElement('input');
  el.type = type;
  return el;
}

describe('which keys a focused control keeps', () => {
  it('lets Space through a tick box, a button, a slider and a select', () => {
    for (const el of [
      input('checkbox'),
      input('radio'),
      document.createElement('button'),
      input('range'),
      document.createElement('select'),
    ]) {
      expect(ownsKey(el, ' ')).toBe(false);
      expect(shortcutOf(press(' ', el))).toBe('playPause');
    }
  });

  it('keeps every key in a text box and a text area', () => {
    for (const el of [input('text'), input('search'), document.createElement('textarea')]) {
      for (const key of [' ', 'k', 'm', 'ArrowLeft', '['])
        expect(shortcutOf(press(key, el))).toBeNull();
    }
  });

  it('keeps every key but Space in a number box, where a space cannot be typed', () => {
    const box = input('number');
    expect(shortcutOf(press(' ', box))).toBe('playPause');
    for (const key of ['k', 'm', 'ArrowLeft', '[', '-', '.'])
      expect(shortcutOf(press(key, box))).toBeNull();
  });

  it('keeps the arrows on a slider and the letters on a select, where they already do something', () => {
    expect(shortcutOf(press('ArrowRight', input('range')))).toBeNull();
    expect(shortcutOf(press('PageDown', input('range')))).toBeNull();
    expect(shortcutOf(press('m', document.createElement('select')))).toBeNull();
    expect(shortcutOf(press('ArrowRight', input('checkbox')))).toBe('nextPage');
  });
});

describe('the shortcut table', () => {
  it('maps each key to one action', () => {
    const body = document.body;
    expect(shortcutOf(press(' ', body))).toBe('playPause');
    expect(shortcutOf(press('k', body))).toBe('playPause');
    expect(shortcutOf(press('K', body))).toBe('playPause');
    expect(shortcutOf(press('m', body))).toBe('metronome');
    expect(shortcutOf(press('[', body))).toBe('slower');
    expect(shortcutOf(press(']', body))).toBe('faster');
    expect(shortcutOf(press(',', body))).toBe('previousBar');
    expect(shortcutOf(press('.', body))).toBe('nextBar');
    expect(shortcutOf(press('ArrowLeft', body))).toBe('previousPage');
    expect(shortcutOf(press('PageUp', body))).toBe('previousPage');
    expect(shortcutOf(press('ArrowRight', body))).toBe('nextPage');
    expect(shortcutOf(press('+', body))).toBe('tempoUp');
    expect(shortcutOf(press('=', body))).toBe('tempoUp');
    expect(shortcutOf(press('-', body))).toBe('tempoDown');
    expect(shortcutOf(press('i', body))).toBe('loopFromHere');
    expect(shortcutOf(press('I', body))).toBe('loopFromHere');
    expect(shortcutOf(press('n', body))).toBe('loopToHere');
    expect(shortcutOf(press('b', body))).toBe('toggleLoop');
    expect(shortcutOf(press('c', body))).toBe('toggleCompact');
    expect(shortcutOf(press('x', body))).toBeNull();
  });

  it('maps Q to recording a take, in either case, and nowhere a text box keeps it', () => {
    expect(shortcutOf(press('q', document.body))).toBe('recordTake');
    expect(shortcutOf(press('Q', document.body))).toBe('recordTake');
    expect(shortcutOf(press('q', input('text')))).toBeNull();
    expect(shortcutOf(press('q', document.createElement('select')))).toBeNull();
    expect(shortcutOf(press('q', document.body, { ctrlKey: true }))).toBeNull();
  });

  it('keeps Q off the piano letters and off every drawing tool key', () => {
    expect(Object.keys(TOOL_KEYS)).not.toContain('q');
    expect(Object.keys(TOOL_KEYS)).not.toContain('Q');
    expect(computerKeyPitch('KeyQ', 60)).toBeNull();
    expect(octaveShiftOf('KeyQ')).toBeNull();
  });

  it('maps the semicolon to marking a self-check pass wrong, and nowhere a text box keeps it', () => {
    expect(shortcutOf(press(';', document.body))).toBe('selfCheckWrong');
    expect(shortcutOf(press(';', input('text')))).toBeNull();
    expect(shortcutOf(press(';', document.createElement('select')))).toBeNull();
    expect(shortcutOf(press(';', document.body, { ctrlKey: true }))).toBeNull();
  });

  it('keeps the semicolon off the piano letters, the drawing tools and the finger keys', () => {
    expect(Object.keys(TOOL_KEYS)).not.toContain(';');
    expect(computerKeyPitch('Semicolon', 60)).toBeNull();
    expect(octaveShiftOf('Semicolon')).toBeNull();
    expect(fingerKeyOf(press(';', document.body))).toBeNull();
  });

  it('maps the backslash to distraction-free and Escape to leaving it, unless a box is being typed in', () => {
    expect(shortcutOf(press('\\', document.body))).toBe('distractionFree');
    expect(shortcutOf(press('Escape', document.body))).toBe('leaveDistractionFree');
    for (const key of ['\\', 'Escape']) {
      expect(shortcutOf(press(key, input('text')))).toBeNull();
      expect(shortcutOf(press(key, input('number')))).toBeNull();
      expect(shortcutOf(press(key, document.createElement('select')))).toBeNull();
      expect(shortcutOf(press(key, document.body, { ctrlKey: true }))).toBeNull();
    }
  });

  it('keeps the backslash off the piano letters, the drawing tools and the finger keys', () => {
    expect(Object.keys(TOOL_KEYS)).not.toContain('\\');
    for (const code of ['Backslash', 'IntlBackslash']) {
      expect(computerKeyPitch(code, 60)).toBeNull();
      expect(octaveShiftOf(code)).toBeNull();
    }
    expect(fingerKeyOf(press('\\', document.body))).toBeNull();
  });

  it('never clashes with any drawing tool key', () => {
    for (const key of Object.keys(TOOL_KEYS)) {
      expect(shortcutOf(press(key, document.body))).toBeNull();
    }
  });

  it('leaves Ctrl, Cmd and Alt combinations to the browser', () => {
    expect(shortcutOf(press(' ', document.body, { ctrlKey: true }))).toBeNull();
    expect(shortcutOf(press('m', document.body, { metaKey: true }))).toBeNull();
    expect(shortcutOf(press('k', document.body, { altKey: true }))).toBeNull();
  });
});

describe('fingerKeyOf', () => {
  it('maps 1-5 to fingers, 0/Backspace/Delete to clear, and Enter/Escape to done', () => {
    const body = document.body;
    expect(fingerKeyOf(press('1', body))).toBe('1');
    expect(fingerKeyOf(press('5', body))).toBe('5');
    expect(fingerKeyOf(press('0', body))).toBe('clear');
    expect(fingerKeyOf(press('Backspace', body))).toBe('clear');
    expect(fingerKeyOf(press('Delete', body))).toBe('clear');
    expect(fingerKeyOf(press('Enter', body))).toBe('done');
    expect(fingerKeyOf(press('Escape', body))).toBe('done');
    expect(fingerKeyOf(press('Enter', document.createElement('button')))).toBe('done');
    expect(fingerKeyOf(press('Enter', input('text')))).toBeNull();
    expect(fingerKeyOf(press('Enter', input('number')))).toBeNull();
    expect(fingerKeyOf(press('Enter', body, { ctrlKey: true }))).toBeNull();
  });
});
