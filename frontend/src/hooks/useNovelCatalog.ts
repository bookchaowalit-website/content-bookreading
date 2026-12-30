import { useEffect, useState } from 'react';
import { novelApi } from '@/lib/api';
import { FEATURED_NOVELS, fromStored, type FeaturedNovel } from '@/lib/novels';

/** Every novel a reader can open: the featured ones and those stored in the database. */
export function useNovelCatalog(): FeaturedNovel[] {
  const [novels, setNovels] = useState<FeaturedNovel[]>(FEATURED_NOVELS);

  useEffect(() => {
    let stale = false;
    novelApi
      .listNovels(100)
      .then(({ novels: stored }) => {
        if (stale) return;
        const featured = new Set(FEATURED_NOVELS.map(n => n.id));
        setNovels([...FEATURED_NOVELS, ...(stored || []).filter(n => !featured.has(n.id)).map(fromStored)]);
      })
      .catch(() => {}); // The featured novels are still there
    return () => {
      stale = true;
    };
  }, []);

  return novels;
}
