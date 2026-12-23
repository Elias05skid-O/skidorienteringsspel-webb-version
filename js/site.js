// Which copy of the game this is: the real one, or the test version (its own GitHub Pages site,
// …/skidorienteringsspel-webb-version-test/, see README "Testversionen"). The test version shares the server with the real
// game, so it must not change what everyone sees: it keeps no times on the topplista and never lays Dagens bana
// on the server (a course laid by an untried version would be everyone's for the day). It reads everything as
// the real game does, and says on the screen that it is the test version.

/** True on the test version; on a computer also with ?testversion in the address. */
export const IS_TEST = /-test\//.test(location.pathname) || /[?&]testversion\b/.test(location.search);

/** Shows that this is the test version: a reddish background, a tag in the corner with the test version's number and "TEST" in the tab's title. */
export function markTestSite() {
  if (!IS_TEST) return;
  document.documentElement.classList.add('test-site');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#c5221f');
  document.title = `TEST – ${document.title}`;
  const tag = document.createElement('div');
  tag.className = 'test-site-tag';
  tag.textContent = 'TESTVERSION';
  tag.title = 'Testversionen: tider sparas inte på topplistan, och dagens bana låses inte på servern.';
  document.body.append(tag);
  // Which test version this is, so it shows when the site has been updated (written by the test branch's
  // pre-commit hook). Read past the cache, as the page itself may be newer than a cached copy.
  fetch('test-version.json', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((v) => {
    if (v?.version) tag.textContent = `TESTVERSION ${v.version}  ·  ${v.datum}`;
  }).catch(() => {});
}
