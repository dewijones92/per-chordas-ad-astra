import { TrackRef } from '@pcaa/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Looper } from '../src/looper/Looper.tsx';
import { strings } from '../src/strings.ts';

vi.mock('../src/api/client.ts', () => ({
  api: {
    getLoops: vi.fn(() => Promise.resolve({ tracks: {} })),
    putLoop: vi.fn(),
    deleteLoop: vi.fn(),
    uploadTrack: vi.fn(),
  },
  useFileUrl: (_pieceId: string | null, file: string | null) =>
    file ? `/api/pieces/jam/files/${file}` : null,
}));

vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({ settings: { bpm: 80, beatsPerBar: 4 }, playCountIn: vi.fn() }),
}));

const track = TrackRef.parse({ file: 'backing.wav', name: 'Backing' });

function stubDecoding(decode: () => Promise<unknown>, ok = true) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        ok,
        status: ok ? 200 : 404,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
      }),
    ),
  );
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      decodeAudioData = decode;
    },
  );
}

const mount = () =>
  render(<Looper pieceId="jam" tracks={[track]} onTrackAdded={() => undefined} />);

describe('a looper track that cannot be used says so', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows a failed decode as a red message and stops saying the waveform is loading', async () => {
    stubDecoding(() => Promise.reject(new Error('Unable to decode audio data')));
    mount();

    const problem = await screen.findByTestId('looper-track-error');
    expect(problem).toHaveTextContent('❌');
    expect(problem).toHaveTextContent('Unable to decode audio data');
    expect(screen.queryByText(strings.looper.loadingWaveform)).toBeNull();
  });

  it('shows a track the server could not send, not as a decode error alone', async () => {
    stubDecoding(() => Promise.reject(new Error('never reached')), false);
    mount();

    const problem = await screen.findByTestId('looper-track-error');
    expect(problem).toHaveTextContent('❌');
    expect(problem).toHaveTextContent('404');
    expect(screen.queryByText(strings.looper.loadingWaveform)).toBeNull();
  });

  it('shows an error from the audio element itself', async () => {
    stubDecoding(() =>
      Promise.resolve({ duration: 4, getChannelData: () => new Float32Array(100) }),
    );
    mount();
    await waitFor(() => {
      expect(screen.queryByText(strings.looper.loadingWaveform)).toBeNull();
    });
    expect(screen.queryByTestId('looper-track-error')).toBeNull();

    fireEvent.error(screen.getByTestId('looper-audio'));

    expect(await screen.findByTestId('looper-track-error')).toHaveTextContent('❌');
  });

  it('shows a play the browser refused, and clears it when a play works', async () => {
    stubDecoding(() =>
      Promise.resolve({ duration: 4, getChannelData: () => new Float32Array(100) }),
    );
    const refused = Promise.reject(new DOMException('Playback was not allowed', 'NotAllowedError'));
    refused.catch(() => undefined);
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockReturnValueOnce(refused);
    mount();
    await waitFor(() => {
      expect(screen.queryByText(strings.looper.loadingWaveform)).toBeNull();
    });

    fireEvent.click(screen.getByTestId('looper-play'));
    const problem = await screen.findByTestId('looper-track-error');
    expect(problem).toHaveTextContent('❌');
    expect(problem).toHaveTextContent('Playback was not allowed');

    play.mockReturnValueOnce(Promise.resolve());
    fireEvent.click(screen.getByTestId('looper-play'));
    await waitFor(() => {
      expect(screen.queryByTestId('looper-track-error')).toBeNull();
    });
  });

  it('says nothing when the track loads and plays', async () => {
    stubDecoding(() =>
      Promise.resolve({ duration: 4, getChannelData: () => new Float32Array(100) }),
    );
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockReturnValue(Promise.resolve());
    mount();
    await waitFor(() => {
      expect(screen.queryByText(strings.looper.loadingWaveform)).toBeNull();
    });
    fireEvent.click(screen.getByTestId('looper-play'));
    await Promise.resolve();
    expect(screen.queryByTestId('looper-track-error')).toBeNull();
  });
});
