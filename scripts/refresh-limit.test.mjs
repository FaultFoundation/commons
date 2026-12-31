import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(resolve(import.meta.dirname, '../lib/refresh-limit.ts'), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const MIN = 60_000;
const NOW = 1_800_000_000_000;

class Element {
  constructor(link) { this.link = link; }
  closest() { return this.link; }
}

/** A tab: its own module memory, sharing `store` with the browser's other tabs. */
function tab({ store = new Map(), blocked = false } = {}) {
  const listeners = new Set();
  const localStorage = {
    getItem: (key) => { if (blocked) throw new Error('blocked'); return store.get(key) ?? null; },
    setItem: (key, value) => { if (blocked) throw new Error('blocked'); store.set(key, value); },
  };
  const location = { origin: 'https://c.test', pathname: '/tournaments/a/', search: '', hash: '#rules' };
  const exports = {};
  runInNewContext(js, {
    exports, Element, Date, JSON, Object,
    window: { localStorage, location },
    document: { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) },
  });
  const click = (href, extra = {}, target = '') => {
    const url = new URL(href, 'https://c.test');
    const link = { target, origin: url.origin, pathname: url.pathname, search: url.search };
    listeners.forEach((fn) => fn({ button: 0, target: new Element(link), ...extra }));
  };
  return { ...exports, store, listeners, click };
}

test('a visitor refreshes one tournament once in 30 minutes, and another is separate', () => {
  const t = tab();
  assert.equal(t.VISITOR_REFRESH_MS, 30 * MIN);
  assert.equal(t.refreshDue('tournament:a', 30 * MIN, NOW), true);
  t.markRefreshed('tournament:a', NOW);
  assert.equal(t.refreshDue('tournament:a', 30 * MIN, NOW + 30 * MIN - 1), false);
  assert.equal(t.refreshDue('tournament:a', 30 * MIN, NOW + 30 * MIN), true);
  assert.equal(t.refreshDue('tournament:b', 30 * MIN, NOW), true);
});

test('a live tournament comes due again after 5 minutes', () => {
  const t = tab();
  assert.equal(t.LIVE_VISITOR_REFRESH_MS, 5 * MIN);
  t.markRefreshed('tournament:a', NOW);
  assert.equal(t.refreshDue('tournament:a', t.LIVE_VISITOR_REFRESH_MS, NOW + 4 * MIN), false);
  assert.equal(t.refreshDue('tournament:a', t.LIVE_VISITOR_REFRESH_MS, NOW + 5 * MIN), true);
});

test('the limit holds across tabs and reloads, and old entries are dropped', () => {
  const first = tab();
  first.markRefreshed('tournament:a', NOW);
  const second = tab({ store: first.store });
  assert.equal(second.refreshDue('tournament:a', 30 * MIN, NOW + MIN), false);
  second.markRefreshed('tournament:b', NOW + 31 * MIN);
  assert.deepEqual(Object.keys(JSON.parse([...first.store.values()][0])), ['tournament:b']);
});

test('blocked, damaged or future-dated storage never stops a refresh for good', () => {
  const blocked = tab({ blocked: true });
  assert.equal(blocked.refreshDue('x', 30 * MIN, NOW), true);
  blocked.markRefreshed('x', NOW);
  assert.equal(blocked.refreshDue('x', 30 * MIN, NOW + MIN), false, 'the tab remembers');
  for (const value of ['{', 'null', '[]', '"a"', '{"x":"soon"}', `{"x":${NOW + 60 * MIN}}`]) {
    const t = tab({ store: new Map([['ff-refreshed', value]]) });
    assert.equal(t.refreshDue('x', 30 * MIN, NOW), true, value);
    t.markRefreshed('x', NOW);
    assert.equal(t.refreshDue('x', 30 * MIN, NOW + MIN), false, value);
  }
});

test('a redraw replaces the page with itself, unless the visitor is leaving', () => {
  const run = (act) => {
    const t = tab();
    const calls = [];
    const page = t.pageRedraw({ replace: (href, options) => calls.push([href, options?.scroll]) });
    act(t, page);
    page.redraw();
    page.stop();
    assert.equal(t.listeners.size, 0);
    return calls;
  };
  const drawn = [['/tournaments/a/#rules', false]];
  assert.deepEqual(run(() => {}), drawn);
  assert.deepEqual(run((t) => t.click('/tournaments/')), []);
  assert.deepEqual(run((_, page) => page.stop()), []);
  // None of these leaves the page.
  assert.deepEqual(run((t) => t.click('/tournaments/', { ctrlKey: true })), drawn);
  assert.deepEqual(run((t) => t.click('https://start.gg/x', {}, '_blank')), drawn);
  assert.deepEqual(run((t) => t.click('/tournaments/a/#bracket')), drawn);
});

test('no tournament component throws away the list with router.refresh()', () => {
  for (const file of ['ExternalTournamentRefresh', 'RulebookCheck']) {
    const code = readFileSync(resolve(import.meta.dirname, `../components/dashboard/tournaments/${file}.tsx`), 'utf8');
    assert.doesNotMatch(code, /router\.refresh\(\)/, file);
  }
});
