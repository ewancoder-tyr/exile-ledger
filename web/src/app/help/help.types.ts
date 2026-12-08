/**
 * Help content shapes. Content is plain data: the page help bar, the guided tour, the glossary tooltips and the
 * Help page all read the same objects, so a page's help is written once.
 */

/** One stop of a guided tour: `target` is the value of a `data-help` attribute on the page. */
export interface TourStep {
  target: string;
  title: string;
  text: string;
}

/** A situation in which the page is the right place to go, and what to look at there. */
export interface Scenario {
  title: string;
  /** What to do and what to look at, in a sentence or three. */
  text: string;
  /**
   * What to point at, in order, when the reader presses "Show me": a tour target (reuses that step's text) or a step
   * with text written for this scenario.
   */
  show?: readonly (string | TourStep)[];
}

export interface RelatedPage {
  route: string;
  label: string;
  why: string;
}

/** Everything the help bar, the tour and the Help page know about one page. */
export interface PageHelp {
  key: string;
  route: string;
  title: string;
  /** Group in the navigation. */
  group: 'play' | 'market' | 'research' | 'setup';
  /** One line: the question the page answers. */
  question: string;
  /** Advertisement-style one-liner for the Help page. */
  tagline: string;
  what: string;
  why: string;
  /** When to open it: per session, daily, weekly, once. */
  cadence: string;
  /** Numbered how-to, short imperative lines. */
  howTo: readonly string[];
  steps: readonly TourStep[];
  scenarios: readonly Scenario[];
  related?: readonly RelatedPage[];
  /** Signed-in only. */
  personal?: boolean;
}

/** A glossary entry: shown on hover over any element marked with `appTerm`, and listed on the Help page. */
export interface Term {
  term: string;
  /** What it is. */
  what: string;
  /** How to use it: what a high or low value means for a decision. */
  use?: string;
}

/** One feature of an outside tool: what it is, the keys or menu that open it, and how to use it well. */
export interface ToolFeature {
  name: string;
  keys?: string;
  text: string;
}

/** A community tool used next to this site (an overlay): what it is for and how to start with it. */
export interface ToolGuide {
  key: string;
  name: string;
  url: string;
  /** Where it runs. */
  platform: string;
  tagline: string;
  /** When to reach for it instead of this site. */
  useFor: string;
  install: readonly string[];
  firstRun: readonly string[];
  features: readonly ToolFeature[];
  tips: readonly string[];
}

/** The "Tools next to this site" section of the Help page. */
export interface ToolsHelp {
  intro: string;
  /** Question → which tool or page answers it. `route` links to a page of this site when it is the answer. */
  who: readonly { q: string; use: string; route?: string }[];
  /** Features of these tools that now live on this site. */
  here: readonly { name: string; text: string; route: string }[];
  tools: readonly ToolGuide[];
  filterTitle: string;
  filter: readonly string[];
  hotkeysTitle: string;
  hotkeys: readonly string[];
  rules: string;
}
