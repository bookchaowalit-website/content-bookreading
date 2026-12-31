"""
Agentic AI Translation System for Novel Translation
Supports: OpenAI and Google Gemini (models: llm_models.py)
Features: Two-step translation, full context, terminology consistency, literary prompts
ENFORCED TERMINOLOGY: Uses placeholder replacement to prevent inconsistent name translations
"""

import asyncio
import re
from typing import Dict, Iterable, List, Optional, Tuple
from dataclasses import dataclass, field
from enum import Enum

# OpenAI
from openai import AsyncOpenAI

# Google Gemini (new SDK)
from google import genai

# Fallback: Google Translate
from google_translate import translate_passage

import proofreader
import quality_checks
from glossary_loader import load_all_glossaries
from name_protect import mend_names, replace_name, short_names
from terminology import AGAINST_THE_GODS
from site_text import drop_site_lines
from llm_models import (
    GEMINI_THINKING_ROOM,
    OPENAI_CHECK_EFFORT,
    OPENAI_CHECK_MODEL,
    IncompleteAnswer,
    failure_code,
    gemini_text,
    openai_chat_params,
    openai_text,
    resolve_gemini_model,
    resolve_openai_model,
)


MAX_ANSWER_TOKENS = 8000
# The site gives a request 120 seconds (Vercel's limit for a proxied one). Translating and polishing 1,000 Chinese
# characters takes about half a minute, so a chapter is cut into chunks that are translated side by side.
MAX_CHUNK_CHARS = 1500
CHUNKS_AT_ONCE = 8
MODEL_TIMEOUT_SECONDS = 50
# OpenAI usually answers within 5 to 15 seconds when it does not think: a stalled call is given up in time to ask again.
ANSWER_SECONDS = 34
# The check takes 10 to 35 seconds. One that stalls is not asked again, as the text is whole without it.
ONE_CHECK_SECONDS = 45
# Counted from the start of the chapter. After the first, Google Translate steps in; after the second, a chunk stays
# unpolished. Both are reported. Google Translate itself has until the third.
TRANSLATE_BY_SECONDS = 70
POLISH_BY_SECONDS = 105
GOOGLE_BY_SECONDS = 112
# After this the rest goes out without the check against the source, and says so.
CHECK_BY_SECONDS = 112
NOT_CHECKED = "บางช่วงยังไม่ได้ตรวจเทียบกับต้นฉบับ"
# An answer cut off at the token limit is asked for again in halves, down to this size.
MIN_CHUNK_CHARS = 300

# Where a text may be cut, best place first: paragraph, line, end of a sentence (after its closing quote), comma.
_CUT_POINTS = (
    r"(?<=\n\n)",
    r"(?<=\n)",
    r"(?<=[。！？!?…”」』])(?![。！？!?…”」』])",
    r"(?<=[，、；：,;])",
)


@dataclass
class _Chunk:
    """One translated chunk of a chapter."""
    literal: str
    polished: str
    final: str  # The polished text with the corrections put in
    check: quality_checks.CheckResult
    names: Dict[str, str]
    tokens: int = 0
    fallback_reason: str = ""  # Set when Google Translate stood in for the model
    unpolished: bool = False
    corrections: List[proofreader.Correction] = field(default_factory=list)
    unchecked: bool = False


class LLMProvider(Enum):
    OPENAI = "openai"
    GEMINI = "gemini"
    GOOGLE_TRANSLATE = "google_translate"  # Fallback


@dataclass
class TerminologyTerm:
    """A term with its translation for consistency"""
    original: str
    translation: str
    term_type: str  # character, location, item, technique, power, title
    description: str = ""
    confidence: float = 1.0
    is_word: bool = False  # An ordinary word: the AI fits it to the sentence, so it is not replaced in the text


def may_be_person(term: TerminologyTerm) -> bool:
    """Only people are called by a shorter name: 主境 is not short for 神主境."""
    return not term.is_word and term.term_type not in ("cultivation", "power", "title", "location", "organization", "item", "technique")


def people_by_short_name(text: str, terms: List[TerminologyTerm]) -> Dict[str, Tuple[str, str]]:
    """The people whose given name stands alone in the text: 冰云 inside the place 冰云仙宫 is not 沐冰云."""
    people = {term.original: term.translation for term in terms if may_be_person(term)}
    others = [term.original for term in terms if term.original not in people and not term.is_word]
    for name in sorted(others, key=len, reverse=True):
        text = replace_name(text, name, "\n")
    return short_names(text, people)


@dataclass
class ChapterContext:
    """Context from a previously translated chapter"""
    chapter_number: int
    chapter_title: str
    source_text: str  # Original text (first portion)
    translated_text: str  # Translated text (first portion)
    key_events: List[str] = field(default_factory=list)  # Key events/plot points


@dataclass
class NovelContext:
    """Full context for a novel being translated"""
    novel_title: str
    novel_title_th: str
    author: str
    genre: str  # fantasy, romance, sci-fi, etc.
    tone: str  # dark, light, dramatic, comedic
    main_characters: List[Tuple[str, str]]  # (original_name, thai_name)
    terminology: List[TerminologyTerm]
    previous_chapters: List[ChapterContext]
    pronoun_style: str = "traditional"  # traditional (ข้า/เจ้า), modern (ฉัน/คุณ)
    story: str = ""  # Who is who and the story so far, see story_notes


@dataclass
class TranslationResult:
    """Result of translation"""
    translated_text: str
    literal_translation: str  # First pass (literal)
    polished_translation: str  # Second pass (polished)
    model_used: str
    provider: str
    tokens_used: int = 0
    terms_applied: List[str] = field(default_factory=list)
    quality_score: float = 0.0  # 0-100, see quality_checks
    grade: str = ""
    issues: List[str] = field(default_factory=list)
    incomplete: bool = False
    unpolished: bool = False  # The second pass failed for some part, which kept its literal translation
    total_chunks: int = 0
    fallback_chunks: int = 0  # Chunks Google Translate did because the model failed
    fallback_reason: str = ""  # A code from llm_models.failure_code
    corrections: List[proofreader.Correction] = field(default_factory=list)  # What the check against the source put right


class AgenticTranslator:
    """
    Agentic AI Translator with context awareness and two-step translation.
    Supports OpenAI GPT and Google Gemini.
    
    KEY FIX: Uses placeholder preprocessing to enforce consistent terminology.
    Names are replaced with [[NAME_THAI]] before sending to LLM, ensuring
    the LLM cannot translate them inconsistently.
    """

    def __init__(
        self,
        provider: LLMProvider = LLMProvider.OPENAI,
        openai_api_key: Optional[str] = None,
        gemini_api_key: Optional[str] = None,
        model_name: Optional[str] = None,
    ):
        self.provider = provider
        self.openai_api_key = openai_api_key
        self.gemini_api_key = gemini_api_key

        # Model names
        self.openai_model = resolve_openai_model(model_name)
        self.gemini_model = resolve_gemini_model(model_name)

        # Initialize clients
        self._openai_client = None
        self._gemini_client = None

        # Cache for terminology
        self._terminology_cache: Dict[str, List[TerminologyTerm]] = {}

    def _get_openai_client(self) -> AsyncOpenAI:
        if self._openai_client is None:
            if not self.openai_api_key:
                raise ValueError("OpenAI API key required. Set OPENAI_API_KEY environment variable.")
            self._openai_client = AsyncOpenAI(api_key=self.openai_api_key, timeout=MODEL_TIMEOUT_SECONDS, max_retries=1)
        return self._openai_client

    def _get_gemini_client(self):
        if self._gemini_client is None:
            if not self.gemini_api_key:
                raise ValueError("Gemini API key required. Set GEMINI_API_KEY environment variable.")
            self._gemini_client = genai.Client(
                api_key=self.gemini_api_key,
                http_options=genai.types.HttpOptions(timeout=MODEL_TIMEOUT_SECONDS * 1000),
            )
        return self._gemini_client

    # ==================== TERMINOLOGY PREPROCESSING (KEY FIX) ====================

    def _preprocess_terminology_for_llm(
        self,
        text: str,
        terminology: List[TerminologyTerm],
        characters: List[Tuple[str, str]],
    ) -> Tuple[str, Dict[str, str]]:
        """
        Replace known terms with placeholders BEFORE sending to LLM.
        This ensures the LLM cannot translate names inconsistently.
        
        Example: 司空度 -> [[สีคงตู้]]
        The LLM will see [[สีคงตู้]] and must keep it as สีคงตู้ in output.
        
        Returns: (processed_text, placeholders_dict)
        """
        placeholders = {}
        result = text

        # Combine terminology and characters into single lookup
        all_terms = {}
        for term in terminology:
            # A later term wins, also over a word
            all_terms.pop(term.original, None)
            if not term.is_word:
                all_terms[term.original] = term.translation
        for original, thai in characters:
            all_terms[original] = thai

        # Sort by length (longest first) to avoid partial replacements
        sorted_terms = sorted(all_terms.items(), key=lambda x: len(x[0]), reverse=True)

        # Replace each term with a placeholder containing the Thai translation
        # Format: [[หยุนเช่อ]] - LLMs typically preserve bracketed content
        for original, translation in sorted_terms:
            replaced = replace_name(result, original, f"[[{translation}]]")
            if replaced != result:
                placeholders[original] = translation
                result = replaced

        return result, placeholders

    def _postprocess_terminology_from_llm(
        self,
        text: str,
        placeholders: Dict[str, str],
    ) -> str:
        """
        Clean up placeholders after LLM translation.
        Remove the [[ ]] brackets to get clean Thai names.
        
        Also handles cases where LLM might have modified the brackets slightly.
        """
        result = text

        for original, translation in placeholders.items():
            # Remove placeholder brackets: [[หยุนเช่อ]] -> หยุนเช่อ
            placeholder = f"[[{translation}]]"
            result = result.replace(placeholder, translation)

            # Handle if LLM added spaces inside brackets
            # Pattern matches [[หยุนเช่อ]], [[ หยุนเช่อ ]], [[หยุนเช่อ ]], etc.
            pattern = re.compile(r'\[\[\s*' + re.escape(translation) + r'\s*\]\]')
            result = pattern.sub(translation, result)

            # Also handle if LLM used single brackets or other variations
            result = result.replace(f"[{translation}]", translation)
            result = result.replace(f"【{translation}】", translation)

        # Final cleanup: remove any remaining empty brackets
        result = re.sub(r'\[\[\s*\]\]', '', result)
        result = re.sub(r'\[\s*\]', '', result)

        return result

    # ==================== PROMPTS ====================

    def _build_literal_translation_prompt(
        self,
        text: str,
        context: NovelContext,
        terminology: List[TerminologyTerm],
        placeholders: Dict[str, str],
        short: Optional[Dict[str, Tuple[str, str]]] = None,
    ) -> str:
        """Build prompt for first pass: literal translation"""

        # Build terminology glossary (for reference)
        glossary = self._build_glossary_section(terminology)

        if short:
            glossary += "\nชื่อสั้น (เมื่อใช้เรียกคนนั้น ให้สะกดตามส่วนท้ายของชื่อเต็ม):\n" + "\n".join(
                f"- {name} คือ {full} ({thai})" for name, (full, thai) in short.items()
            )

        # Build character list
        characters = self._build_character_section(context)

        # Build context from previous chapters
        prev_context = self._build_previous_chapters_section(context.previous_chapters[-5:], bool(context.story))

        # Build list of protected names for the prompt
        protected_names = "\n".join([f"- [[{thai}]] → {thai}" for _, thai in placeholders.items()]) if placeholders else "ไม่มี"

        prompt = f"""คุณเป็นนักแปลนิยายมืออาชีพจากจีนเป็นไทย โปรดแปลข้อความต่อไปนี้เป็นภาษาไทย

## ข้อมูลนิยาย
- ชื่อ: {context.novel_title_th} ({context.novel_title})
- ผู้แต่ง: {context.author}
- ประเภท: {context.genre}
- โทนเรื่อง: {context.tone}

## รูปแบบสรรพนาม
{self._get_pronoun_instruction(context.pronoun_style)}

## คำศัพท์ที่ต้องใช้ (Glossary)
{glossary}

## ตัวละครสำคัญ
{characters}

## ชื่อที่ถูกป้องกัน (ห้ามเปลี่ยนแปลง!)
{protected_names}

{self._build_story_section(context)}## บริบทจากบทก่อนหน้า
{prev_context}

## ข้อความที่ต้องแปล
{text}

---

**คำแนะนำในการแปล - สำคัญมาก!**
1. แปลตรงตัว (literal translation) เพื่อเก็บเนื้อความให้ครบถ้วน
2. **สิ่งที่อยู่ในวงเล็บ [[ ]] เป็นชื่อตัวละคร/สถานที่ที่ถูกกำหนดไว้แล้ว - ห้ามแปลหรือเปลี่ยนแปลง!**
   - เช่น [[หยุนเช่อ]] ให้เขียนเป็น หยุนเช่อ (เอาวงเล็บ [[ ]] ออก)
   - ห้ามเปลี่ยนเป็นภาษาอังกฤษหรือชื่ออื่น
3. **ห้ามใช้ภาษาอังกฤษหรืออักษรจีนผสมในข้อความไทย** - ชื่อและคำที่ไม่อยู่ในวงเล็บ [[ ]] ก็ต้องแปลเป็นไทยให้ครบ
4. รักษาโทนและอารมณ์ของเรื่อง
5. แยกบทสนทนาออกจากบรรยายอย่างชัดเจน
6. หากมีคำที่ไม่แน่ใจ ใส่คำแปลที่เหมาะสมที่สุดและใส่ [?] กำกับ

**ผลลัพธ์:** แปลข้อความเป็นภาษาไทย (ไม่ต้องมีคำอธิบายเพิ่มเติม):
"""
        return prompt

    def _build_polishing_prompt(
        self,
        literal_translation: str,
        context: NovelContext,
        original_text: str,
        placeholders: Dict[str, str],
    ) -> str:
        """Build prompt for second pass: literary polishing"""

        # Build list of protected names
        protected_names = "\n".join([f"- {thai} (ห้ามเปลี่ยน)" for _, thai in placeholders.items()]) if placeholders else "ไม่มี"

        prompt = f"""คุณเป็นนักเขียนและบรรณาธิการมืออาชีพ โปรดขัดเกลาการแปลนิยายต่อไปนี้ให้มีสำนวนภาษาที่สวยงาม ลื่นไหล และเป็นธรรมชาติ

## ข้อมูลนิยาย
- ชื่อ: {context.novel_title_th}
- ประเภท: {context.genre}
- โทนเรื่อง: {context.tone}

## รูปแบบสรรพนาม
{self._get_pronoun_instruction(context.pronoun_style)}

## ชื่อที่ห้ามเปลี่ยนแปลง
{protected_names}

{self._build_story_section(context)}## ต้นฉบับภาษาจีน (ใช้ตรวจความหมาย)
{original_text}

## การแปลคร่าว (Literal Translation)
{literal_translation}

---

**คำแนะนำในการขัดเกลา - สำคัญมาก!**
1. ปรับปรุงสำนวนให้เป็นภาษานิยายที่อ่านสนุก ไม่แข็งทื่อ
2. **รักษาชื่อตัวละครและสถานที่ไว้ทุกประการ - ห้ามเปลี่ยนแปลง!**
3. รักษาความหมายตามต้นฉบับไว้ทุกประการ ถ้าการแปลคร่าวผิดหรือตกหล่น ให้แก้ตามต้นฉบับ
4. ถ่ายทอดอารมณ์เท่าที่ต้นฉบับมี ห้ามตัดเนื้อหาออกหรือแต่งเพิ่ม
5. ทำให้บทสนทนามีชีวิตชีวา เหมาะกับบุคลิกตัวละคร
6. ใช้คำเชื่อมที่เหมาะสม เช่น "จึง", "ก็", "แล้ว", "เมื่อ"
7. **ห้ามใช้ภาษาอังกฤษหรืออักษรจีนผสมในข้อความไทย** - ถ้าการแปลคร่าวยังมีอักษรจีน ให้แปลเป็นไทย
8. จัดรูปแบบย่อหน้าให้อ่านง่าย

**ผลลัพธ์:** ขัดเกลาการแปลให้เป็นภาษานิยายที่สวยงาม (ไม่ต้องมีคำอธิบาย):
"""
        return prompt

    def _build_glossary_section(self, terminology: List[TerminologyTerm]) -> str:
        """Build glossary section for prompt"""
        if not terminology:
            return "ไม่มีคำศัพท์เฉพาะที่กำหนด"

        lines = []
        for term in terminology:
            if term.is_word:
                continue
            lines.append(f"- {term.original} → {term.translation}" + (f" ({term.term_type})" if term.term_type else ""))
            if term.description:
                lines.append(f"  หมายเหตุ: {term.description}")
        words = [f"- {term.original} → {term.translation}" for term in terminology if term.is_word]
        if words:
            lines.append("คำทั่วไปของเรื่องนี้ (ใช้คำแปลนี้เมื่อความหมายตรง ปรับให้เข้ากับประโยคได้ ถ้าในประโยคหมายถึงอย่างอื่นให้แปลตามความหมาย):")
            lines += words

        return "\n".join(lines)

    def _build_character_section(self, context: NovelContext) -> str:
        """Build character section for prompt"""
        if not context.main_characters:
            return "ไม่มีข้อมูลตัวละคร"

        lines = []
        for original, thai in context.main_characters:
            lines.append(f"- {original} → {thai}")

        return "\n".join(lines)

    def _build_story_section(self, context: NovelContext) -> str:
        """Who is who and the story so far; nothing when the novel has no notes"""
        if not context.story:
            return ""
        return f"""## บันทึกเรื่อง (จากบทก่อน ๆ และบทนี้)
{context.story}

วิธีใช้บันทึกเรื่อง:
- ใช้เลือกสรรพนาม คำลงท้าย คำเรียกญาติ และดูว่าชื่อไหนเป็นคน สัตว์ หรือสิ่งของ บันทึกที่บอกความสัมพันธ์ชัดเจนสำคัญกว่าการเดาจากคำจีน
- คำเรียกญาติที่บันทึกกำหนดไว้ใน [ ] ให้ใช้ตามนั้นเสมอ แม้คำจีนจะแปลเป็นคำอื่นได้
- ห้ามเพิ่มเรื่องจากบันทึกลงในคำแปล และห้ามเฉลยสิ่งที่ข้อความตรงนั้นยังไม่ได้บอกผู้อ่าน

"""

    def _build_previous_chapters_section(self, chapters: List[ChapterContext], has_story: bool = False) -> str:
        """Build previous chapters context section"""
        if not chapters and has_story:
            return "ดูบันทึกเรื่อง"
        if not chapters:
            return "นี่เป็นบทแรก ไม่มีบริบทก่อนหน้า"

        lines = []
        for ch in chapters[-3:]:  # Last 3 chapters for summary
            lines.append(f"### บท {ch.chapter_number}: {ch.chapter_title}")
            if ch.key_events:
                lines.append(f"เหตุการณ์สำคัญ: {', '.join(ch.key_events)}")
            lines.append(f"ตัวอย่างการแปล: {ch.translated_text[:200]}...")
            lines.append("")

        return "\n".join(lines)

    def _get_pronoun_instruction(self, style: str) -> str:
        """Get pronoun usage instruction"""
        if style == "traditional":
            return """- ตัวละครผู้มีอำนาจ/อาวุโส: ใช้ "ข้า" (แทนตัว), "เจ้า" (แทนผู้อื่น)
- ตัวละครระดับเดียวกัน/เพื่อน: ใช้ "ฉัน" (แทนตัว), "เธอ/คุณ" (แทนผู้อื่น)
- ตัวละครผู้น้อยกว่า: ใช้ "ข้า/ฉัน" (แทนตัว), "ท่าน/อาจารย์" (แทนผู้ใหญ่)"""
        else:
            return """- ใช้สรรพนามสมัยใหม่: "ฉัน" (แทนตัว), "เธอ/คุณ" (แทนผู้อื่น)
- ปรับตามความสัมพันธ์ของตัวละคร"""

    # ==================== TRANSLATION METHODS ====================

    async def translate_with_openai(
        self,
        prompt: str,
        max_tokens: int = MAX_ANSWER_TOKENS,
        model: Optional[str] = None,
        effort: str = "none",
        as_json: bool = False,
    ) -> Tuple[str, int]:
        """Translate using OpenAI GPT. With `as_json` the answer is one JSON object, never a broken one."""
        client = self._get_openai_client()
        response = await client.chat.completions.create(
            messages=[
                {"role": "system", "content": "คุณเป็นนักแปลนิยายมืออาชีพจากจีนเป็นไทย มีประสบการณ์กว่า 20 ปี คุณเข้าใจว่าชื่อตัวละครและสถานที่ต้องแปลให้สอดคล้องและไม่ใช้ภาษาอังกฤษผสม"},
                {"role": "user", "content": prompt}
            ],
            # Lower temperature for consistency
            **openai_chat_params(model or self.openai_model, max_tokens=max_tokens, temperature=0.3, effort=effort),
            **({"response_format": {"type": "json_object"}} if as_json else {}),
            **({"timeout": ANSWER_SECONDS} if effort == "none" else {}),
        )

        return openai_text(response), response.usage.total_tokens

    async def translate_with_gemini(
        self,
        prompt: str,
        max_tokens: int = MAX_ANSWER_TOKENS,
    ) -> Tuple[str, int]:
        """Translate using Google Gemini (new SDK)"""
        client = self._get_gemini_client()

        response = await client.aio.models.generate_content(
            model=self.gemini_model,
            contents=prompt,
            config=genai.types.GenerateContentConfig(
                max_output_tokens=max_tokens + GEMINI_THINKING_ROOM,
                temperature=0.3,
            )
        )

        text = gemini_text(response)
        # Gemini doesn't provide token count directly, estimate
        estimated_tokens = len(prompt) // 4 + len(text) // 4

        return text, estimated_tokens

    async def translate_with_google_translate(
        self,
        text: str,
        source_lang: str = "zh-CN",
        target_lang: str = "th",
    ) -> str:
        """Fallback: Google Translate"""
        # Split into chunks if too long
        max_chars = 4500
        if len(text) > max_chars:
            chunks = []
            current = ""
            for paragraph in text.split("\n\n"):
                if len(current) + len(paragraph) > max_chars:
                    if current:
                        chunks.append(current)
                    current = paragraph
                else:
                    current += "\n\n" + paragraph if current else paragraph
            if current:
                chunks.append(current)

            translated_chunks = [await asyncio.to_thread(translate_passage, chunk, source_lang, target_lang) for chunk in chunks]
            return "\n\n".join(translated_chunks)
        else:
            return await asyncio.to_thread(translate_passage, text, source_lang, target_lang)

    # ==================== MAIN TRANSLATION API ====================

    async def translate_chapter(
        self,
        text: str,
        context: NovelContext,
        terminology: List[TerminologyTerm] = None,
        two_step: bool = True,
    ) -> TranslationResult:
        """
        Translate a chapter with full context awareness.
        
        KEY IMPROVEMENT: Uses placeholder preprocessing to enforce consistent terminology.
        Names are replaced before sending to LLM, preventing inconsistent translations.

        Args:
            text: The chapter text to translate
            context: Full novel context including previous chapters
            terminology: Glossary of terms to use
            two_step: Whether to use two-step translation (literal → polish)

        Returns:
            TranslationResult with translated text and metadata
        """

        # Default terminology to empty list
        if terminology is None:
            terminology = []

        # Clean text first
        cleaned_text = self._clean_source_text(text)

        _, all_names = self._preprocess_terminology_for_llm(cleaned_text, terminology, context.main_characters)
        chunks = self._split_into_chunks(cleaned_text, names=all_names)
        slots = asyncio.Semaphore(CHUNKS_AT_ONCE)
        # Of its own: the check of one chunk may not hold up the polishing of another.
        check_slots = asyncio.Semaphore(CHUNKS_AT_ONCE)
        started = asyncio.get_running_loop().time()

        tasks = [
            asyncio.ensure_future(self._translate_chunk(chunk, context, terminology, two_step, started, slots, check_slots))
            for chunk in chunks
        ]
        try:
            done = await asyncio.gather(*tasks)
        finally:
            for task in tasks:  # After an error the other chunks are of no use
                task.cancel()

        terms_applied = {original: name for chunk in done for original, name in chunk.names.items()}
        fallback_chunks = sum(1 for chunk in done if chunk.fallback_reason)
        unpolished = any(chunk.unpolished for chunk in done)

        final_translation = "\n\n".join(chunk.final for chunk in done)
        checked = quality_checks.merge([chunk.check for chunk in done])
        points = quality_checks.score(checked, fallback_chunks)
        issues = quality_checks.issues(checked)
        if unpolished:
            issues.append("บางช่วงยังไม่ได้เกลาสำนวน")
        if any(chunk.unchecked for chunk in done):
            issues.append(NOT_CHECKED)

        model = self.openai_model if self.provider == LLMProvider.OPENAI else self.gemini_model
        if self.provider == LLMProvider.GOOGLE_TRANSLATE or fallback_chunks == len(chunks):
            model_used = "google-translate"
        elif fallback_chunks:
            model_used = f"{model} + google-translate"
        else:
            model_used = model

        return TranslationResult(
            translated_text=self._format_translated_text(final_translation),
            literal_translation="\n\n".join(chunk.literal for chunk in done),
            polished_translation="\n\n".join(chunk.polished for chunk in done),
            model_used=model_used,
            provider="google_translate" if model_used == "google-translate" else self.provider.value,
            tokens_used=sum(chunk.tokens for chunk in done),
            terms_applied=list(terms_applied),
            quality_score=points,
            grade=quality_checks.grade(points),
            issues=issues,
            incomplete=checked.incomplete,
            unpolished=unpolished,
            total_chunks=len(chunks),
            fallback_chunks=fallback_chunks,
            fallback_reason=next((chunk.fallback_reason for chunk in done if chunk.fallback_reason), ""),
            corrections=[correction for chunk in done for correction in chunk.corrections],
        )

    async def _translate_chunk(
        self,
        chunk: str,
        context: NovelContext,
        terminology: List[TerminologyTerm],
        two_step: bool,
        started: float,
        slots: asyncio.Semaphore,
        check_slots: asyncio.Semaphore,
    ) -> _Chunk:
        # A slot is taken for each step of the model, so every chunk is translated before the first ones are polished.
        _, names = self._preprocess_terminology_for_llm(chunk, terminology, context.main_characters)
        # A novel may have hundreds of terms: the prompt gets those of this chunk, each with the one spelling in use.
        used = {term.original: term for term in terminology if names.get(term.original) == term.translation}
        # What the names leave over: 领域 of 龙神领域 is not a word of its own
        rest = chunk
        for original in sorted(names, key=len, reverse=True):
            rest = rest.replace(original, "\n")
        words = {term.original: term for term in terminology if term.original not in names and term.original in rest}
        # Of all people: a chunk may call someone by the given name only
        short = people_by_short_name(chunk, terminology)
        terminology = list(used.values()) + [term for term in words.values() if term.is_word]

        def result(literal: str, polished: str, final: str = "", **details) -> _Chunk:
            final = mend_names(final or polished, names)
            return _Chunk(literal, polished, final, quality_checks.check_passage(chunk, final, names), names, **details)

        async def checked(polished: str, tokens: int, **details) -> _Chunk:
            """The last step: mistakes in meaning are put right, one by one. Without it the text is still a whole translation."""
            try:
                async with asyncio.timeout_at(started + CHECK_BY_SECONDS), check_slots:
                    final, corrections, check_tokens = await self._proofread(chunk, polished, names, context.story)
            except Exception as e:
                print(f"Checking against the source failed: {type(e).__name__} {failure_code(e)}, keeping the translation as it is")
                return result(literal, polished, tokens=tokens + getattr(e, "tokens", 0), unchecked=True, **details)
            return result(literal, polished, final, tokens=tokens + check_tokens, corrections=corrections, **details)

        async def google() -> str:
            async with asyncio.timeout_at(started + GOOGLE_BY_SECONDS):
                return await self._google_translate_chunk(chunk, context, terminology)

        if self.provider == LLMProvider.GOOGLE_TRANSLATE:
            literal = await google()
            return result(literal, literal)
        try:
            async with asyncio.timeout_at(started + TRANSLATE_BY_SECONDS), slots:
                literal, tokens = await self._literal_translation(chunk, context, terminology, short)
        except Exception as e:
            print(f"LLM translation failed: {type(e).__name__} {failure_code(e)}, falling back to Google Translate")
            # An error here ends the chapter: untranslated text must not pass for a translation.
            literal = await google()
            return result(literal, literal, tokens=getattr(e, "tokens", 0), fallback_reason=failure_code(e))
        if not two_step:
            return await checked(literal, tokens)
        try:
            async with asyncio.timeout_at(started + POLISH_BY_SECONDS), slots:
                polished, polish_tokens = await self._polish(literal, chunk, context, terminology)
            tokens += polish_tokens
            if quality_checks.is_too_short(chunk, polished) and not quality_checks.is_too_short(chunk, literal):
                raise IncompleteAnswer("Polishing dropped part of the text")
        except Exception as e:
            # The literal translation is complete: keep it instead of starting over.
            print(f"Polishing failed: {type(e).__name__} {failure_code(e)}, keeping the literal translation")
            return await checked(literal, tokens + getattr(e, "tokens", 0), unpolished=True)
        return await checked(polished, tokens)

    async def _ask_model(
        self, prompt: str, openai_model: Optional[str] = None, effort: str = "none", as_json: bool = False
    ) -> Tuple[str, int]:
        if self.provider == LLMProvider.OPENAI:
            wanted = {"as_json": True} if as_json else {}
            return await self.translate_with_openai(prompt, model=openai_model, effort=effort, **wanted)
        return await self.translate_with_gemini(prompt)

    async def _proofread(
        self, source: str, translation: str, names: Dict[str, str], story: str
    ) -> Tuple[str, List[proofreader.Correction], int]:
        """The translation with its mistakes in meaning put right, what was changed, and the tokens it took."""
        prompt = proofreader.build_prompt(source, translation, names, story)
        async with asyncio.timeout(ONE_CHECK_SECONDS):
            answer, tokens = await self._ask_model(prompt, OPENAI_CHECK_MODEL, OPENAI_CHECK_EFFORT)
        try:
            found = proofreader.read_corrections(answer)
        except IncompleteAnswer as e:
            e.tokens = tokens
            raise
        final, corrections = proofreader.apply_corrections(translation, source, found, names.values())
        return final, corrections, tokens

    async def _literal_translation(
        self,
        chunk: str,
        context: NovelContext,
        terminology: List[TerminologyTerm],
        short: Optional[Dict[str, Tuple[str, str]]] = None,
    ) -> Tuple[str, int]:
        """First pass. An answer cut off at the token limit is asked for again in halves."""
        # Known names become [[หยุนเช่อ]] before the model sees them
        text, names = self._preprocess_terminology_for_llm(chunk, terminology, context.main_characters)
        prompt = self._build_literal_translation_prompt(text, context, terminology, names, short)
        try:
            answer, tokens = await self._ask_model(prompt)
        except IncompleteAnswer as e:
            parts = self._split_into_chunks(chunk, max_chars=len(chunk) // 2 + 1, names=names)
            # A chunk made of names alone may not get smaller
            if len(chunk) < MIN_CHUNK_CHARS * 2 or len(parts) < 2:
                raise
            answers = []
            tokens = e.tokens
            for part in parts:
                try:
                    part_answer, part_tokens = await self._literal_translation(part, context, terminology, short)
                except Exception as part_error:
                    part_error.tokens = getattr(part_error, "tokens", 0) + tokens
                    raise
                answers.append(part_answer)
                tokens += part_tokens
            return "\n\n".join(answers), tokens
        return self._postprocess_terminology_from_llm(answer, names), tokens

    async def _polish(
        self,
        literal: str,
        chunk: str,
        context: NovelContext,
        terminology: List[TerminologyTerm],
    ) -> Tuple[str, int]:
        """Second pass: better Thai, checked against the source."""
        text, names = self._preprocess_terminology_for_llm(chunk, terminology, context.main_characters)
        answer, tokens = await self._ask_model(self._build_polishing_prompt(literal, context, text, names))
        return self._postprocess_terminology_from_llm(answer, names), tokens

    async def _google_translate_chunk(
        self,
        chunk: str,
        context: NovelContext,
        terminology: List[TerminologyTerm],
    ) -> str:
        text, names = self._preprocess_terminology_for_llm(chunk, terminology, context.main_characters)
        translated = await self.translate_with_google_translate(text)
        if not translated:
            raise RuntimeError("Google Translate returned no text")
        return self._postprocess_terminology_from_llm(translated, names)

    async def translate_text(
        self,
        text: str,
        source_lang: str = "zh",
        target_lang: str = "th",
        context: Optional[NovelContext] = None,
        terminology: Optional[List[TerminologyTerm]] = None,
    ) -> TranslationResult:
        """
        Simple translation API for backward compatibility.
        """
        if context is None:
            # Create minimal context
            context = NovelContext(
                novel_title="Unknown",
                novel_title_th="ไม่ทราบชื่อ",
                author="",
                genre="fantasy",
                tone="neutral",
                main_characters=[],
                terminology=terminology or [],
                previous_chapters=[],
                pronoun_style="traditional",
            )

        return await self.translate_chapter(
            text=text,
            context=context,
            terminology=terminology or [],
            two_step=True,
        )

    # ==================== HELPER METHODS ====================

    def _clean_source_text(self, text: str) -> str:
        """Clean source text before translation"""
        # Remove UI artifacts
        cleanup_patterns = [
            r'快捷键.*',
            r'[\ufeff\u200b]',
            r'返回顶部',
            r'章节错误',
            r'点此举报',
            r'手机阅读',
            r'加入书架',
            r'上一章',
            r'下一章',
            r'返回目录',
        ]

        result = drop_site_lines(text)
        for pattern in cleanup_patterns:
            result = re.sub(pattern, '', result)

        # Clean whitespace
        result = re.sub(r'\n{3,}', '\n\n', result)
        result = re.sub(r' {2,}', ' ', result)

        return result.strip()

    def _split_into_chunks(
        self, text: str, max_chars: int = MAX_CHUNK_CHARS, names: Iterable[str] = ()
    ) -> List[str]:
        """Split text into chunks of about max_chars, at the best place each part has, never inside a name."""
        # Each name is one character while the text is cut (a private one, so no text has it), longest name first.
        marks = {chr(0xF0000 + i): name for i, name in enumerate(sorted(set(names), key=len, reverse=True))}
        for mark, name in marks.items():
            text = text.replace(name, mark)

        def split(part: str, level: int) -> List[str]:
            if len(part) <= max_chars:
                return [part]
            if level == len(_CUT_POINTS):
                return [part[i:i + max_chars] for i in range(0, len(part), max_chars)]
            pieces: List[str] = []
            for piece in re.split(_CUT_POINTS[level], part):
                if pieces and len(pieces[-1]) + len(piece) <= max_chars:
                    pieces[-1] += piece
                elif piece:
                    pieces.append(piece)
            return [small for piece in pieces for small in split(piece, level + 1)]

        chunks = [chunk.strip() for chunk in split(text, 0) if chunk.strip()] or [text]
        for mark, name in marks.items():
            chunks = [chunk.replace(mark, name) for chunk in chunks]
        return chunks

    def _apply_terminology_replacements(
        self,
        text: str,
        terminology: List[TerminologyTerm],
        applied: List[str],
    ) -> str:
        """Apply terminology replacements to ensure consistency (legacy method)"""
        result = text

        for term in terminology:
            # Check if original term appears in text
            if term.original in result or term.translation in result:
                applied.append(term.original)

        return result

    def _format_translated_text(self, text: str) -> str:
        """Format translated text for better readability"""
        # Add paragraph breaks for dialogue
        lines = text.split("\n")
        formatted_lines = []

        for line in lines:
            line = line.strip()
            if not line:
                continue

            # Check if this is dialogue
            if line.startswith('"') or line.startswith('"') or line.startswith('「'):
                formatted_lines.append("")  # Add blank line before dialogue
                formatted_lines.append(line)
            else:
                formatted_lines.append(line)

        result = "\n".join(formatted_lines)
        result = re.sub(r'\n{3,}', '\n\n', result)

        return result


# ==================== TERMINOLOGY MANAGER ====================

class TerminologyManager:
    """Manage terminology for consistent translation"""

    # Names spelled out by rule (phonetic) are left out: the AI does better with a title such as 冰凰少女.
    KNOWN_TERMINOLOGY: Dict[str, Dict[str, TerminologyTerm]] = dict.fromkeys(
        AGAINST_THE_GODS,
        {
            original: TerminologyTerm(
                original, info["translation"], info["type"], info["description"], is_word=info["is_word"]
            )
            for original, info in load_all_glossaries().items()
            if info["confidence"] != "phonetic"
        },
    )

    def __init__(self):
        self._novel_terms: Dict[str, List[TerminologyTerm]] = {}

    def get_terminology(self, novel_id: str) -> List[TerminologyTerm]:
        """Get terminology for a novel"""
        if novel_id in self.KNOWN_TERMINOLOGY:
            return list(self.KNOWN_TERMINOLOGY[novel_id].values())

        if novel_id in self._novel_terms:
            return self._novel_terms[novel_id]

        return []

    def add_term(self, novel_id: str, term: TerminologyTerm):
        """Add a term to the novel's terminology"""
        if novel_id not in self._novel_terms:
            self._novel_terms[novel_id] = []

        # Check if term already exists
        for existing in self._novel_terms[novel_id]:
            if existing.original == term.original:
                existing.translation = term.translation
                existing.description = term.description
                return

        self._novel_terms[novel_id].append(term)

    def extract_terms_from_text(
        self,
        text: str,
        novel_id: str,
        existing_terms: List[TerminologyTerm],
    ) -> List[TerminologyTerm]:
        """Extract potential terms from text using frequency analysis"""
        # Chinese character pattern (2-4 chars, likely names)
        chinese_pattern = re.compile(r'[\u4e00-\u9fff]{2,4}')
        matches = chinese_pattern.findall(text)

        # Count frequency
        from collections import Counter
        freq = Counter(matches)

        new_terms = []
        existing_originals = {t.original for t in existing_terms}

        # Skip common words
        skip_words = {
            '的话', '虽然', '但是', '这个', '那个', '不是', '没有',
            '已经', '可以', '什么', '因为', '所以', '如果', '只是',
            '还是', '但是', '而且', '或者', '不过', '虽然', '即使',
        }

        for term, count in freq.most_common(30):
            if term in existing_originals or term in skip_words:
                continue

            if count >= 2:
                # Try to determine type
                term_type = "unknown"
                if any(c in term for c in ['帝', '王', '皇', '神', '仙', '魔']):
                    term_type = "title"
                elif any(c in term for c in ['山', '海', '城', '域', '界', '宫']):
                    term_type = "location"
                elif any(c in term for c in ['剑', '刀', '枪', '鼎', '珠']):
                    term_type = "item"

                new_terms.append(TerminologyTerm(
                    original=term,
                    translation="",  # Will be translated later
                    term_type=term_type,
                    description=f"Appears {count} times",
                    confidence=0.5,
                ))

        return new_terms


# ==================== CONTEXT MANAGER ====================

class ContextManager:
    """Manage translation context across chapters"""

    def __init__(self, max_context_chapters: int = 10):
        self.max_context_chapters = max_context_chapters
        self._novel_contexts: Dict[str, NovelContext] = {}

    def get_context(self, novel_id: str) -> Optional[NovelContext]:
        """Get context for a novel"""
        return self._novel_contexts.get(novel_id)

    def initialize_context(
        self,
        novel_id: str,
        title: str,
        title_th: str,
        author: str,
        genre: str = "fantasy",
        tone: str = "dark",
    ) -> NovelContext:
        """Initialize context for a new novel"""
        context = NovelContext(
            novel_title=title,
            novel_title_th=title_th,
            author=author,
            genre=genre,
            tone=tone,
            main_characters=[],
            terminology=[],
            previous_chapters=[],
            pronoun_style="traditional",
        )
        self._novel_contexts[novel_id] = context
        return context

    def add_chapter_context(
        self,
        novel_id: str,
        chapter_number: int,
        chapter_title: str,
        source_text: str,
        translated_text: str,
        key_events: List[str] = None,
    ):
        """Add a chapter to the context"""
        context = self._novel_contexts.get(novel_id)
        if not context:
            return

        chapter_ctx = ChapterContext(
            chapter_number=chapter_number,
            chapter_title=chapter_title,
            source_text=source_text[:1000],  # Store first 1000 chars
            translated_text=translated_text[:1000],
            key_events=key_events or [],
        )

        context.previous_chapters.append(chapter_ctx)

        # Keep only last N chapters
        if len(context.previous_chapters) > self.max_context_chapters:
            context.previous_chapters = context.previous_chapters[-self.max_context_chapters:]

    def update_characters(
        self,
        novel_id: str,
        characters: List[Tuple[str, str]],
    ):
        """Update character list"""
        context = self._novel_contexts.get(novel_id)
        if context:
            context.main_characters = characters

    def update_terminology(
        self,
        novel_id: str,
        terminology: List[TerminologyTerm],
    ):
        """Update terminology"""
        context = self._novel_contexts.get(novel_id)
        if context:
            context.terminology = terminology


# ==================== FACTORY ====================

def create_translator(
    provider: str = "openai",
    model: str = None,
) -> AgenticTranslator:
    """Factory function to create a translator"""

    provider_enum = LLMProvider.OPENAI if provider.lower() == "openai" else LLMProvider.GEMINI

    return AgenticTranslator(
        provider=provider_enum,
        model_name=model,
    )
