/** Normalized data model the grid renders. Built from X's GraphQL "URT" timeline JSON. */

export interface UserRef {
  id: string;
  name: string;
  handle: string;
  avatar: string;
  verified: 'none' | 'blue' | 'business' | 'government';
  protected: boolean;
}

export type TextPart =
  | { t: 'text'; text: string }
  | { t: 'link'; text: string; href: string }
  | { t: 'mention'; text: string; handle: string }
  | { t: 'hashtag'; text: string; tag: string }
  | { t: 'cashtag'; text: string; symbol: string };

export interface MediaVariant {
  url: string;
  bitrate: number;
}

export interface Media {
  kind: 'photo' | 'video' | 'gif';
  /** Photo URL without size suffix, or the video poster. */
  url: string;
  width: number;
  height: number;
  alt?: string;
  /** mp4 variants, best first (video/gif only). */
  variants?: MediaVariant[];
  durationMs?: number;
}

export interface LinkCard {
  url: string;
  title?: string;
  description?: string;
  domain?: string;
  image?: { url: string; width: number; height: number };
  large: boolean;
}

export interface Poll {
  choices: { label: string; count: number }[];
  endsAt?: number;
  final: boolean;
}

export interface Post {
  id: string;
  author: UserRef;
  createdAt: number;
  text: TextPart[];
  /** Plain text, used for height estimation and search. */
  plain: string;
  isLong: boolean;
  lang?: string;
  media: Media[];
  quote?: Post | { tombstone: string };
  card?: LinkCard;
  poll?: Poll;
  replyToHandle?: string;
  replyToId?: string;
  counts: {
    replies: number;
    reposts: number;
    likes: number;
    quotes: number;
    bookmarks: number;
    views?: number;
  };
  viewer: { liked: boolean; reposted: boolean; bookmarked: boolean };
  communityNote?: string;
}

/** One card in the grid: a single post, or a short conversation thread. */
export interface FeedItem {
  /** Stable key, derived from the main post id. */
  key: string;
  /** Post ids shown in this item (originals, not repost wrappers). */
  postIds: string[];
  /** 1 post, or a thread in reading order (main post last). */
  posts: Post[];
  repostedBy?: UserRef;
  /** e.g. "Alice liked", "Followed by Bob". */
  context?: string;
}

export interface ParsedTimeline {
  items: FeedItem[];
  topCursor?: string;
  bottomCursor?: string;
  /** X's "Show N posts" alert, if the response carried one. */
  alert?: { count?: number; avatars: string[] };
  /** Entries we skipped (promoted, who-to-follow, unknown). For the debug panel. */
  skipped: number;
  errors: string[];
}
