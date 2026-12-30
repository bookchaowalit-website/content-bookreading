import { useEffect, useState } from 'react';
import { novelApi, type Novel } from '@/lib/api';
import { FEATURED_NOVELS, fromStored, type FeaturedNovel } from '@/lib/novels';

async function everyStoredNovel(): Promise<Novel[]> {
  const all: Novel[] = [];
  for (;;) {
    const page = await novelApi.listNovels(100, all.length).catch(() => null);
    if (!page) return all; // Show what did arrive
    const { novels, total } = page;
    all.push(...(novels || []));
    if (!novels?.length || all.length >= total) return all;
  }
}

/** Every novel a reader can open: the featured ones and those stored in the database. */
export function useNovelCatalog(): FeaturedNovel[] {
  const [novels, setNovels] = useState<FeaturedNovel[]>(FEATURED_NOVELS);

  useEffect(() => {
    let stale = false;
    everyStoredNovel()
      .then(stored => {
        if (stale) return;
        const featured = new Set(FEATURED_NOVELS.map(n => n.id));
        setNovels([...FEATURED_NOVELS, ...stored.filter(n => !featured.has(n.id)).map(fromStored)]);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, []);

  return novels;
}
