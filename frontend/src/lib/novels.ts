import { novelApi, type Novel } from '@/lib/api';

// Featured novels configuration - Chinese and Korean sources
export interface FeaturedNovel {
  id: string;
  title: string;
  titleTh: string;
  titleZh: string;
  author: string;
  authorTh: string;
  description: string;
  descriptionTh: string;
  coverUrl: string;
  sourceUrl: string;
  chapterListUrl: string;
  totalChapters: number;
  category: string;
  status: 'ongoing' | 'completed';
  lastUpdate: string;
  sourceType?: 'chinese' | 'korean'; // NEW: distinguish source type
}

export const FEATURED_NOVELS: FeaturedNovel[] = [
  // Chinese Novels
  {
    id: 'against-the-gods',
    title: 'Against the Gods',
    titleTh: 'อสูรพลิกฟ้า',
    titleZh: '逆天邪神',
    author: 'Mars Gravity',
    authorTh: '火星引力',
    description: 'Carrying the blood of the Evil God, cultivating the power to defy the heavens, one Evil God shall rule the world!',
    descriptionTh: '天毒之珠，承邪神之血，修逆天之力，一代邪神，君临天下！',
    coverUrl: 'https://www.piaotia.com/files/article/image/6/6760/6760s.jpg',
    sourceUrl: 'https://www.piaotia.com/bookinfo/6/6760.html',
    chapterListUrl: 'https://www.piaotia.com/html/6/6760/',
    totalChapters: 2175,
    category: '玄幻魔法',
    status: 'ongoing',
    lastUpdate: '2024-12-27',
    sourceType: 'chinese',
  },
  // A novel belongs here only with the address of its own chapter list: a site's front page cannot be read.
  // Add more novels here as needed
];

// Korean novel sources reference
export const KOREAN_SOURCES = [
  {
    id: 'munpia',
    name: '문피아 (Munpia)',
    nameTh: 'มุนเปีย - แพลตฟอร์มเว็บนิยายเกาหลีที่ใหญ่ที่สุด',
    urlPattern: 'https://www.munpia.com/...',
    description: 'Largest Korean web novel platform - Action, Fantasy, Romance',
  },
  {
    id: 'ridibooks',
    name: '리디북스 (Ridibooks)',
    nameTh: 'รีดิบุ๊คส์ - แพลตฟอร์มอีบุ๊ค/นิยายเกาหลียอดนิยม',
    urlPattern: 'https://ridibooks.com/...',
    description: 'Popular Korean ebook/novel platform',
  },
  {
    id: 'naver',
    name: '네이버 시리즈 (Naver Series)',
    nameTh: 'เนเวอร์ซีรีส์ - แพลตฟอร์มเว็บตูน/นิยายจาก Naver',
    urlPattern: 'https://series.naver.com/...',
    description: 'Naver\'s web novel/manga platform',
  },
  {
    id: 'kakao',
    name: '카카오페이지 (KakaoPage)',
    nameTh: 'คาเคาเพจ - แพลตฟอร์มเว็บตูน/นิยายจาก Kakao',
    urlPattern: 'https://page.kakao.com/...',
    description: 'Kakao\'s webtoon/novel platform',
  },
  {
    id: 'novelpia',
    name: 'NovelPia',
    nameTh: 'โนเวลเปีย - แพลตฟอร์มเว็บนิยายเกาหลี',
    urlPattern: 'https://novelpia.com/...',
    description: 'Korean web novel platform',
  },
];

// Get novel by ID
export function getNovelById(id: string): FeaturedNovel | undefined {
  return FEATURED_NOVELS.find(n => n.id === id);
}

/** A stored novel in the shape the pages use. */
export function fromStored(stored: Novel): FeaturedNovel {
  return {
    id: stored.id,
    title: stored.title,
    titleTh: stored.title,
    titleZh: stored.original_title,
    author: stored.author,
    authorTh: stored.author,
    description: stored.description,
    descriptionTh: stored.description,
    coverUrl: stored.cover_image_url,
    sourceUrl: stored.source_url,
    chapterListUrl: stored.source_url,
    totalChapters: 0,
    category: '',
    status: stored.status === 'completed' ? 'completed' : 'ongoing',
    lastUpdate: stored.updated_at,
    sourceType: stored.source_language === 'ko' ? 'korean' : 'chinese',
  };
}

/** A novel by its id: a featured one, else one that is only in the database. Undefined when neither has it. */
export async function findNovel(id: string): Promise<FeaturedNovel | undefined> {
  const featured = getNovelById(id);
  if (featured) return featured;
  try {
    const stored: Novel | null | undefined = await novelApi.getNovel(id);
    if (!stored) return undefined; // The server answers an unknown id with 200 and no data
    return fromStored(stored);
  } catch (err: any) {
    if (err.response?.status === 404) return undefined;
    throw err;
  }
}

// Get all novels
export function getAllNovels(): FeaturedNovel[] {
  return FEATURED_NOVELS;
}

// Chapter URL builder for piaotia.com
export function buildChapterUrl(novelId: string, chapterId: string): string {
  const novel = getNovelById(novelId);
  if (!novel) return '';
  
  // For piaotia.com, chapter URLs are like: /html/6/6760/10243577.html
  // The chapterListUrl is the base: https://www.piaotia.com/html/6/6760/
  return `${novel.chapterListUrl}${chapterId}.html`;
}
