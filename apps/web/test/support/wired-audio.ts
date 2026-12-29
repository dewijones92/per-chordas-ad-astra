import { vi } from 'vitest';

interface Wire {
  to: WiredNode;
  input: number;
}

interface WiredNode {
  kind: string;
  gain: { value: number };
  wires: Wire[];
}

interface WiredAudio {
  ctx: BaseAudioContext;
  sidesOf: (node: AudioNode) => [left: number, right: number];
  connected: () => number;
}

export function wiredAudio(): WiredAudio {
  const nodes: WiredNode[] = [];
  const make = (kind: string) => {
    const node = {
      kind,
      gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      playbackRate: { value: 1 },
      wires: [] as Wire[],
      connect: (to: WiredNode, _output = 0, input = 0): void => {
        node.wires.push({ to, input });
      },
      disconnect: (): void => {
        node.wires = [];
      },
      start: vi.fn(),
      stop: vi.fn(),
    };
    nodes.push(node);
    return node;
  };
  const sides = (node: WiredNode): [left: number, right: number] => {
    const heard: [left: number, right: number] = [0, 0];
    for (const { to, input } of node.wires) {
      const [left, right] =
        to.kind === 'merger' ? [input === 0 ? 1 : 0, input === 1 ? 1 : 0] : sides(to);
      heard[0] += left * node.gain.value;
      heard[1] += right * node.gain.value;
    }
    return heard;
  };
  const ctx = {
    sampleRate: 44_100,
    createGain: () => make('gain'),
    createConvolver: () => make('convolver'),
    createChannelMerger: () => make('merger'),
    createBufferSource: () => make('source'),
  };
  return {
    ctx: ctx as unknown as BaseAudioContext,
    sidesOf: (node) => sides(node as unknown as WiredNode),
    connected: () => nodes.filter((node) => node.wires.length > 0 && node.kind !== 'source').length,
  };
}
