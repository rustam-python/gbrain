/**
 * #10450, adapted to this fork's NFC slugs: upstream slugged a contact whose display name had no ASCII letters or
 * digits (张三, Иван) to its stable id path; the fork (ADR-0002, src/core/cjk.ts) slugs such names to their own NFC
 * spelling, so only a name that slugs to nothing at all (🙂, whitespace) keeps the id path. Everything #10450 added
 * around that — the id-path fallback whenever a contact has an email or phone, the ownership re-check before anything
 * is written or retired, the disambiguation on a name collision, the hand-authored skip — is kept and tested here
 * against the fork's slugs.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { applyContactPage, type ContactPageIO } from '../src/core/contact-page-apply.ts';
import { classifyConnectorError } from '../src/core/connectors/item-holds.ts';
import { contactIdSlug, personSlugFromContact, renderPersonPage } from '../src/core/google/google-render.ts';
import type { ContactData } from '../src/core/google/types.ts';
import { appleBaseSlug, appleContactRender, appleTombstoneSlugs, renderAppleContactPage } from '../src/core/apple-contacts/render.ts';
import { parseGoogleSourceConfig, runGoogleSync } from '../src/core/google/google-source.ts';
import { disposePersistenceConsumer } from '../src/core/persistence/service.ts';
import { withEnv } from './helpers/with-env.ts';
import { createConnectorFixture, options, json, googleConfig, withGoogleAccount, settleConnectorWrites } from './helpers/connector-fixture.ts';
import { sha8 } from '../src/core/google/google-render.ts';
import { installFaultHook } from '../src/core/persistence/fault-points.ts';
import type { BrainEngine } from '../src/core/engine.ts';

const DIR = 'contacts';
const contact = (over: Partial<ContactData> = {}): ContactData => ({ resourceName: 'people/c10450', displayName: '张三', emails: ['zhang@example.com'],
  phones: [], organization: null, title: null, groups: [], deleted: false, ...over });

describe('non-ASCII contact names render (#10450, fork NFC slugs)', () => {
  const idPath = contactIdSlug('people/c10450', DIR);
  // The fork's slugifyText keeps a CJK/Cyrillic name in its own spelling and lowercases Latin ones; only a name with
  // no slug characters at all falls back to the stable id path (#10450).
  const forkSlug: Array<[string, string]> = [
    ['张三', `${DIR}/张三`],
    ['山田太郎', `${DIR}/山田太郎`],
    ['Иван Петров', `${DIR}/иван-петров`],
    ['🙂', idPath],
    ['   ', idPath],
  ];
  for (const [displayName, path] of forkSlug) {
    for (const reach of [{ emails: ['zhang@example.com'], phones: [] }, { emails: [], phones: ['+12025550123'] }]) {
      test(`${JSON.stringify(displayName)} with ${reach.emails.length ? 'an email' : 'only a phone'} keeps its slug and its name`, () => {
        const c = contact({ displayName, ...reach });
        expect(personSlugFromContact(c, false, DIR)).toBe(path);
        const page = renderPersonPage(c, false, DIR);
        expect(page?.relPath).toBe(`${path}.md`);
        expect(page!.markdown).toContain(`google_contact_id: "${c.resourceName}"`);
        if (displayName.trim()) expect(page!.markdown).toContain(displayName);
        expect(renderPersonPage(c, false, DIR)).toEqual(page);
      });
    }
  }

  test('two contacts with the same non-ASCII name share a base slug; disambiguation separates them', () => {
    const first = contact();
    const second = contact({ resourceName: 'people/c10451', emails: ['zhang.other@example.com'] });
    // The fork's slug follows the name, so both 张三 contacts derive the same base slug — the sweep disambiguates.
    expect(personSlugFromContact(first, false, DIR)).toBe(personSlugFromContact(second, false, DIR));
    expect(personSlugFromContact(second, true, DIR)).toBe(`${DIR}/张三-${sha8('people/c10451')}`);
    // A rename derives a different slug; the apply step lands the new page before retiring the old one.
    expect(personSlugFromContact({ ...first, displayName: '李四' }, false, DIR)).toBe(`${DIR}/李四`);
  });

  test('ASCII names keep their paths, and a contact with no name, email or phone still has no page', () => {
    expect(personSlugFromContact(contact({ displayName: 'Alice Example' }), false, DIR)).toBe(`${DIR}/alice-example`);
    // The fork's NFC slug keeps the CJK character in 'Zoë 张' instead of upstream's ASCII-only 'zo'.
    expect(personSlugFromContact(contact({ displayName: 'Zoë 张' }), false, DIR)).toBe(`${DIR}/zoe-张`);
    expect(personSlugFromContact(contact({ displayName: null }), false, DIR)).toBe(`${DIR}/zhang`);
    // The reachability gate lives in renderPersonPage: a named contact with neither email nor phone derives its
    // name slug but renders no page (upstream #10450 slugged such a contact to nothing instead).
    expect(personSlugFromContact(contact({ emails: [], phones: [] }), false, DIR)).toBe(`${DIR}/张三`);
    expect(renderPersonPage(contact({ emails: [], phones: [] }), false, DIR)).toBeNull();
    expect(personSlugFromContact(contact({ displayName: null, emails: [], phones: [] }), false, DIR)).toBeNull();
    expect(renderPersonPage(contact({ displayName: null, emails: [], phones: [] }), false, DIR)).toBeNull();
  });
});

/** An in-memory contacts directory behind the shared apply step, driven by the real Google or Apple renderer. */
function directory(provider: 'google' | 'apple', id: string, name = '张三') {
  const data = contact({ resourceName: id, displayName: name, phones: ['+12025550123'] });
  const apple = appleContactRender({ id, givenName: name, familyName: null, nickname: null, emails: [{ value: 'zhang@example.com', label: 'work' }],
    phones: [{ value: '+12025550123', label: 'mobile' }], organization: null, jobTitle: null, groups: [] });
  const pages = new Map<string, { owner: string; body: string }>();
  const writes: string[] = [];
  const removes: string[] = [];
  const skipped: string[] = [];
  const render = (collides: boolean) => provider === 'google' ? renderPersonPage(data, collides, DIR) : renderAppleContactPage(apple, collides, DIR);
  const io: ContactPageIO = {
    existingPath: async () => [...pages].find(([, p]) => p.owner === id)?.[0] ?? null,
    owner: async (relPath) => pages.get(relPath)?.owner ?? null,
    baseSlug: () => provider === 'google' ? personSlugFromContact(data, false, DIR) : appleBaseSlug(apple, DIR),
    tombstoneSlugs: () => provider === 'google' ? [contactIdSlug(id, DIR)] : appleTombstoneSlugs(id, DIR),
    render,
    write: async (relPath, body) => { writes.push(relPath); pages.set(relPath, { owner: id, body }); return relPath.replace(/\.md$/, ''); },
    remove: async (relPath) => { removes.push(relPath); pages.delete(relPath); },
    skippedHandAuthored: (relPath) => { skipped.push(relPath); },
    applied: () => {},
  };
  // The fork lands a contact on its NFC name slug, not on the id path (#10450 upstream).
  const baseSlug = provider === 'google' ? personSlugFromContact(data, false, DIR) : appleBaseSlug(apple, DIR);
  return { pages, writes, removes, skipped, io, path: `${baseSlug}.md` };
}

for (const provider of ['google', 'apple'] as const) {
  describe(`${provider} contact apply with a non-ASCII name (#10450)`, () => {
    const id = provider === 'google' ? 'people/c10450' : 'apple-10450';

    test('lands on the name path, retires the page it owned before, and a repeat changes nothing', async () => {
      const d = directory(provider, id);
      d.pages.set(`${DIR}/old-name.md`, { owner: id, body: 'old' });
      await applyContactPage(id, false, d.io);
      expect([...d.pages.keys()]).toEqual([d.path]);
      expect(d.pages.get(d.path)!.body).toContain('张三');
      await applyContactPage(id, false, d.io);
      expect(d.pages.size).toBe(1);
      await applyContactPage(id, true, d.io);
      expect(d.pages.size).toBe(0);
    });

    test('refuses a path another contact owns before writing or retiring anything', async () => {
      const d = directory(provider, id);
      // The fork's name slug disambiguates on a collision, so the #10450 re-check refuses only when the
      // disambiguated path is owned too — both the base path and its disambiguated twin are set here.
      d.pages.set(d.path, { owner: 'someone-else', body: 'keep this' });
      d.pages.set(`${DIR}/张三-${sha8(id)}.md`, { owner: 'someone-else-too', body: 'also keep' });
      d.pages.set(`${DIR}/old-name.md`, { owner: id, body: 'old' });
      const before = structuredClone([...d.pages]);
      const refused = await applyContactPage(id, false, d.io).then(() => null, (e: unknown) => e);
      expect(String(refused)).toContain('belongs to another contact');
      // A content failure counts toward a hold, so a lasting collision is held instead of re-blocking the contacts cursor on every sync.
      expect(classifyConnectorError(refused)).toMatchObject({ code: 'contact_page_owned', scope: 'item', class: 'content' });
      expect([...d.pages]).toEqual(before);
      expect(d.writes).toEqual([]);
      expect(d.removes).toEqual([]);
    });

    test('refuses a disambiguated path another contact also owns, keeping both pages and its own', async () => {
      const d = directory(provider, id, 'Alice Example');
      d.pages.set(`${DIR}/alice-example.md`, { owner: 'alice-one', body: 'first Alice' });
      d.pages.set(d.io.render(true)!.relPath, { owner: 'alice-two', body: 'second Alice' });
      d.pages.set(`${DIR}/old-name.md`, { owner: id, body: 'old' });
      const before = structuredClone([...d.pages]);
      await expect(applyContactPage(id, false, d.io)).rejects.toThrow(/belongs to another contact/);
      expect([...d.pages]).toEqual(before);
      expect(d.writes).toEqual([]);
    });

    test('leaves a hand-authored page at the contact\'s path alone', async () => {
      const d = directory(provider, id);
      d.pages.set(d.path, { owner: 'hand-authored', body: 'my notes' });
      await applyContactPage(id, false, d.io);
      expect(d.pages.get(d.path)).toEqual({ owner: 'hand-authored', body: 'my notes' });
      expect(d.writes).toEqual([]);
      expect(d.skipped).toEqual([d.path]);
    });
  });
}

describe('the managed contacts sweep imports non-ASCII names (#10450)', () => {
  const { engines, env, boundSource, setup, teardown } = createConnectorFixture();
  beforeAll(setup, 120_000);
  afterAll(teardown);
  const config = { ...googleConfig, g_services: 'contacts', g_contacts_dir: DIR };
  const people = [
    { resourceName: 'people/c1', names: [{ displayName: '张三' }], emailAddresses: [{ value: 'zhang@example.com' }] },
    { resourceName: 'people/c2', names: [{ displayName: '李四' }], phoneNumbers: [{ value: '+12025550123' }] },
    { resourceName: 'people/c3', names: [{ displayName: 'Alice Example' }], emailAddresses: [{ value: 'alice@example.com' }] },
    { resourceName: 'people/c4', names: [{ displayName: '王五' }] },
  ];
  const listing = (connections: unknown[]) => withGoogleAccount(async (url: string) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/people/me/connections')) return json({ connections, nextSyncToken: 'ppl-1' });
    if (u.pathname.endsWith('/contactGroups')) return json({ contactGroups: [] });
    return json({ error: { message: 'unexpected fixture route' } }, 400);
  });
  const fetcher = listing(people);
  const owners = async (engine: BrainEngine, sourceId: string) => Object.fromEntries((await engine.executeRaw<{ slug: string; id: string }>(
    "SELECT slug, frontmatter->>'google_contact_id' AS id FROM pages WHERE source_id=$1 AND deleted_at IS NULL", [sourceId])).map(r => [r.slug, r.id]));

  test('a contact refused on a path another contact owns is held, and the rest of the sweep lands', async () => withEnv(env, async () => {
    for (const engine of engines) {
      const f = await boundSource(engine, config);
      const cfg = parseGoogleSourceConfig(config, f.dir);
      // A name that slugs to nothing (🙂) keeps the id path (#10450), and that fallback ignores disambiguation, so an
      // ASCII name that slugs to exactly that id path holds instead of renaming — the fork's NFC names disambiguate.
      const nameless = { resourceName: 'people/c1', names: [{ displayName: '🙂' }], emailAddresses: [{ value: 'zhang@example.com' }] };
      const squatter = { resourceName: 'people/c9', names: [{ displayName: `Contact ${sha8('people/c1')}` }], emailAddresses: [{ value: 'carol@example.com' }] };
      const result = await runGoogleSync(engine, f.id, cfg, options, listing([squatter, nameless, people[2]]));
      await settleConnectorWrites(engine, f.id);
      await disposePersistenceConsumer(engine);
      expect(result.status).toBe('partial');
      expect(await owners(engine, f.id)).toEqual({ [contactIdSlug('people/c1', DIR)]: 'people/c9', [`${DIR}/alice-example`]: 'people/c3' });
    }
  }), 120_000);

  test('a second contact on the same name waits for the first one\'s outstanding write instead of overwriting it', async () => withEnv(env, async () => {
    for (const engine of engines) {
      const f = await boundSource(engine, config);
      const cfg = parseGoogleSourceConfig(config, f.dir);
      const twins = ['people/c21', 'people/c22'].map(resourceName => ({ resourceName, names: [{ displayName: 'Alice Example' }],
        emailAddresses: [{ value: `${resourceName.slice(7)}@example.com` }] }));
      // The first publication outlives the 5 s a single item waits, so the sweep moves on with it still outstanding.
      let stalled = false;
      installFaultHook(async (point) => { if (point === 'consumer:preparing' && !stalled) { stalled = true; await new Promise(r => setTimeout(r, 6_500)); } });
      try { await runGoogleSync(engine, f.id, cfg, options, listing(twins)); } finally { installFaultHook(undefined); }
      await settleConnectorWrites(engine, f.id);
      await disposePersistenceConsumer(engine);
      expect(await owners(engine, f.id)).toEqual({ [`${DIR}/alice-example`]: 'people/c21', [`${DIR}/alice-example-${sha8('people/c22')}`]: 'people/c22' });
    }
  }), 120_000);

  test('every contact with an email or phone gets a page under its own name', async () => withEnv(env, async () => {
    for (const engine of engines) {
      const f = await boundSource(engine, config);
      const cfg = parseGoogleSourceConfig(config, f.dir);
      await runGoogleSync(engine, f.id, cfg, options, fetcher);
      await settleConnectorWrites(engine, f.id);
      await disposePersistenceConsumer(engine);
      const rows = await engine.executeRaw<{ slug: string; title: string }>('SELECT slug, title FROM pages WHERE source_id=$1 AND deleted_at IS NULL', [f.id]);
      expect(rows.sort((a, b) => a.title < b.title ? -1 : 1)).toEqual([
        { slug: `${DIR}/alice-example`, title: 'Alice Example' },
        // The fork's NFC slugs: the CJK name IS the page slug (ADR-0002), not upstream's id path. 王五 has neither
        // email nor phone, so renderPersonPage renders it no page at all.
        { slug: `${DIR}/张三`, title: '张三' },
        { slug: `${DIR}/李四`, title: '李四' },
      ].sort((a, b) => a.title < b.title ? -1 : 1));
    }
  }), 120_000);
});
