import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('BuildBadge', () => {
  it('shows the local build label when no commit was injected', async () => {
    const { BuildBadge } = await import('../src/sync/BuildBadge.tsx');
    render(<BuildBadge />);
    expect(screen.getByTestId('build-badge').textContent).toContain('Local build');
  });

  it('renders each hash character as a chip in its palette colour', async () => {
    const injectedSha = `afc7810${'0'.repeat(33)}`;
    vi.stubEnv('VITE_COMMIT_SHA', injectedSha);
    vi.resetModules();
    const { BuildBadge } = await import('../src/sync/BuildBadge.tsx');
    render(<BuildBadge />);
    const badge = screen.getByTestId('build-badge');
    expect(badge.getAttribute('title')).toContain(injectedSha);
    const chips = badge.querySelectorAll('.build-chip');
    expect(chips).toHaveLength(7);
    expect([...chips].map((chip) => chip.textContent)).toEqual(['a', 'f', 'c', '7', '8', '1', '0']);
    expect((chips[0] as HTMLElement).style.backgroundColor).toBe('rgb(145, 30, 180)');
    expect((chips[0] as HTMLElement).style.color).toBe('rgb(255, 255, 255)');
    expect((chips[6] as HTMLElement).style.backgroundColor).toBe('rgb(0, 0, 0)');
  });
});
