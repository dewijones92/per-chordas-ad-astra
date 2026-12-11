import { expect, it } from 'vitest';
import {
  layerLoadDecision,
  layersStillToLoad,
  middleLayerName,
} from '../src/music/layer-loading.ts';
import { SampleManifest } from '../src/music/samples.ts';

const manifestOf = (layers: string[]) =>
  SampleManifest.parse({
    name: 'x',
    author: 'y',
    licence: 'z',
    pitches: [60, 63],
    layers: layers.map((name, index) => ({ name, velocity: 40 + index * 30 })),
    file: '{pitch}-{layer}.ogg',
  });

const nothingLoaded = () => false;

it('takes the middle layer first, the upper one of two', () => {
  expect(middleLayerName(manifestOf(['p', 'mf', 'f']))).toBe('mf');
  expect(middleLayerName(manifestOf(['p', 'f']))).toBe('f');
  expect(middleLayerName(manifestOf(['only']))).toBe('only');
});

it('leaves every layer but the middle one to load, in the manifest order', () => {
  expect(layersStillToLoad(manifestOf(['p', 'mf', 'f']), nothingLoaded)).toEqual(['p', 'f']);
  expect(layersStillToLoad(manifestOf(['only']), nothingLoaded)).toEqual([]);
});

it('counts a layer as still to load until every one of its pitches is in', () => {
  const manifest = manifestOf(['p', 'mf', 'f']);
  expect(layersStillToLoad(manifest, (file) => file !== '63-p.ogg')).toEqual(['p']);
  expect(layersStillToLoad(manifest, () => true)).toEqual([]);
});

it('has nothing to decide when no layer is left', () => {
  expect(layerLoadDecision(0, false)).toBe('none');
  expect(layerLoadDecision(0, true)).toBe('none');
});

it('waits while the music is playing or starting and starts when it is not', () => {
  expect(layerLoadDecision(2, true)).toBe('wait');
  expect(layerLoadDecision(2, false)).toBe('start');
});
