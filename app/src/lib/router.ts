import { useEffect, useState } from 'react';

export type Route = { screen: 'ideas' | 'film' | 'config' } | { screen: 'idea'; id: string; part?: string; video?: string };

function parse(): Route {
  const h = (location.hash || '#ideas').slice(1);
  // #idea-<id>, #idea-<id>/<video id> to open on one of its videos, or #idea-<id>/<video id>/rounds to open on a part of
  // the page (the link Slack carries for a skit round). The old #idea-<id>/rounds still opens the rounds.
  if (h.startsWith('idea-')) {
    const [id, a, b] = h.slice(5).split('/').map(decodeURIComponent);
    const part = a === 'rounds' ? a : b;
    const video = a && a !== 'rounds' ? a : undefined;
    return { screen: 'idea', id, ...(video ? { video } : {}), ...(part ? { part } : {}) };
  }
  // Plan week is gone (D63): its old address opens Ideas.
  return { screen: (['ideas', 'film', 'config'] as const).find(s => s === h) || 'ideas' };
}

export function useRoute() {
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export const go = (h: string) => { location.hash = h; };
export const currentScreen = () => parse().screen;
