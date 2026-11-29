/** 16 kHz mono 16-bit PCM. Live chunks and optional full-pass WAV use this rate. */
export const WAV_SAMPLE_RATE_HZ = 16_000;
export const WAV_BYTES_PER_SAMPLE = 2;
export const WAV_CHANNEL_COUNT = 1;
export const WAV_BYTES_PER_SECOND = WAV_SAMPLE_RATE_HZ * WAV_BYTES_PER_SAMPLE * WAV_CHANNEL_COUNT;

/** Extra bytes for a WAV header and small extra chunks. */
export const WAV_CONTAINER_HEADROOM_BYTES = 8_192;

export const LIVE_CHUNK_MAX_SECONDS = 15;
export const LIVE_CHUNK_MAX_BYTES =
  LIVE_CHUNK_MAX_SECONDS * WAV_BYTES_PER_SECOND + WAV_CONTAINER_HEADROOM_BYTES;

export const FULL_PASS_MAX_SECONDS = 3 * 60;

/**
 * Speech-rate MP3 is about 64 kbps. 96 kbps leaves headroom for VBR spikes
 * without accepting music-sized files.
 */
export const SPEECH_MP3_BITS_PER_SECOND = 96_000;
export const FULL_PASS_MP3_MAX_BYTES = (FULL_PASS_MAX_SECONDS * SPEECH_MP3_BITS_PER_SECOND) / 8;
export const FULL_PASS_WAV_MAX_BYTES =
  FULL_PASS_MAX_SECONDS * WAV_BYTES_PER_SECOND + WAV_CONTAINER_HEADROOM_BYTES;

/** Full pass allows MP3 or WAV. The byte cap is the larger of the two. */
export const FULL_PASS_MAX_BYTES = FULL_PASS_WAV_MAX_BYTES;

/** Spoken reply, capped at two minutes of 16 kHz mono WAV. */
export const VOICE_MAX_SECONDS = 2 * 60;
export const VOICE_MAX_BYTES = VOICE_MAX_SECONDS * WAV_BYTES_PER_SECOND + WAV_CONTAINER_HEADROOM_BYTES;

/**
 * A 20-minute visit at a fast 180 words per minute and 8 characters a word is
 * 28_800 characters. Doubling that covers two speakers and Hinglish, and
 * 80_000 leaves headroom so a real visit still fits.
 */
export const TRANSCRIPT_MAX_CHARS = 80_000;
export const TRANSCRIPT_MAX_SEGMENTS = 400;
export const SEGMENT_TEXT_MAX_CHARS = 2_000;
export const VISIT_MAX_MS = 20 * 60 * 1000;
export const FULL_PASS_MAX_MS = FULL_PASS_MAX_SECONDS * 1000;

export const TEXT_MAX_CHARS = 4_000;
export const SHORT_TEXT_MAX_CHARS = 400;
export const TITLE_MAX_CHARS = 200;
export const SUMMARY_MAX_CHARS = 800;
export const QUOTE_MAX_CHARS = 500;

export const HINT_MAX_COUNT = 40;
export const HINT_MAX_CHARS = 80;
export const CONVERSATION_MAX_TURNS = 40;
export const KNOWN_MEDICINE_MAX = 40;

export const ID_MAX_CHARS = 80;
export const HISTORY_ENTRY_MAX = 80;
export const HISTORY_MEDICINE_MAX = 40;
export const HISTORY_ALLERGY_MAX = 30;
export const HISTORY_VISIT_MAX = 20;
export const HISTORY_CHECKIN_MAX = 90;
export const BRIEF_ITEM_MAX = 40;
export const CANDIDATE_MAX = 8;
export const GENERIC_NAME_MAX = 8;
export const SOURCE_MAX = 8;
/** Clash data is per medicine pair, so 20 generics already make 190 pairs. */
export const CLASH_MAX = 200;
export const THEME_MAX = 8;
export const THEME_MAX_CHARS = 80;
export const OBSERVATION_MAX = 12;

export const URL_MAX_CHARS = 500;
export const ISO_YEAR_MIN = 1900;
export const ISO_YEAR_MAX = 2100;
export const SOURCE_YEAR_MIN = 1800;
export const SOURCE_YEAR_MAX = 2100;
export const RETRY_AFTER_MAX_SECONDS = 86_400;
export const ERROR_MESSAGE_MAX_CHARS = 200;

/** Shown with every research summary. The summary itself is not advice. */
export const RESEARCH_FRAMING = "Discuss this with your doctor. This is not a diagnosis.";
