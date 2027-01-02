import { useEffect, useState } from 'react';

export function useMediaQuery(query: string): boolean {
  const get = (): boolean => {
    try { return window.matchMedia(query).matches; } catch { return false; }
  };
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    let media: MediaQueryList;
    try { media = window.matchMedia(query); } catch { return undefined; }
    const listener = (): void => setMatches(media.matches);
    listener();
    media.addEventListener?.('change', listener);
    return () => media.removeEventListener?.('change', listener);
  }, [query]);
  return matches;
}
