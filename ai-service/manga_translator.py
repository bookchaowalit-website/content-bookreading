"""
Manga/Manhwa Translation System
Extracts text from manga images using OCR, translates with AI, and renders back.

Features:
- OCR text extraction from manga panels
- Speech bubble detection
- Context-aware translation for manga
- Text rendering with font matching
- Support for Korean (Manhwa), Japanese (Manga), Chinese (Manhua)
"""

import asyncio
import os
import re
import json
import logging
import threading
from typing import List, Dict, Optional, Tuple
from contextvars import ContextVar
from dataclasses import dataclass, field
from enum import Enum
from functools import lru_cache
from importlib.util import find_spec
from io import BytesIO

logger = logging.getLogger(__name__)

# OCR. Imported on first use: it brings in torch, which novels never need.
EASYOCR_AVAILABLE = find_spec("easyocr") is not None

# Image processing
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# The models that translate
from google import genai
from openai import AsyncOpenAI

from agentic_translator import MODEL_TIMEOUT_SECONDS
from llm_models import (
    GEMINI_THINKING_ROOM,
    IncompleteAnswer,
    gemini_text,
    openai_chat_params,
    openai_text,
    resolve_gemini_model,
    resolve_openai_model,
)


class SourceLanguage(Enum):
    KOREAN = "ko"      # Manhwa
    JAPANESE = "ja"    # Manga
    CHINESE = "zh"     # Manhua
    CHINESE_TRAD = "zh-TW"
    ENGLISH = "en"     # English manga/manhwa


LANGUAGE_NAMES = {
    SourceLanguage.KOREAN: "Korean",
    SourceLanguage.JAPANESE: "Japanese",
    SourceLanguage.CHINESE: "Chinese",
    SourceLanguage.CHINESE_TRAD: "Traditional Chinese",
    SourceLanguage.ENGLISH: "English",
}


def source_language(code: Optional[str]) -> SourceLanguage:
    """The language a request names; Korean when it names none we know."""
    return next((lang for lang in SourceLanguage if lang.value == code), SourceLanguage.KOREAN)


class TextRegionType(Enum):
    SPEECH_BUBBLE = "speech"       # Dialogue
    NARRATION_BOX = "narration"    # Narration text
    SOUND_EFFECT = "sfx"           # Sound effects (onomatopoeia)
    TITLE = "title"                # Chapter/page titles
    SIGN = "sign"                  # Signs, labels in the scene
    THOUGHT = "thought"            # Thought bubbles
    UNKNOWN = "unknown"


@dataclass
class TextRegion:
    """A region of text detected in a manga image"""
    bbox: Tuple[int, int, int, int]  # (x1, y1, x2, y2)
    text: str                        # Original text
    translated_text: str = ""        # Translated text
    confidence: float = 0.0          # OCR confidence
    region_type: TextRegionType = TextRegionType.UNKNOWN
    font_size: int = 12              # Estimated font size
    is_vertical: bool = False        # Vertical text (Japanese/Chinese)
    color: str = "#000000"           # Text color
    lines: List[Tuple[int, int, int, int]] = field(default_factory=list)  # Boxes of the joined lines, when several


@dataclass
class MangaTranslationContext:
    """Context for manga translation"""
    series_title: str = ""
    chapter_number: int = 0
    characters: List[Dict[str, str]] = field(default_factory=list)  # [{name: "", personality: ""}]
    previous_dialogues: List[Dict[str, str]] = field(default_factory=list)  # [{speaker: "", text: ""}]
    tone: str = "casual"  # casual, serious, comedy, action
    setting: str = ""     # modern, fantasy, historical, sci-fi


@dataclass
class MangaTranslationResult:
    """Result of manga translation"""
    original_image: bytes
    translated_image: bytes
    regions: List[TextRegion]
    model_used: str
    provider: str
    tokens_used: int = 0


# What the model calls of the page in work used. Per task, because one translator serves many requests.
_tokens: ContextVar[int] = ContextVar("manga_tokens", default=0)


def _count(tokens: Optional[int]) -> None:
    """Add a model answer's tokens to the page in work."""
    _tokens.set(_tokens.get() + (tokens or 0))


def _counted(response):
    """An OpenAI answer, with its tokens counted."""
    if response.usage:
        _count(response.usage.total_tokens)
    return response


# Our language codes, in the names EasyOCR uses
OCR_LANGUAGES = {"zh": "ch_sim", "zh-TW": "ch_tra"}
# Reading a page takes the processor for seconds and a reader holds its models in memory: one of each at a time.
_ocr_lock = threading.Lock()


@lru_cache(maxsize=1)
def _ocr_reader(languages: Tuple[str, ...], use_gpu: bool):
    import easyocr

    return easyocr.Reader([OCR_LANGUAGES.get(code, code) for code in languages], gpu=use_gpu, download_enabled=True)


def _ground(pixels, region: TextRegion) -> int:
    """The shade the letters stand on, seen at the edge of their boxes: bold letters can fill most of the inside."""
    x1, y1, x2, y2 = region.bbox
    box = pixels[max(y1, 0):y2, max(x1, 0):x2]
    return int(np.median(np.concatenate([box[0], box[-1], box[:, 0], box[:, -1]]))) if box.size else 255


def _in_columns(letters: List[TextRegion]) -> bool:
    """Whether single letters stand in columns: they are nearer to the one below than to the one beside."""
    below, beside = [], []
    for i, a in enumerate(letters):
        for b in letters[i + 1:]:
            gap_x = max(a.bbox[0], b.bbox[0]) - min(a.bbox[2], b.bbox[2])
            gap_y = max(a.bbox[1], b.bbox[1]) - min(a.bbox[3], b.bbox[3])
            if gap_x < 0:
                below.append(gap_y)
            elif gap_y < 0:
                beside.append(gap_x)
    return bool(below) and (not beside or min(below) < min(beside))


def _border_between(pixels, a: TextRegion, b: TextRegion) -> bool:
    """Whether a line is drawn across the gap between two texts, such as the edges of two speech bubbles."""
    (ax1, ay1, ax2, ay2), (bx1, by1, bx2, by2) = a.bbox, b.bbox
    left, right = max(ax1, bx1), min(ax2, bx2)
    top, bottom = max(ay1, by1), min(ay2, by2)
    if right > left:  # one above the other: the gap is between their rows
        gap, along = pixels[max(bottom, 0):top, max(left, 0):right], 0
    else:  # side by side
        gap, along = pixels[max(top, 0):bottom, max(right, 0):left], 1
    if gap.size == 0:
        return False
    # Against the ground the letters stand on: a thick divider can fill the whole gap
    ground = _ground(pixels, a)
    if abs(ground - _ground(pixels, b)) > 60:  # a dark bubble beside a light one
        return True
    marked = abs(gap.astype(int) - ground) > 60
    return bool(marked.any(axis=along).mean() > 0.6)


def _one_bubble(pixels, a: TextRegion, b: TextRegion) -> bool:
    """Whether two pieces of text the OCR found are neighbours in one speech bubble."""
    (ax1, ay1, ax2, ay2), (bx1, by1, bx2, by2) = a.bbox, b.bbox
    size, other = sorted((min(ax2 - ax1, ay2 - ay1), min(bx2 - bx1, by2 - by1)))
    if other > size * 1.7:  # letters of another size: a sound effect or a title
        return False
    shared_x, shared_y = min(ax2, bx2) - max(ax1, bx1), min(ay2, by2) - max(ay1, by1)
    stacked = shared_x > 0.4 * min(ax2 - ax1, bx2 - bx1) and -shared_y < 0.9 * size
    beside = shared_y > 0.5 * min(ay2 - ay1, by2 - by1) and -shared_x < 0.9 * size
    return (stacked or beside) and not _border_between(pixels, a, b)


def _reading_order(found: List[TextRegion], columns: bool = False, from_right: bool = False) -> List[TextRegion]:
    """Rows from the top, each from the left or the right; or columns from the right, each from the top."""
    start, end, across = (0, 2, 1) if columns else (1, 3, 0)
    groups: List[List[TextRegion]] = []
    for one in sorted(found, key=lambda one: one.bbox[start] + one.bbox[end], reverse=columns):
        middle = (one.bbox[start] + one.bbox[end]) / 2
        if groups and groups[-1][0].bbox[start] <= middle <= groups[-1][0].bbox[end]:
            groups[-1].append(one)
        else:
            groups.append([one])
    return [one for group in groups for one in sorted(group, key=lambda one: one.bbox[across], reverse=from_right)]


def join_bubbles(
    lines: List[TextRegion], image: Image.Image, spaced: bool, from_right: bool = False
) -> List[TextRegion]:
    """One region for each speech bubble: the OCR gives one for each line, and half a sentence translates badly.

    `spaced`: the language puts spaces between words, so lines are joined with one. `from_right`: the bubbles of
    a row are read from the right, as in Japanese manga.
    """
    pixels = np.array(image.convert("L"))
    bubbles: List[List[TextRegion]] = []
    for line in lines:
        near = [bubble for bubble in bubbles if any(_one_bubble(pixels, line, one) for one in bubble)]
        bubbles = [bubble for bubble in bubbles if all(bubble is not one for one in near)]
        bubbles.append([line, *(one for bubble in near for one in bubble)])

    joined = []
    for bubble in bubbles:
        if len(bubble) == 1:
            joined.append(bubble[0])
            continue
        boxes = [line.bbox for line in bubble]
        x1, y1 = min(b[0] for b in boxes), min(b[1] for b in boxes)
        x2, y2 = max(b[2] for b in boxes), max(b[3] for b in boxes)
        letters = [line for line in bubble if len(line.text) == 1]
        words = [line for line in bubble if len(line.text) > 1]
        # The longer pieces show the direction; a bubble of single letters shows it by where they stand
        upright = sum(line.is_vertical for line in words) * 2 > len(words) if words else _in_columns(letters)
        ordered = _reading_order(bubble, columns=upright)
        text = ordered[0].text
        for line in ordered[1:]:
            words = text[-1].isascii() and line.text[0].isascii()
            text += (" " if spaced or words else "") + line.text
        titled = all(line.region_type == TextRegionType.TITLE for line in ordered)
        joined.append(TextRegion(
            bbox=(x1, y1, x2, y2),
            lines=boxes,
            text=text,
            confidence=min(line.confidence for line in ordered),
            region_type=TextRegionType.TITLE if titled else TextRegionType.SPEECH_BUBBLE,
            font_size=sorted(line.font_size for line in ordered)[len(ordered) // 2],
            is_vertical=sum(line.is_vertical for line in ordered) * 2 > len(ordered),
        ))
    return _reading_order(joined, from_right=from_right)


class MangaOCRExtractor:
    """
    Extract text from manga images using OCR.
    Supports Korean, Japanese, and Chinese.
    """
    
    def __init__(self, languages: List[str] = None, use_gpu: bool = False):
        """
        Initialize OCR extractor.
        
        Args:
            languages: List of language codes, such as ['zh', 'en']. EasyOCR reads one Asian language at a time.
            use_gpu: Whether to use GPU for faster processing
        """
        self.languages = languages or ['ko', 'en']
        self.use_gpu = use_gpu
    
    def _get_reader(self):
        """Lazy load EasyOCR reader"""
        if not EASYOCR_AVAILABLE:
            raise ImportError("EasyOCR not installed. Run: pip install easyocr")
        
        return _ocr_reader(tuple(self.languages), self.use_gpu)
    
    def extract_text(self, image: Image.Image) -> List[TextRegion]:
        """
        Extract text regions from a manga image.
        
        Args:
            image: PIL Image object
            
        Returns:
            List of TextRegion objects
        """
        # Convert PIL image to numpy array
        img_array = np.array(image)
        
        # Run OCR
        with _ocr_lock:
            results = self._get_reader().readtext(img_array, detail=1, paragraph=False)
        
        regions = []
        for bbox, text, confidence in results:
            if not text.strip():
                continue
            
            # Convert bbox format [[x1,y1], [x2,y2], [x3,y3], [x4,y4]] -> (x1, y1, x2, y2)
            x_coords = [point[0] for point in bbox]
            y_coords = [point[1] for point in bbox]
            x1, y1 = min(x_coords), min(y_coords)
            x2, y2 = max(x_coords), max(y_coords)
            
            # Estimate font size from bbox height
            height = y2 - y1
            font_size = max(8, int(height * 0.7))
            
            # Detect region type
            region_type = self._detect_region_type(text, (x1, y1, x2, y2), image.size)
            
            # Check if vertical text
            width = x2 - x1
            is_vertical = bool(height > width * 1.5)  # the OCR gives numpy numbers
            
            regions.append(TextRegion(
                bbox=(int(x1), int(y1), int(x2), int(y2)),
                text=text.strip(),
                confidence=confidence,
                region_type=region_type,
                font_size=font_size,
                is_vertical=is_vertical
            ))
        
        language = self.languages[0]
        return join_bubbles(regions, image, spaced=language in ("ko", "en"), from_right=language == "ja")
    
    def _detect_region_type(
        self, 
        text: str, 
        bbox: Tuple[int, int, int, int], 
        image_size: Tuple[int, int]
    ) -> TextRegionType:
        """
        Detect the type of text region based on content and position.
        """
        # Sound effects are often short, stylized text
        if len(text) <= 4 and re.match(r'^[A-Za-z]{1,4}$|^[あいうえお]+$|^[가-힣]{1,3}$', text):
            return TextRegionType.SOUND_EFFECT
        
        # Check for sound effect patterns
        sfx_patterns = [
            r'^[A-Z]{2,}$',  # BAM, CRASH
            r'^[가-힣]{1,3}$',  # Korean onomatopoeia
            r'^[ア-ン]{1,4}$',  # Katakana (Japanese sound effects)
        ]
        for pattern in sfx_patterns:
            if re.match(pattern, text):
                return TextRegionType.SOUND_EFFECT
        
        # Check position - narration boxes often at top or in boxes
        x1, y1, x2, y2 = bbox
        img_width, img_height = image_size
        
        # Title often at the top center
        if y1 < img_height * 0.15:
            if len(text) > 15:  # Longer text at top = title
                return TextRegionType.TITLE
        
        # Default to speech bubble
        return TextRegionType.SPEECH_BUBBLE


SOUND_EFFECTS = {
    # Korean
    "쾅": "ควั๊ง!",  # Bang
    "탁": "ตึก!",   # Tap/hit
    "슈웅": "ชูว์!", # Whoosh
    "우와": "ว้า!",  # Wow
    "으악": "แอ๊ก!", # Scream
    # Japanese
    "ドン": "ดน!",   # Don/bang
    "バン": "บัง!",  # Bang
    "ガッ": "กัซ!",  # Grab
    # Chinese
    "砰": "เพิ้ง!",  # Bang
    "啪": "ปั๊!",    # Slap
}


class MangaTranslator:
    """
    Translate manga text with context awareness.
    Handles dialogue, sound effects, and narration differently.
    """
    
    def __init__(
        self,
        openai_api_key: str = None,
        gemini_api_key: str = None,
        model: Optional[str] = None,
        provider: Optional[str] = None,
    ):
        self.openai_api_key = openai_api_key
        self.gemini_api_key = gemini_api_key
        self.provider = "gemini" if (provider or "").lower() == "gemini" else "openai"
        self.model = resolve_gemini_model(model) if self.provider == "gemini" else resolve_openai_model(model)
        
        self._openai_client = None
        self._gemini_client = None
    
    def _get_openai_client(self) -> AsyncOpenAI:
        if self._openai_client is None:
            if not self.openai_api_key:
                raise ValueError("OpenAI API key required")
            self._openai_client = AsyncOpenAI(api_key=self.openai_api_key)
        return self._openai_client

    def _get_gemini_client(self):
        if self._gemini_client is None:
            if not self.gemini_api_key:
                raise ValueError("Gemini API key required")
            self._gemini_client = genai.Client(
                api_key=self.gemini_api_key,
                http_options=genai.types.HttpOptions(timeout=MODEL_TIMEOUT_SECONDS * 1000),
            )
        return self._gemini_client

    async def _ask(self, system: str, prompt: str, max_tokens: int) -> str:
        """The answer of the provider the reader chose. A cut-off or empty answer is an error."""
        if self.provider == "gemini":
            response = await self._get_gemini_client().aio.models.generate_content(
                model=self.model,
                contents=prompt,
                config=genai.types.GenerateContentConfig(
                    system_instruction=system,
                    max_output_tokens=max_tokens + GEMINI_THINKING_ROOM,
                    temperature=0.3,
                ),
            )
            _count(getattr(response.usage_metadata, "total_token_count", None))
            return gemini_text(response)
        response = _counted(await self._get_openai_client().chat.completions.create(
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": prompt},
            ],
            **openai_chat_params(self.model, max_tokens=max_tokens, temperature=0.3),
        ))
        return openai_text(response)
    
    async def translate_regions(
        self,
        regions: List[TextRegion],
        context: MangaTranslationContext,
        source_lang: SourceLanguage,
    ) -> List[TextRegion]:
        """
        Translate all text regions in a manga panel with context.
        
        Args:
            regions: List of text regions to translate
            context: Manga context (characters, tone, etc.)
            source_lang: Source language
            
        Returns:
            List of TextRegion with translated_text populated
        """
        if not regions:
            return regions
        
        # Group regions by type for batch translation. A short word may be a sound effect or an answer ("No!"):
        # only the effects we know are filled in here, the model gets the rest with the dialogue.
        for region in regions:
            if region.region_type == TextRegionType.SOUND_EFFECT:
                region.translated_text = SOUND_EFFECTS.get(region.text, "")
        spoken = (TextRegionType.SPEECH_BUBBLE, TextRegionType.SOUND_EFFECT)
        speech_regions = [r for r in regions if r.region_type in spoken and not r.translated_text]
        narration_regions = [r for r in regions if r.region_type == TextRegionType.NARRATION_BOX]
        other_regions = [r for r in regions if r.region_type not in (*spoken, TextRegionType.NARRATION_BOX)]

        # Translate each group
        if speech_regions:
            await self._translate_dialogue(speech_regions, context, source_lang)
        
        if narration_regions:
            await self._translate_narration(narration_regions, context, source_lang)
        
        if other_regions:
            await self._translate_other(other_regions, context, source_lang)
        
        return regions
    
    async def _fill(self, regions: List[TextRegion], system: str, prompt: str, max_tokens: int) -> None:
        """Ask for the translations and put one on each region. A list that does not fit is asked for once more."""
        for _ in range(2):
            found = re.search(r"\[.*\]", await self._ask(system, prompt, max_tokens), re.DOTALL)
            try:
                translations = json.loads(found.group()) if found else None
            except ValueError:
                translations = None
            if (
                isinstance(translations, list)
                and len(translations) == len(regions)
                and all(isinstance(text, str) and text.strip() for text in translations)
            ):
                for region, text in zip(regions, translations):
                    region.translated_text = text
                return
        # Text left in its own language must not pass for a translation.
        raise IncompleteAnswer("The model did not answer with one translation for each text")

    async def _translate_dialogue(
        self,
        regions: List[TextRegion],
        context: MangaTranslationContext,
        source_lang: SourceLanguage,
    ):
        """Translate dialogue with character context"""
        # Build dialogue context
        dialogue_context = "\n".join([
            f"Speaker: {d['speaker']}, Text: {d['text']}"
            for d in context.previous_dialogues[-5:]  # Last 5 dialogues
        ])
        
        character_info = "\n".join([
            f"- {c['name']}: {c.get('personality', 'unknown')}"
            for c in context.characters
        ])
        
        lang_name = LANGUAGE_NAMES[source_lang]
        
        # Build text to translate
        texts_to_translate = [r.text for r in regions]
        
        prompt = f"""You are a professional manga/manhwa translator from {lang_name} to Thai.

## Series Context
- Title: {context.series_title}
- Setting: {context.setting}
- Tone: {context.tone}

## Characters
{character_info if character_info else "No specific character info"}

## Recent Dialogue
{dialogue_context if dialogue_context else "This is the beginning"}

## Texts to Translate (dialogue)
{texts_to_translate}

---

**Translation Guidelines for Manga/Manhwa:**
1. Keep dialogue natural and conversational
2. Match character personality in speech style
3. Use appropriate Thai pronouns based on character relationships
4. Keep sound effects as-is or transliterate (e.g., "쾅!" -> "ควั๊ง!")
5. Maintain the emotional tone of each line
6. Don't add explanations - just translate naturally

**Output Format:** Return a JSON array of translated strings, one for each input text:
```json
["translated1", "translated2", ...]
```
"""
        
        await self._fill(regions, "You are a professional manga translator. Always return valid JSON arrays.", prompt, max_tokens=2000)

    async def _translate_narration(
        self,
        regions: List[TextRegion],
        context: MangaTranslationContext,
        source_lang: SourceLanguage,
    ):
        """Translate narration text"""
        lang_name = LANGUAGE_NAMES[source_lang]
        
        texts_to_translate = [r.text for r in regions]
        
        prompt = f"""Translate these manga narration texts from {lang_name} to Thai.

Narration in manga is usually:
- Third-person perspective
- Descriptive and atmospheric
- Sets the scene or mood

Texts to translate:
{texts_to_translate}

Return only a JSON array of translations:
```json
["translation1", "translation2", ...]
```
"""
        
        await self._fill(regions, "You are a manga translator. Return only JSON arrays.", prompt, max_tokens=1000)

    async def _translate_other(
        self,
        regions: List[TextRegion],
        context: MangaTranslationContext,
        source_lang: SourceLanguage,
    ):
        """Translate other text types (signs, titles, etc.)"""
        lang_name = LANGUAGE_NAMES[source_lang]
        
        texts_to_translate = [r.text for r in regions]
        
        prompt = f"""Translate these manga texts from {lang_name} to Thai.
These include titles, signs, and other text.

Texts:
{texts_to_translate}

Return only a JSON array:
```json
["translation1", ...]
```
"""
        
        await self._fill(regions, "You are a manga translator. Return only JSON arrays.", prompt, max_tokens=1000)


MIN_FONT_SIZE = 8


class MangaImageRenderer:
    """
    Render translated text onto manga images.
    Handles text placement, font matching, and background cleanup.
    """
    
    def __init__(self, font_dir: str = None):
        """
        Initialize image renderer.
        
        Args:
            font_dir: Directory containing Thai fonts
        """
        self.font_dir = font_dir or os.path.join(os.path.dirname(__file__), "fonts")
        self._fonts: Dict[str, ImageFont.FreeTypeFont] = {}
        
        # Default fonts to try
        self.default_fonts = [
            "/usr/share/fonts/opentype/tlwg/Loma.otf",  # Thai and Latin; the Dockerfile installs it
            "/usr/share/fonts/truetype/noto/NotoSansThai-Regular.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "arial.ttf",
        ]
    
    def _get_font(self, size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
        """Get a font for text rendering"""
        key = f"{'bold' if bold else 'regular'}_{size}"
        
        if key not in self._fonts:
            font = None
            
            # Try to load a font
            for font_path in self.default_fonts:
                try:
                    font = ImageFont.truetype(font_path, size)
                    break
                except Exception as e:
                    logger.warning(f"Failed to load font {font_path}: {e}")
                    continue
            
            if font is None:
                # Fallback to default
                font = ImageFont.load_default()
            
            self._fonts[key] = font
        
        return self._fonts[key]
    
    def render_translation(
        self,
        image: Image.Image,
        regions: List[TextRegion],
        style: str = "overlay",  # overlay, inpaint, side_by_side
    ) -> Image.Image:
        """
        Render translated text onto image.
        
        Args:
            image: Original manga image
            regions: List of text regions with translations
            style: Rendering style
            
        Returns:
            Image with translated text
        """
        # Create a copy of the image
        result = image.copy()
        
        if style == "side_by_side":
            return self._render_side_by_side(image, regions)
        
        draw = ImageDraw.Draw(result)
        
        for region in regions:
            if not region.translated_text:
                continue
            
            x1, y1, x2, y2 = region.bbox
            
            # Calculate text box dimensions
            box_width = x2 - x1
            box_height = y2 - y1
            
            # Largest letters that fit, and the text broken into lines at that size
            font, wrapped_text = self._fit(
                region.translated_text,
                box_width,
                box_height,
                region.font_size
            )
            
            # Calculate text position (center in bbox)
            text_bbox = draw.multiline_textbbox((0, 0), wrapped_text, font=font, align="center")
            text_width = text_bbox[2] - text_bbox[0]
            text_height = text_bbox[3] - text_bbox[1]
            
            text_x = x1 + (box_width - text_width) // 2 - text_bbox[0]
            text_y = y1 + (box_height - text_height) // 2 - text_bbox[1]
            
            # What is made white: each old line, not one box around them all, which could wipe out the round edge
            # of the bubble; and the ground of the new text, which can stand between the lines of a dark bubble
            cleared = region.lines or [region.bbox]
            if region.lines:
                left, top = int(text_x + text_bbox[0]), int(text_y + text_bbox[1])
                cleared = [*cleared, (left, top, left + int(text_width), top + int(text_height))]

            if style == "inpaint":
                for lx1, ly1, lx2, ly2 in cleared:
                    draw.rectangle([lx1-2, ly1-2, lx2+2, ly2+2], fill="white")
            elif style == "overlay":
                # Nearly solid: the old letters behind the new ones made both hard to read
                overlay = Image.new('RGBA', result.size, (255, 255, 255, 0))
                overlay_draw = ImageDraw.Draw(overlay)
                for lx1, ly1, lx2, ly2 in cleared:
                    overlay_draw.rectangle([lx1-4, ly1-4, lx2+4, ly2+4], fill=(255, 255, 255, 240))
                result = result.convert('RGBA')
                result = Image.alpha_composite(result, overlay)
                draw = ImageDraw.Draw(result)
            
            # Draw text
            result = result.convert('RGB')
            draw = ImageDraw.Draw(result)
            
            # Text color (black or white based on background)
            text_color = region.color if region.color else "#000000"
            
            draw.multiline_text(
                (text_x, text_y),
                wrapped_text,
                font=font,
                fill=text_color,
                align="center"
            )
        
        return result
    
    def _render_side_by_side(
        self,
        image: Image.Image,
        regions: List[TextRegion],
    ) -> Image.Image:
        """Create side-by-side comparison image"""
        width, height = image.size
        
        # Create new image with double width
        result = Image.new('RGB', (width * 2 + 20, height), 'white')
        result.paste(image, (0, 0))
        
        # Render translated version
        translated = self.render_translation(image, regions, style="overlay")
        result.paste(translated, (width + 20, 0))
        
        # Add labels
        draw = ImageDraw.Draw(result)
        font = self._get_font(16)
        draw.text((10, 10), "Original", fill="black", font=font)
        draw.text((width + 30, 10), "Translated", fill="black", font=font)
        
        return result
    
    def _fit(self, text: str, box_width: int, box_height: int, original_size: int) -> Tuple[ImageFont.FreeTypeFont, str]:
        """The font and the broken text: the original size, or the largest one below it that fits the box."""
        pen = ImageDraw.Draw(Image.new("L", (1, 1)))
        for size in range(max(original_size, MIN_FONT_SIZE), MIN_FONT_SIZE - 1, -1):
            font = self._get_font(size)
            wrapped = self._wrap_text(text, font, box_width)
            left, top, right, bottom = pen.multiline_textbbox((0, 0), wrapped, font=font)
            if right - left <= box_width and bottom - top <= box_height:
                break
        return font, wrapped

    def _wrap_text(self, text: str, font: ImageFont.FreeTypeFont, max_width: int) -> str:
        """Break text into lines of at most max_width. Thai has no spaces between words, so its words are looked up."""
        # Imported on first use: only manga needs the word list.
        from pythainlp.tokenize import word_tokenize

        lines = [""]
        for word in word_tokenize(" ".join(text.split()), engine="newmm", keep_whitespace=True):
            if lines[-1] and font.getlength((lines[-1] + word).rstrip()) > max_width:
                lines.append("")
            lines[-1] = (lines[-1] + word) if lines[-1] else word.lstrip()
        return "\n".join(line.rstrip() for line in lines)


class MangaTranslationPipeline:
    """
    Complete pipeline for manga translation.
    OCR -> Translate -> Render
    """
    
    def __init__(
        self,
        openai_api_key: str = None,
        gemini_api_key: str = None,
        model: Optional[str] = None,
        languages: List[str] = None,
        provider: Optional[str] = None,
    ):
        self.ocr = MangaOCRExtractor(languages=languages)
        self.translator = MangaTranslator(
            openai_api_key=openai_api_key,
            gemini_api_key=gemini_api_key,
            model=model,
            provider=provider,
        )
        self.renderer = MangaImageRenderer()
    
    async def translate_image(
        self,
        image: Image.Image,
        source_lang: SourceLanguage = SourceLanguage.KOREAN,
        context: MangaTranslationContext = None,
        render_style: str = "overlay",
    ) -> MangaTranslationResult:
        """
        Complete manga translation pipeline.
        
        Args:
            image: PIL Image of manga page
            source_lang: Source language
            context: Translation context
            render_style: How to render translated text
            
        Returns:
            MangaTranslationResult with translated image
        """
        if context is None:
            context = MangaTranslationContext()
        
        # A print picture (CMYK) cannot be saved as PNG, and see-through parts would turn black
        if image.mode != "RGB":
            seen = image.convert("RGBA")
            image = Image.alpha_composite(Image.new("RGBA", seen.size, "white"), seen).convert("RGB")

        # Step 1: Extract text regions. In a thread, so that other readers' requests go on.
        regions = await asyncio.to_thread(self.ocr.extract_text, image)
        
        # Step 2: Translate
        _tokens.set(0)
        try:
            regions = await self.translator.translate_regions(
                regions, context, source_lang
            )
        
            # Step 3: Render
            translated_image = await asyncio.to_thread(
                self.renderer.render_translation, image, regions, style=render_style
            )
        
            # Convert to bytes
            original_bytes = BytesIO()
            image.save(original_bytes, format='PNG')
        
            translated_bytes = BytesIO()
            translated_image.save(translated_bytes, format='PNG')
        
            return MangaTranslationResult(
                original_image=original_bytes.getvalue(),
                translated_image=translated_bytes.getvalue(),
                regions=regions,
                model_used=self.translator.model,
                provider=self.translator.provider,
                tokens_used=_tokens.get(),
            )
        except Exception as e:
            # The calls already made are paid for; a batch counts them for the failed page.
            e.tokens_used = _tokens.get()
            raise
    
    async def translate_image_file(
        self,
        image_path: str,
        output_path: str,
        source_lang: SourceLanguage = SourceLanguage.KOREAN,
        context: MangaTranslationContext = None,
    ) -> MangaTranslationResult:
        """Translate a manga image file"""
        image = Image.open(image_path)
        result = await self.translate_image(image, source_lang, context)
        
        # Save translated image
        translated = Image.open(BytesIO(result.translated_image))
        translated.save(output_path)
        
        return result


# ==================== API Functions ====================

def create_manga_translator(
    openai_api_key: str = None,
    gemini_api_key: str = None,
    model: Optional[str] = None,
    source_lang: str = "ko",
    provider: Optional[str] = None,
) -> MangaTranslationPipeline:
    """Factory function to create manga translator"""
    
    
    return MangaTranslationPipeline(
        openai_api_key=openai_api_key,
        gemini_api_key=gemini_api_key,
        model=model,
        languages=[source_lang, "en"] if source_lang != "en" else ["en"],
        provider=provider,
    )
