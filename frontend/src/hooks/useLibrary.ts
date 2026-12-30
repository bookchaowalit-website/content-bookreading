import { useState, useEffect, useCallback } from 'react';
import { libraryApi, type LibraryNovel } from '@/lib/api';
import { uploadOldLibrary } from '@/lib/oldLibrary';

/** The signed-in reader's library, the same on every device. */
export function useLibrary() {
  const [novels, setNovels] = useState<LibraryNovel[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const refetch = useCallback(async () => {
    setLoading(true);
    try {
      await uploadOldLibrary().catch(err => console.error('Failed to bring over the old library:', err));
      setNovels(await libraryApi.list());
      setFailed(false);
    } catch (err) {
      console.error('Failed to load the library:', err);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refetch();
  }, [refetch]);

  /** Throws when the server did not remove it. */
  const remove = async (novelId: string) => {
    await libraryApi.remove(novelId);
    setNovels(prev => prev.filter(n => n.novel_id !== novelId));
  };

  return { novels, loading, failed, refetch, remove };
}
