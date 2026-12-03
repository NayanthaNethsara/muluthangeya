import { YouTubeVideoMetadata } from "@/types";

export interface SampleRecipeVideo {
  videoId: string;
  label: string;
  url: string;
  title: string;
  channelName: string;
  channelUrl: string;
  durationEstimate: string;
}

export const SAMPLE_RECIPE_VIDEOS: SampleRecipeVideo[] = [
  {
    videoId: "bJUiWdM__Qw",
    label: "Pasta Aglio e Olio",
    url: "https://www.youtube.com/watch?v=bJUiWdM__Qw",
    title: "Pasta Aglio e Olio (Garlic & Olive Oil Spaghetti)",
    channelName: "Babish Culinary Universe",
    channelUrl: "https://www.youtube.com/@babishculinaryuniverse",
    durationEstimate: "05:42",
  },
  {
    videoId: "4k6q8h6-S6I",
    label: "Herb Butter Pan-Seared Salmon",
    url: "https://www.youtube.com/watch?v=4k6q8h6-S6I",
    title: "Crispy Skin Pan-Seared Salmon with Garlic Herb Butter",
    channelName: "Andy Cooks",
    channelUrl: "https://www.youtube.com/@andy_cooks",
    durationEstimate: "06:15",
  },
  {
    videoId: "u54aQPzwbWc",
    label: "Roast Garlic Herb Chicken",
    url: "https://www.youtube.com/watch?v=u54aQPzwbWc",
    title: "Juicy Oven-Roasted Garlic & Herb Chicken Thighs",
    channelName: "Food Wishes",
    channelUrl: "https://www.youtube.com/@foodwishes",
    durationEstimate: "07:10",
  },
];

export function formatTimestamp(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

export function buildYouTubeTimestampUrl(
  videoId: string,
  timestampSeconds: number
): string {
  const safeSeconds = Math.max(0, Math.floor(timestampSeconds));
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&t=${safeSeconds}s`;
}

export function extractYouTubeVideoId(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) {
    return null;
  }

  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(normalized);
    const host = parsed.hostname
      .replace(/^www\./i, "")
      .replace(/^m\./i, "")
      .toLowerCase();

    let videoId: string | null = null;
    if (host === "youtu.be") {
      videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
    } else if (
      host === "youtube.com" ||
      host === "youtube-nocookie.com" ||
      host.endsWith(".youtube.com")
    ) {
      const vParam = parsed.searchParams.get("v");
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) {
        videoId = vParam;
      } else {
        const parts = parsed.pathname.split("/").filter(Boolean);
        if (
          parts.length >= 2 &&
          ["shorts", "embed", "live", "v"].includes(parts[0])
        ) {
          videoId = parts[1];
        }
      }
    }
    return videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : null;
  } catch {
    return null;
  }
}

export function buildYouTubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

export function getThumbnailPair(videoId: string): {
  thumbnailUrl: string;
  fallbackThumbnailUrl: string;
} {
  const encodedId = encodeURIComponent(videoId);
  return {
    thumbnailUrl: `https://i.ytimg.com/vi/${encodedId}/maxresdefault.jpg`,
    fallbackThumbnailUrl: `https://i.ytimg.com/vi/${encodedId}/hqdefault.jpg`,
  };
}

export async function fetchYouTubeVideoMetadata(
  videoId: string,
  rawUrl?: string
): Promise<YouTubeVideoMetadata> {
  const preset = SAMPLE_RECIPE_VIDEOS.find((item) => item.videoId === videoId);
  const { thumbnailUrl, fallbackThumbnailUrl } = getThumbnailPair(videoId);
  const canonicalWatchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 3200);

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      canonicalWatchUrl
    )}&format=json`;
    const response = await fetch(oembedUrl, { signal: controller.signal });
    window.clearTimeout(timeoutId);

    if (response.ok) {
      const data = (await response.json()) as {
        title?: string;
        author_name?: string;
        author_url?: string;
      };
      return {
        videoId,
        originalUrl: rawUrl?.trim() || canonicalWatchUrl,
        title:
          data.title || preset?.title || `Culinary Recipe Video (${videoId})`,
        channelName:
          data.author_name || preset?.channelName || "YouTube Culinary Creator",
        channelUrl: data.author_url || preset?.channelUrl || canonicalWatchUrl,
        thumbnailUrl,
        fallbackThumbnailUrl,
        durationEstimate: preset?.durationEstimate,
      };
    }
  } catch {
    window.clearTimeout(timeoutId);
  }

  if (preset) {
    return {
      videoId,
      originalUrl: rawUrl?.trim() || preset.url,
      title: preset.title,
      channelName: preset.channelName,
      channelUrl: preset.channelUrl,
      thumbnailUrl,
      fallbackThumbnailUrl,
      durationEstimate: preset.durationEstimate,
    };
  }

  return {
    videoId,
    originalUrl: rawUrl?.trim() || canonicalWatchUrl,
    title: "YouTube Culinary Recipe Video",
    channelName: "YouTube Creator",
    channelUrl: canonicalWatchUrl,
    thumbnailUrl,
    fallbackThumbnailUrl,
  };
}
