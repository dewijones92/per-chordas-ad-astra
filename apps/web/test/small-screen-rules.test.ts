import { AUDIO_ACCEPT, MUSIC_ACCEPT, SCORE_ACCEPT } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { shownView, viewToKeep } from '../src/piece/piece-view.ts';
import { zoomPlace } from '../src/score/use-remembered-zoom.ts';
import { acceptFor } from '../src/ui/accept.ts';

describe('the view of a piece', () => {
  it('is Notes on a phone where Both was kept, and as kept everywhere else', () => {
    expect(shownView('split', 'phone')).toBe('notes');
    expect(shownView('score', 'phone')).toBe('score');
    expect(shownView('split', 'tablet')).toBe('split');
    expect(shownView('split', 'desktop')).toBe('split');
  });

  it('chosen on a phone never takes the place of Both, which a phone cannot show', () => {
    expect(viewToKeep('notes', 'split', 'phone')).toBe('split');
    expect(viewToKeep('score', null, 'phone')).toBe('split');
    expect(viewToKeep('score', 'notes', 'phone')).toBe('score');
    expect(viewToKeep('split', 'notes', 'phone')).toBe('split');
    expect(viewToKeep('notes', 'split', 'tablet')).toBe('notes');
    expect(viewToKeep('notes', 'split', 'desktop')).toBe('notes');
  });
});

describe('the zoom', () => {
  it('is kept apart for each kind of screen, and the laptop keeps the place it had', () => {
    expect(zoomPlace('a/a.pdf', 'desktop')).toBe('a/a.pdf');
    expect(zoomPlace('a/a.pdf', 'tablet')).toBe('a/a.pdf@tablet');
    expect(zoomPlace('a/a.pdf', 'phone')).toBe('a/a.pdf@phone');
  });
});

describe('picking a file', () => {
  it('lets a phone pick any file for music, because it greys out endings it does not know', () => {
    expect(acceptFor('music', true)).toBeUndefined();
    expect(acceptFor('music', false)).toBe(MUSIC_ACCEPT);
    expect(acceptFor('score', true)).toBe(SCORE_ACCEPT);
    expect(acceptFor('audio', true)).toBe(AUDIO_ACCEPT);
  });
});
