import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installWay, listenForInstall } from '../src/pwa/install-app.ts';
import { InstallApp } from '../src/pwa/InstallApp.tsx';
import { announceNewVersion, newerBuild } from '../src/pwa/new-version.ts';
import { NewVersion } from '../src/pwa/NewVersion.tsx';
import { registerWorker } from '../src/pwa/register.ts';
import { strings } from '../src/strings.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15';

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('installing the app', () => {
  const plain = { standalone: false, prompt: false, userAgent: 'Firefox', touchPoints: 0 };

  it('knows how each device does it, and offers nothing where it cannot or already is', () => {
    expect(installWay(plain)).toBe('none');
    expect(installWay({ ...plain, prompt: true })).toBe('prompt');
    expect(installWay({ ...plain, userAgent: IPHONE })).toBe('ios');
    expect(installWay({ ...plain, userAgent: MAC, touchPoints: 5 })).toBe('ios');
    expect(installWay({ ...plain, userAgent: MAC })).toBe('none');
    expect(installWay({ ...plain, userAgent: IPHONE, standalone: true })).toBe('installed');
  });

  it('shows a button once the browser offers, asks once, and goes when it is installed', () => {
    listenForInstall();
    render(<InstallApp />);
    expect(screen.queryByTestId('install-app')).toBeNull();
    const offer = () => {
      const prompt = vi.fn(() => Promise.resolve({ outcome: 'dismissed' }));
      const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt,
      });
      act(() => {
        window.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
      return prompt;
    };
    const prompt = offer();
    fireEvent.click(screen.getByText(strings.pwa.install));
    expect(prompt).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('install-app')).toBeNull();
    offer();
    expect(screen.getByTestId('install-app')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    expect(screen.queryByTestId('install-app')).toBeNull();
  });
});

describe('a new version', () => {
  it('is a build whose main file is not the one that runs', () => {
    const running = 'https://music.test/assets/index-old.js';
    expect(newerBuild({ kind: 'build-ready', entry: 'assets/index-new.js' }, running)).toBe(true);
    expect(newerBuild({ kind: 'build-ready', entry: 'assets/index-old.js' }, running)).toBe(false);
    expect(newerBuild({ kind: 'other', entry: 'assets/index-new.js' }, running)).toBe(false);
    expect(newerBuild(null, running)).toBe(false);
    expect(newerBuild('build-ready', running)).toBe(false);
  });

  it('is told once it is ready, and waits for the person to reload or to put it off', () => {
    render(<NewVersion />);
    expect(screen.queryByTestId('new-version')).toBeNull();
    act(() => {
      announceNewVersion();
      announceNewVersion();
    });
    expect(screen.getByRole('status')).toHaveTextContent(strings.pwa.newVersion);
    expect(screen.getByTestId('new-version-reload')).toHaveTextContent(strings.pwa.reload);
    fireEvent.click(screen.getByTestId('new-version-later'));
    expect(screen.queryByTestId('new-version')).toBeNull();
  });

  it('is not looked for outside a real build', () => {
    expect(() => {
      registerWorker();
    }).not.toThrow();
  });
});
