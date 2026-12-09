/**
 * Our sidebar. Pinned open (240px) on wide windows, an icon rail below the breakpoint
 * with a hamburger that opens it as a drawer. Clicks go through X's own (hidden) nav
 * links where possible so X's router gets the exact navigation it expects.
 */
import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { SEL } from '../selectors';
import {
  IconBell,
  IconBookmark,
  IconBug,
  IconHome,
  IconList,
  IconMail,
  IconMenu,
  IconPlus,
  IconSearch,
  IconSettings,
  IconUser,
} from './icons';

interface NativeInfo {
  profile: string | null;
  avatar: string | null;
  name: string | null;
  messagesPath: string;
  notifications: number;
  messages: number;
}

function badgeCount(sel: string): number {
  const el = document.querySelector(sel);
  const label = el?.getAttribute('aria-label') ?? '';
  const m = /(\d+)/.exec(label);
  return m ? Number(m[1]) : 0;
}

function readNative(): NativeInfo {
  const profile = document.querySelector<HTMLAnchorElement>(SEL.nav.profile)?.getAttribute('href') ?? null;
  const account = document.querySelector(SEL.nav.account);
  const avatar = account?.querySelector('img')?.getAttribute('src') ?? null;
  const name = account?.querySelector('span')?.textContent ?? null;
  const messagesPath = document.querySelector(SEL.nav.messages)?.getAttribute('href') ?? '/messages';
  return {
    profile,
    avatar,
    name,
    messagesPath,
    notifications: badgeCount(SEL.nav.notifications),
    messages: badgeCount(SEL.nav.messages),
  };
}

function useNative(): NativeInfo {
  const [info, setInfo] = useState<NativeInfo>(readNative);
  useEffect(() => {
    const t = setInterval(() => {
      const next = readNative();
      setInfo((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    }, 2000);
    return () => clearInterval(t);
  }, []);
  return info;
}

interface Item {
  id: string;
  label: string;
  path: string;
  native?: string;
  icon: (p: { size?: number; filled?: boolean }) => JSX.Element;
  badge?: number;
}

export function Nav(props: {
  rail: boolean;
  drawer: boolean;
  setDrawer: (v: boolean) => void;
  wide: boolean;
  toggleCollapsed: () => void;
  path: string;
  onNavigate: (path: string, nativeSelector?: string) => void;
  onHome: () => void;
  debug: boolean;
  toggleDebug: () => void;
}) {
  const n = useNative();
  const profile = n.profile ?? '/settings/profile';
  const items: Item[] = [
    { id: 'home', label: 'Home', path: '/home', native: SEL.nav.home, icon: IconHome },
    { id: 'explore', label: 'Explore', path: '/explore', native: SEL.nav.explore, icon: IconSearch },
    { id: 'notifications', label: 'Notifications', path: '/notifications', native: SEL.nav.notifications, icon: IconBell, badge: n.notifications },
    { id: 'messages', label: 'Messages', path: n.messagesPath, native: SEL.nav.messages, icon: IconMail, badge: n.messages },
    { id: 'bookmarks', label: 'Bookmarks', path: '/i/bookmarks', icon: IconBookmark },
    { id: 'lists', label: 'Lists', path: n.profile ? `${n.profile}/lists` : '/i/lists', icon: IconList },
    { id: 'profile', label: 'Profile', path: profile, native: SEL.nav.profile, icon: IconUser },
    { id: 'settings', label: 'Settings', path: '/settings', icon: IconSettings },
  ];
  const current = props.path.split('?')[0];
  const isActive = (it: Item) => (it.id === 'profile' ? current === it.path : current === it.path || current.startsWith(`${it.path}/`));
  const showLabels = !props.rail || props.drawer;

  const click = (it: Item) => (e: MouseEvent) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    props.setDrawer(false);
    if (it.id === 'home' && current === '/home') props.onHome();
    else props.onNavigate(it.path, it.native);
  };

  return (
    <>
      {props.drawer && <div class="nav-backdrop" onClick={() => props.setDrawer(false)} />}
      <nav class={`nav ${showLabels ? '' : 'rail'} ${props.drawer ? 'drawer' : ''}`}>
        <button
          class="nav-hamburger"
          title={props.wide ? (props.rail ? 'Pin sidebar open' : 'Collapse sidebar') : 'Menu'}
          onClick={() => (props.wide ? props.toggleCollapsed() : props.setDrawer(!props.drawer))}
        >
          <IconMenu size={22} />
        </button>
        {items.map((it) => (
          <a key={it.id} class={`nav-item ${isActive(it) ? 'active' : ''}`} href={it.path} title={it.label} onClick={click(it)}>
            <it.icon size={24} filled={false} />
            {it.badge ? <span class="nav-badge">{it.badge > 99 ? '99+' : it.badge}</span> : null}
            <span class="nav-label">{it.label}</span>
          </a>
        ))}
        {props.debug && (
          <button class="nav-item" title="Debug panel" onClick={props.toggleDebug}>
            <IconBug size={24} />
            <span class="nav-label">Debug</span>
          </button>
        )}
        <button
          class="nav-post"
          title="Post"
          onClick={() => {
            props.setDrawer(false);
            props.onNavigate('/compose/post', SEL.nav.post);
          }}
        >
          <IconPlus size={20} />
          {showLabels && <span>Post</span>}
        </button>
        <div class="nav-spacer" />
        {n.profile && (
          <a class="nav-account" href={profile} onClick={click(items[6])} title={n.name ?? 'Profile'}>
            {n.avatar ? <img src={n.avatar} alt="" /> : <IconUser size={24} />}
            <div class="who">
              <div>
                <b>{n.name}</b>
              </div>
              <div style={{ color: 'var(--text-2)' }}>@{n.profile.slice(1)}</div>
            </div>
          </a>
        )}
      </nav>
    </>
  );
}
