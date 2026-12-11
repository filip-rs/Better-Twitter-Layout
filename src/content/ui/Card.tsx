import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { ActionKind } from '../../shared/frames';
import type { FeedItem, LinkCard, Poll, Post, TextPart, UserRef } from '../timeline/model';
import { useUi } from './context';
import { compact, fullTime, relTime } from './format';
import {
  IconBookmark,
  IconChevron,
  IconExternal,
  IconHeart,
  IconReply,
  IconRepost,
  IconViews,
  VerifiedBadge,
} from './icons';
import { XpBadge } from './XPosed';
import { MediaGrid } from './Media';
import { ThreadFrame } from './Thread';

const profilePath = (u: { handle: string }) => `/${u.handle}`;
const statusPath = (p: Post) => `/${p.author.handle}/status/${p.id}`;

/** Internal link: real href (middle-click works), SPA navigation on plain click. */
function XLink({ path, class: cls, children, title }: { path: string; class?: string; children: JSX.Element | string | (JSX.Element | string)[]; title?: string }) {
  const ui = useUi();
  return (
    <a
      class={cls}
      href={path}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        ui.go(path);
      }}
    >
      {children}
    </a>
  );
}

function Text({ parts, long }: { parts: TextPart[]; long: boolean }) {
  const [open, setOpen] = useState(false);
  if (!parts.length) return null;
  const clampable = long || parts.reduce((n, p) => n + p.text.length, 0) > 700;
  return (
    <>
      <div class={`ptext ${clampable && !open ? 'clamped' : ''}`} dir="auto">
        {parts.map((p, i) => {
          switch (p.t) {
            case 'text':
              return p.text;
            case 'link':
              return (
                <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" title={p.href} onClick={(e) => e.stopPropagation()}>
                  {p.text}
                </a>
              );
            case 'mention':
              return (
                <XLink key={i} path={`/${p.handle}`}>
                  {p.text}
                </XLink>
              );
            case 'hashtag':
              return (
                <XLink key={i} path={`/hashtag/${encodeURIComponent(p.tag)}?src=hashtag_click`}>
                  {p.text}
                </XLink>
              );
            case 'cashtag':
              return (
                <XLink key={i} path={`/search?q=%24${encodeURIComponent(p.symbol)}&src=cashtag_click`}>
                  {p.text}
                </XLink>
              );
          }
        })}
      </div>
      {clampable && (
        <button
          class="more"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(!open);
          }}
        >
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </>
  );
}

function Head({ post, small }: { post: Post; small?: boolean }) {
  const a = post.author;
  return (
    <div class="phead">
      {small && <img src={a.avatar} alt="" loading="lazy" />}
      <XLink class="pname" path={profilePath(a)}>
        {a.name}
      </XLink>
      {a.verified !== 'none' && <VerifiedBadge kind={a.verified} />}
      <XLink class="phandle" path={profilePath(a)}>{`@${a.handle}`}</XLink>
      {!small && <XpBadge postId={post.id} />}
      <span class="dot">·</span>
      <XLink class="ptime" path={statusPath(post)} title={fullTime(post.createdAt)}>
        {relTime(post.createdAt)}
      </XLink>
    </div>
  );
}

function LinkCardView({ card }: { card: LinkCard }) {
  const ratio = card.image ? Math.max(1.2, Math.min(2.4, card.image.width / card.image.height)) : 1.91;
  return (
    <a class={`lcard ${card.large ? 'large' : 'small'}`} href={card.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
      {card.image && (
        <div class="lc-img" style={card.large ? { aspectRatio: String(ratio) } : undefined}>
          <img src={card.image.url} alt="" loading="lazy" />
        </div>
      )}
      <div class="lc-meta">
        {card.domain && <div class="lc-domain">{card.domain}</div>}
        {card.title && <div class="lc-title">{card.title}</div>}
        {card.description && !card.large && <div class="lc-desc">{card.description}</div>}
      </div>
    </a>
  );
}

function PollView({ poll }: { poll: Poll }) {
  const total = poll.choices.reduce((n, c) => n + c.count, 0);
  const max = Math.max(...poll.choices.map((c) => c.count));
  const ended = poll.final || (poll.endsAt !== undefined && poll.endsAt < Date.now());
  return (
    <div class="poll">
      {poll.choices.map((c) => {
        const pct = total ? Math.round((c.count / total) * 100) : 0;
        return (
          <div class={`poll-row ${c.count === max && total ? 'lead' : ''}`} key={c.label}>
            <div class="bar" style={{ width: `${pct}%` }} />
            <span>{c.label}</span>
            <span>{pct}%</span>
          </div>
        );
      })}
      <div class="poll-meta">
        {compact(total) || 0} votes · {ended ? 'Final results' : 'Vote by opening the thread'}
      </div>
    </div>
  );
}

function QuoteView({ quote, itemKey }: { quote: NonNullable<Post['quote']>; itemKey: string }) {
  const ui = useUi();
  if ('tombstone' in quote) return <div class="tombstone">{quote.tombstone}</div>;
  return (
    <div
      class="quote"
      onClick={(e) => {
        e.stopPropagation();
        ui.expand(itemKey, quote.id);
      }}
    >
      <Head post={quote} small />
      <Text parts={quote.text} long={false} />
      <MediaGrid media={quote.media} onPlayExternally={() => ui.expand(itemKey, quote.id)} />
    </div>
  );
}

function Actions({ post, item, expanded }: { post: Post; item: FeedItem; expanded: boolean }) {
  const ui = useUi();
  const [busy, setBusy] = useState<ActionKind | null>(null);

  const toggle = (kind: ActionKind) => async (e: Event) => {
    e.stopPropagation();
    if (busy) return;
    const field = kind === 'like' ? 'liked' : kind === 'retweet' ? 'reposted' : 'bookmarked';
    const count = kind === 'like' ? 'likes' : kind === 'retweet' ? 'reposts' : 'bookmarks';
    const value = !post.viewer[field];
    const apply = (v: boolean) =>
      ui.store.updatePost(post.id, (p) => {
        if (p.viewer[field] === v) return;
        p.viewer[field] = v;
        p.counts[count] = Math.max(0, p.counts[count] + (v ? 1 : -1));
      });
    apply(value);
    setBusy(kind);
    try {
      await ui.worker.run(kind, post.id, value);
    } catch (err) {
      apply(!value);
      ui.toast(`Couldn't ${value ? '' : 'undo '}${kind === 'retweet' ? 'repost' : kind}: ${(err as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div class="actions">
      <button
        class="act reply"
        title="Reply"
        onClick={(e) => {
          e.stopPropagation();
          ui.expand(item.key, post.id, true);
        }}
      >
        <IconReply size={18} />
        <span>{compact(post.counts.replies)}</span>
      </button>
      <button class={`act repost ${post.viewer.reposted ? 'on' : ''} ${busy === 'retweet' ? 'pending' : ''}`} title={post.viewer.reposted ? 'Undo repost' : 'Repost'} onClick={toggle('retweet')}>
        <IconRepost size={18} />
        <span>{compact(post.counts.reposts)}</span>
      </button>
      <button class={`act like ${post.viewer.liked ? 'on' : ''} ${busy === 'like' ? 'pending' : ''}`} title={post.viewer.liked ? 'Unlike' : 'Like'} onClick={toggle('like')}>
        <IconHeart size={18} filled={post.viewer.liked} />
        <span>{compact(post.counts.likes)}</span>
      </button>
      <span class="act views" title="Views">
        <IconViews size={18} />
        <span>{compact(post.counts.views)}</span>
      </span>
      <button class={`act bookmark ${post.viewer.bookmarked ? 'on' : ''} ${busy === 'bookmark' ? 'pending' : ''}`} title={post.viewer.bookmarked ? 'Remove bookmark' : 'Bookmark'} onClick={toggle('bookmark')}>
        <IconBookmark size={18} filled={post.viewer.bookmarked} />
      </button>
      <button
        class="act toggle"
        title={expanded ? 'Hide replies' : 'Show replies here'}
        onClick={(e) => {
          e.stopPropagation();
          if (expanded) ui.collapse();
          else ui.expand(item.key, post.id);
        }}
      >
        <IconChevron size={18} up={expanded} />
      </button>
      <button
        class="act"
        title="Open on X"
        onClick={(e) => {
          e.stopPropagation();
          ui.go(statusPath(post));
        }}
      >
        <IconExternal size={17} />
      </button>
    </div>
  );
}

function PostView({ post, item, threaded, expanded }: { post: Post; item: FeedItem; threaded: boolean; expanded: boolean }) {
  const ui = useUi();
  const showReplying = post.replyToHandle && (item.posts.length === 1 || item.posts[0] === post);
  return (
    <div class={`post ${threaded ? 'threaded' : ''}`}>
      <XLink path={profilePath(post.author)}>
        <img class="avatar" src={post.author.avatar} alt="" loading="lazy" />
      </XLink>
      <div class="pbody">
        <Head post={post} />
        {showReplying && (
          <div class="replying">
            Replying to <XLink path={`/${post.replyToHandle}`}>{`@${post.replyToHandle}`}</XLink>
          </div>
        )}
        <Text parts={post.text} long={post.isLong} />
        <MediaGrid media={post.media} onPlayExternally={() => ui.expand(item.key, post.id)} />
        {post.poll && <PollView poll={post.poll} />}
        {post.card && !post.media.length && !post.quote && <LinkCardView card={post.card} />}
        {post.quote && <QuoteView quote={post.quote} itemKey={item.key} />}
        {post.communityNote && (
          <div class="note">
            <b>Readers added context</b>
            {post.communityNote}
          </div>
        )}
        <Actions post={post} item={item} expanded={expanded} />
      </div>
    </div>
  );
}

function Context({ item }: { item: FeedItem }) {
  if (item.repostedBy) {
    const u: UserRef = item.repostedBy;
    return (
      <div class="ctx">
        <IconRepost size={14} />
        <XLink path={profilePath(u)}>{`${u.name} reposted`}</XLink>
      </div>
    );
  }
  if (item.context) return <div class="ctx">{item.context}</div>;
  return null;
}

export function Card({ item, dim, highlight = false }: { item: FeedItem; dim: boolean; highlight?: boolean }) {
  const ui = useUi();
  const exp = ui.expanded && ui.expanded.itemKey === item.key ? ui.expanded : null;
  const main = item.posts[item.posts.length - 1];

  const onClick = (e: MouseEvent) => {
    if (window.getSelection()?.toString()) return; // selecting text, not clicking
    const t = e.target as HTMLElement;
    if (t.closest('a, button, video, .thread')) return;
    if (exp) ui.collapse();
    else ui.expand(item.key, main.id);
  };

  return (
    <div class={`card ${dim ? 'dim' : ''} ${exp ? 'expanded' : ''} ${highlight ? 'xp-highlight' : ''}`} onClick={onClick}>
      <Context item={item} />
      {item.posts.map((p, i) => (
        <PostView key={p.id} post={p} item={item} threaded={i < item.posts.length - 1} expanded={!!exp && exp.postId === p.id} />
      ))}
      {exp && <ThreadFrame key={exp.nonce} postId={exp.postId} reply={exp.reply} />}
    </div>
  );
}
