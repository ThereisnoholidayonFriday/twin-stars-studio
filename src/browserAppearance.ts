import type { View } from './types';

export type BrowserAppearance = 'light' | 'dark';
// Desktop uses the approved interface; browser previews remain explicitly opt-in.
export const browserRedesignEnabled = typeof window !== 'undefined'
  && (!!window.studioDesktop || new URLSearchParams(window.location.search).get('ui') === 'ios');
export function browserAppearanceFor(view?: View, mode?: 'canvas' | 'workbench'): BrowserAppearance {
  // Settings keep the originating workspace appearance; library and home stay light.
  return view === 'canvas' || ((view === 'settings' || view === 'skills') && mode === 'canvas') ? 'dark' : 'light';
}

export function applyBrowserAppearance(view?: View, mode?: 'canvas' | 'workbench') {
  if (!browserRedesignEnabled) return;
  document.documentElement.dataset.browserUi = 'ios';
  document.body.dataset.browserUi = 'ios';
  document.documentElement.dataset.appearance = browserAppearanceFor(view, mode);
}

export function initializeBrowserAppearance() { applyBrowserAppearance(); }
