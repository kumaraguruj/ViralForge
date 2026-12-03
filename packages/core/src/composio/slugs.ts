/** Composio tool slugs used by slice 1. Verified against the live registry on 2026-12-03. */
export const SLUGS = {
  ytMostPopular: "YOUTUBE_LIST_MOST_POPULAR_VIDEOS",
  ytVideoDetails: "YOUTUBE_GET_VIDEO_DETAILS_BATCH",
  ytCategories: "YOUTUBE_LIST_VIDEO_CATEGORIES",
  ytListChannels: "YOUTUBE_LIST_CHANNELS",
  ytUpload: "YOUTUBE_MULTIPART_UPLOAD_VIDEO",
  ytUpdateVideo: "YOUTUBE_UPDATE_VIDEO",
  ytUpdateThumbnail: "YOUTUBE_UPDATE_THUMBNAIL",
  elevenTts: "ELEVENLABS_TEXT_TO_SPEECH",
} as const;

export const SLICE1_SLUGS: readonly string[] = Object.values(SLUGS);
