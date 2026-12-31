import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(resolve(import.meta.dirname, '../lib/page-redraw.ts'), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
class Element {
  constructor(link) { this.link = link; }
  closest() { return this.link; }
}

function tab() {
  const listeners = new Set();
  const exports = {};
  runInNewContext(js, {
    exports, Element,
    window: { location: { origin: 'https://c.test', pathname: '/tournaments/a/', search: '', hash: '#rules' } },
    document: { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) },
  });
  const click = (href, extra = {}, target = '') => {
    const { origin, pathname, search } = new URL(href, 'https://c.test');
    listeners.forEach((fn) => fn({ button: 0, target: new Element({ target, origin, pathname, search }), ...extra }));
  };
  return { ...exports, listeners, click };
}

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

test('no individual page throws away the list with router.refresh()', () => {
  for (const file of ['tournaments/ExternalTournamentRefresh', 'tournaments/RulebookCheck', 'series/OrganizerRefresh']) {
    const code = readFileSync(resolve(import.meta.dirname, `../components/dashboard/${file}.tsx`), 'utf8');
    assert.doesNotMatch(code, /router\.refresh\(\)/, file);
  }
});
