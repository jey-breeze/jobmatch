import { fillApplication } from './fill';

/**
 * The autofill bundle (dist/autofill.js), injected on click with
 * `chrome.scripting.executeScript({ files })`. It only defines the function;
 * the popup then calls it with the profile in the same isolated world. Loading
 * it twice on one page is harmless.
 */

declare global {
  var weaveFillApplication: typeof fillApplication | undefined;
}

globalThis.weaveFillApplication = fillApplication;
