/**
 * Every X DOM hook we depend on, in one place. Only `data-testid`, `role` and ids —
 * never X's generated `r-xxxx` class names. When X changes its markup, fix it here.
 */
export const SEL = {
  layers: '#layers',
  modal: '#layers [aria-modal="true"]',
  primaryColumn: '[data-testid="primaryColumn"]',
  homeTabs: '[data-testid="primaryColumn"] [role="tablist"] [role="tab"]',
  homeTabsLoose: 'main [role="tablist"] [role="tab"]',
  cell: '[data-testid="cellInnerDiv"]',
  tweet: 'article[data-testid="tweet"]',
  /** The focal post on a /status/ page is the only tweet article that isn't focusable. */
  focalTweet: 'article[data-testid="tweet"][tabindex="-1"]',
  replyComposer: '[data-testid="tweetTextarea_0"]',
  backButton: '[data-testid="app-bar-back"]',
  nav: {
    home: 'a[data-testid="AppTabBar_Home_Link"]',
    /** X's 2026 web app has no testids on its nav. */
    homeAny: 'a[href="/home"]',
    explore: 'a[data-testid="AppTabBar_Explore_Link"]',
    notifications: 'a[data-testid="AppTabBar_Notifications_Link"]',
    messages: 'a[data-testid="AppTabBar_DirectMessage_Link"]',
    profile: 'a[data-testid="AppTabBar_Profile_Link"]',
    bookmarks: 'a[href="/i/bookmarks"]',
    post: '[data-testid="SideNav_NewTweet_Button"]',
    account: '[data-testid="SideNav_AccountSwitcher_Button"]',
  },
  action: {
    like: 'like',
    unlike: 'unlike',
    retweet: 'retweet',
    unretweet: 'unretweet',
    retweetConfirm: 'retweetConfirm',
    unretweetConfirm: 'unretweetConfirm',
    bookmark: 'bookmark',
    removeBookmark: 'removeBookmark',
  },
} as const;

export const byTestId = (id: string) => `[data-testid="${id}"]`;
