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
