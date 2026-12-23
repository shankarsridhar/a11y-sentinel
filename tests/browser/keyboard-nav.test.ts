import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { testKeyboardNav, walkTabOrder } from '../../src/layers/interactions/keyboard-nav.js';
import { testDynamicContent } from '../../src/layers/interactions/dynamic-content.js';

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser?.close();
});

async function load(html: string): Promise<Page> {
  await page?.close();
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.setContent(`<!doctype html><html lang="en"><head><style>
    a, button { display: inline-block; padding: 8px; margin: 2px; }
    a:focus, button:focus { outline: 3px solid blue; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  </style></head><body>${html}</body></html>`);
  return page;
}

// Mimics the Gap and Gap Factory header: sister-brand links and the account
// button share generated class names, plus common hidden-but-present patterns.
const GAP_LIKE = `
  <a class="sr-only" href="#main">Skip to main content</a>
  <header>
    <a class="sitewide-w93yqo brand" href="#gap">Gap</a>
    <a class="sitewide-w93yqo brand" href="#oldnavy">Old Navy</a>
    <a class="sitewide-w93yqo brand" href="#br">Banana Republic</a>
    <a class="sitewide-w93yqo brand" href="#athleta">Athleta</a>
    <button class="sitewide-k3bjmy">Sign in</button>
    <nav><ul style="display:none"><li><a class="sitewide-menu" href="#closed">Closed menu link</a></li></ul></nav>
    <div style="opacity:0"><a href="#faded">Faded link</a></div>
    <a href="#offscreen" style="position:absolute; left:-9999px" tabindex="-1">Off-screen link</a>
  </header>
  <main id="main">
    <div style="width:300px; overflow:hidden; white-space:nowrap">
      <div style="display:inline-block; width:300px"><a class="slide" href="#s1">Slide 1</a></div>
      <div style="display:inline-block; width:300px" inert><a class="slide" href="#s2">Slide 2</a></div>
      <div style="display:inline-block; width:300px" aria-hidden="true"><a class="slide" href="#s3" tabindex="-1">Slide 3</a></div>
    </div>
    <shop-widget></shop-widget>
    <iframe title="Ad" srcdoc="<a href='#1'>one</a> <a href='#2'>two</a> <a href='#3'>three</a>"></iframe>
    <p>Read our <a href="#policy" style="display:inline; padding:0; margin:0">return policy</a> before you buy.</p>
    <form>
      <fieldset disabled><input aria-label="Gift card"><button>Apply</button></fieldset>
      <label><input type="radio" name="ship" class="opt" checked> Standard</label>
      <label><input type="radio" name="ship" class="opt"> Express</label>
      <label><input type="radio" name="ship" class="opt"> Overnight</label>
    </form>
    <div aria-live="polite" class="sitewide-live"></div>
    <div role="status" aria-live="assertive">Saved</div>
  </main>
  <script>
    customElements.define('shop-widget', class extends HTMLElement {
      connectedCallback() {
        const root = this.attachShadow({ mode: 'open' });
        root.innerHTML = '<button>Size S</button><button>Size M</button><button>Size L</button>';
      }
    });
  </script>`;

describe('keyboard walk on a Gap-like page', () => {
  it('visits every brand link and the account button, and finishes', async () => {
    const walk = await walkTabOrder(await load(GAP_LIKE));
    const names = walk.stops.map((s) => s.name);

    expect(walk.completed).toBe(true);
    expect(walk.trap).toBeNull();
    for (const name of ['Gap', 'Old Navy', 'Banana Republic', 'Athleta', 'Sign in', 'Size M']) {
      expect(names).toContain(name);
    }
    expect(names).not.toContain('Slide 2');
  });

  it('gives each element its own selector', async () => {
    const walk = await walkTabOrder(await load(GAP_LIKE));
    const brandSelectors = walk.stops.filter((s) => s.selector.includes('sitewide-w93yqo')).map((s) => s.selector);
    expect(brandSelectors).toHaveLength(4);
    expect(new Set(brandSelectors).size).toBe(4);
  });

  it('reports no keyboard trap and nothing unreachable', async () => {
    const { findings } = await testKeyboardNav(await load(GAP_LIKE), 'Home');
    const criteria = findings.map((f) => f.wcagCriterion);
    expect(criteria).not.toContain('2.1.2');
    expect(criteria).not.toContain('2.1.1');
  });

  it('exempts a link inside text from the touch-target check', async () => {
    const p = await load(GAP_LIKE);
    const walk = await walkTabOrder(p);
    const policy = walk.stops.find((s) => s.name === 'return policy');
    expect(policy?.box?.height).toBeLessThan(24); // would fail the check without the exemption
    expect(policy?.inlineInText).toBe(true);
    const { findings } = await testKeyboardNav(p, 'Home');
    const small = findings.filter((f) => f.wcagCriterion === '2.5.8').map((f) => f.accessibleName);
    expect(small).not.toContain('return policy');
  });

  it('gives buttons in two copies of a web component different selectors', async () => {
    const walk = await walkTabOrder(await load('<shop-widget id="w1"></shop-widget><shop-widget id="w2"></shop-widget>' + GAP_LIKE.slice(GAP_LIKE.indexOf('<script>'))));
    const sizeM = walk.stops.filter((s) => s.name === 'Size M').map((s) => s.selector);
    expect(sizeM).toHaveLength(2);
    expect(new Set(sizeM).size).toBe(2);
  });

  it('starts from the top even when a field has autofocus', async () => {
    const p = await load('<a href="#1">Top link</a><input autofocus aria-label="Search"><a href="#2">Bottom link</a>');
    const { findings } = await testKeyboardNav(p, 'Home');
    expect(findings.filter((f) => f.wcagCriterion === '2.1.1')).toEqual([]);
  });
});

describe('keyboard walk still finds real problems', () => {
  it('reports a real keyboard trap as critical', async () => {
    const p = await load(`
      <a href="#a">First</a><a id="trap" href="#t">Trap</a><a href="#c">Last</a>
      <script>
        document.getElementById('trap').addEventListener('keydown', (e) => { if (e.key === 'Tab') e.preventDefault(); });
      </script>`);
    const { findings } = await testKeyboardNav(p, 'Home');
    const trap = findings.find((f) => f.wcagCriterion === '2.1.2');
    expect(trap?.severity).toBe('critical');
    expect(trap?.accessibleName).toBe('Trap');
  });

  it('reports a visible link that a script skips over, as major', async () => {
    const p = await load(`
      <a id="a" href="#a">First</a><a href="#b">Skipped</a><a id="c" href="#c">Last</a>
      <script>
        document.getElementById('a').addEventListener('keydown', (e) => {
          if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); document.getElementById('c').focus(); }
        });
      </script>`);
    const { findings } = await testKeyboardNav(p, 'Home');
    const unreachable = findings.filter((f) => f.wcagCriterion === '2.1.1');
    expect(unreachable.map((f) => f.accessibleName)).toEqual(['Skipped']);
    expect(unreachable[0].severity).toBe('major');
  });

  it('skips the unreachable check when the walk hits its cap', async () => {
    const p = await load('<a href="#1">1</a><a href="#2">2</a><a href="#3">3</a><a href="#4">4</a>');
    const walk = await walkTabOrder(p, 2);
    expect(walk.completed).toBe(false);
  });
});

describe('live regions', () => {
  it('does not report an empty live region, and labels the role mismatch as a best practice', async () => {
    const findings = await testDynamicContent(await load(GAP_LIKE), 'Home');
    expect(findings).toHaveLength(1);
    expect(findings[0].wcagCriterion).toBe('best-practice');
    expect(findings[0].description).toContain('role="status"');
  });
});
