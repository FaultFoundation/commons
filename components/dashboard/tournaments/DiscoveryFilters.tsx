"use client";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DISCOVERY_SOURCE_FILTERS,
  EMPTY_FILTERS,
  activeFilterCount,
  discoveryFacetCounts,
  gameChoiceCount,
  gameFamilyKey,
  gameTitleInFamily,
  groupGames,
  isGameFamilyKey,
  type DiscoveryFacetCounts,
  type DiscoveryFilters as Filters,
} from "@/lib/discovery-shared";
import { regionLabel } from "@/lib/seo-shared";
import type { TournamentListEntry } from "./TournamentList";

/** Everything the popover needs to know about the list it filters. */
export type DiscoveryFacetsModel = {
  /** Live counts: each option's results given every OTHER facet as set. */
  counts: DiscoveryFacetCounts;
  /** The current view with no filters at all — which options have any data.
      An option with none here isn't offered (unless it is still selected, so
      a remembered choice can always be turned off). */
  available: DiscoveryFacetCounts;
  /** The Games entries, families folded, most tournaments first. */
  gameGroups: { family: string | null; games: string[] }[];
  /** Region codes on offer, most tournaments first. */
  countries: string[];
};

const NO_FOLLOWS: string[] = [];

/**
 * Derives the popover's model from the list. Two counting passes, each one walk
 * over the list (see `discoveryFacetCounts`): `available` only re-runs when the
 * list or view changes, `counts` on every filter change. Callers pass a stable
 * `inView`/`groupKey` (useMemo/useCallback) so neither re-runs every render.
 */
export function useDiscoveryFacets<T extends TournamentListEntry>({
  items,
  filters,
  games,
  follows = NO_FOLLOWS,
  inView,
  groupKey,
}: {
  items: readonly T[];
  filters: Filters;
  games: ReadonlySet<string>;
  follows?: string[];
  inView?: (t: T) => boolean;
  groupKey?: (t: T) => string;
}): DiscoveryFacetsModel {
  const available = useMemo(
    () =>
      discoveryFacetCounts(items, EMPTY_FILTERS, new Set(), follows, Date.now(), {
        inView,
        groupKey,
      }),
    [items, follows, inView, groupKey],
  );

  const gameGroups = useMemo(() => {
    const has = available.games;
    const names = Object.keys(has).filter((k) => k && !isGameFamilyKey(k));
    for (const game of games) if (!names.includes(game)) names.push(game);
    names.sort((a, b) => (has[b] ?? 0) - (has[a] ?? 0) || a.localeCompare(b));
    const size = (g: { games: string[] }) =>
      g.games.reduce((sum, name) => sum + (has[name] ?? 0), 0);
    return groupGames(names).sort(
      (a, b) =>
        size(b) - size(a) ||
        (a.family ?? a.games[0]).localeCompare(b.family ?? b.games[0]),
    );
  }, [available, games]);

  const familyOf = useMemo(
    () =>
      new Map(
        gameGroups.flatMap((g) =>
          g.family ? g.games.map((name) => [name, g.family!] as const) : [],
        ),
      ),
    [gameGroups],
  );

  const counts = useMemo(
    () =>
      discoveryFacetCounts(items, filters, games, follows, Date.now(), {
        inView,
        groupKey,
        familyOf,
      }),
    [items, filters, games, follows, inView, groupKey, familyOf],
  );

  const countries = useMemo(() => {
    const has = available.countries;
    const codes = Object.keys(has).filter(Boolean);
    for (const code of filters.countries) if (!codes.includes(code)) codes.push(code);
    return codes.sort(
      (a, b) =>
        (has[b] ?? 0) - (has[a] ?? 0) ||
        regionLabel(a).localeCompare(regionLabel(b)),
    );
  }, [available, filters.countries]);

  return { counts, available, gameGroups, countries };
}

/**
 * The Filter button + its popover, beside the view pills (see `.ff-list-head`).
 * The popover is built from the portal's own pieces so it reads as part of the
 * site: the dialog shell (title, a body that scrolls, a footer that doesn't,
 * outline Clear + blue Done), the head bar's `.ff-ticket-view` pills for the
 * single-choice facets, and bordered checklist rows (the Customize Home idiom)
 * for Games and Region.
 *
 * Every option shows how many results it leads to, and only options the current
 * view has data for are offered — see `useDiscoveryFacets`.
 */
export function DiscoveryFilters({
  value,
  onChange,
  games,
  onGamesChange,
  facets,
  signedIn = true,
  noun = ["tournament", "tournaments"],
  loading = false,
  loadFailed = false,
  onRetry,
}: {
  value: Filters;
  onChange: (v: Filters) => void;
  games: ReadonlySet<string>;
  onGamesChange: (games: string[]) => void;
  facets: DiscoveryFacetsModel;
  /** Signed out there are no follows, so "Only followed" is not offered. */
  signedIn?: boolean;
  /** What the counts count — singular, plural. */
  noun?: [string, string];
  /**
   * The items the options are counted over haven't arrived yet (the
   * /tournaments/ page fetches its list after it opens). The popover then says
   * so instead of offering options counted over nothing: every count would
   * read 0, and a facet only appears when something in view has it. Clear and
   * Done still work.
   */
  loading?: boolean;
  /** With `loading`: the items aren't coming (the fetch failed). The popover
      says that instead, with `onRetry` behind a button. */
  loadFailed?: boolean;
  onRetry?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // activeFilterCount owns the discovery facets (region included, without
  // mistaking its empty array for an active one); games live outside the blob,
  // and a picked family counts once.
  const gameChoices = gameChoiceCount(games, facets.gameGroups);
  const facetCount = activeFilterCount(value) + gameChoices;
  const { counts, available } = facets;

  function clearAll() {
    onChange({ ...EMPTY_FILTERS, query: value.query });
    onGamesChange([]);
  }

  const toggles = [
    {
      key: "closing",
      label: "Closing soon",
      on: value.registration === "closing",
      count: counts.registration.closing ?? 0,
      has: (available.registration.closing ?? 0) > 0,
      flip: () =>
        onChange({
          ...value,
          registration: value.registration === "closing" ? "" : "closing",
        }),
    },
    ...(signedIn
      ? [
          {
            key: "following",
            label: "Only followed",
            on: value.following,
            count: counts.following.true ?? 0,
            has: (available.following.true ?? 0) > 0,
            flip: () => onChange({ ...value, following: !value.following }),
          },
        ]
      : []),
  ].filter((t) => t.has || t.on);

  return (
    <div className="ff-filter" ref={rootRef}>
      <button
        ref={toggleRef}
        className="ff-ticket-view ff-filter__toggle"
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        Filter
        {facetCount > 0 ? (
          <span className="ff-filter__count">{facetCount}</span>
        ) : null}
        <Chevron open={open} />
      </button>
      {open ? (
        <div
          id={panelId}
          className="ff-filter__panel ff-filtermenu"
          role="dialog"
          aria-label="Filters"
        >
          <div className="ff-filtermenu__head">
            <h3 className="ff-filtermenu__title">Filters</h3>
            {facetCount > 0 ? (
              <span className="ff-filtermenu__active">{facetCount} active</span>
            ) : null}
          </div>

          {loading ? (
            <div className="ff-filtermenu__body">
              {loadFailed ? (
                <p className="ff-filtermenu__loading" role="alert">
                  The filter options didn&apos;t load.
                  {onRetry ? (
                    <button
                      type="button"
                      className="ff-btn ff-btn--outline ff-btn--sm"
                      onClick={onRetry}
                    >
                      Try again
                    </button>
                  ) : null}
                </p>
              ) : (
                <p className="ff-filtermenu__loading" role="status">
                  Loading filter options…
                </p>
              )}
            </div>
          ) : (
          <div className="ff-filtermenu__body">
            {facets.gameGroups.length > 0 ? (
              <Checklist
                title="Games"
                noun="games"
                entries={facets.gameGroups}
                choices={gameChoices}
                labelFor={(game) => game}
                counts={counts.games}
                selected={games}
                onChange={onGamesChange}
              />
            ) : null}

            <PillFacet
              title="Type"
              value={value.competition}
              options={[
                { value: "tournament", label: "Tournament" },
                { value: "league", label: "League" },
              ]}
              counts={counts.competition}
              available={available.competition}
              onChange={(competition) => onChange({ ...value, competition })}
            />
            <PillFacet
              title="Audience"
              value={value.audience}
              options={[
                { value: "collegiate", label: "Collegiate" },
                { value: "open", label: "Open" },
              ]}
              counts={counts.audience}
              available={available.audience}
              onChange={(audience) => onChange({ ...value, audience })}
            />
            <PillFacet
              title="Venue"
              value={value.venue}
              options={[
                { value: "in-person", label: "In-person" },
                { value: "online", label: "Online" },
                { value: "hybrid", label: "Hybrid" },
              ]}
              counts={counts.venue}
              available={available.venue}
              onChange={(venue) => onChange({ ...value, venue })}
            />
            <PillFacet
              title="Platform"
              value={value.source}
              options={DISCOVERY_SOURCE_FILTERS}
              counts={counts.source}
              available={available.source}
              onChange={(source) => onChange({ ...value, source })}
            />
            <PillFacet
              title="Starts within"
              value={value.days}
              options={[
                { value: "7", label: "7 days" },
                { value: "30", label: "30 days" },
                { value: "90", label: "90 days" },
              ]}
              counts={counts.days}
              available={available.days}
              onChange={(days) => onChange({ ...value, days })}
            />

            {facets.countries.length > 0 ? (
              <Checklist
                title="Region"
                noun="regions"
                // Codes are a mix of ISO countries and FACEIT server regions;
                // show the names the region pages are titled with.
                entries={facets.countries.map((code) => ({
                  family: null,
                  games: [code],
                }))}
                choices={value.countries.length}
                labelFor={regionLabel}
                counts={counts.countries}
                selected={new Set(value.countries)}
                onChange={(countries) => onChange({ ...value, countries })}
              />
            ) : null}

            {toggles.length > 0 ? (
              <FilterSection title="More">
                <div className="ff-ticket-views ff-filtermenu__pills">
                  {toggles.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      className="ff-ticket-view"
                      aria-pressed={t.on}
                      disabled={!t.on && t.count === 0}
                      onClick={t.flip}
                    >
                      {t.label}
                      <Count n={t.count} />
                    </button>
                  ))}
                </div>
              </FilterSection>
            ) : null}
          </div>
          )}

          <div className="ff-filtermenu__foot">
            <span className="ff-filtermenu__total" aria-live="polite">
              {loading
                ? null
                : `${formatCount(counts.total)} ${counts.total === 1 ? noun[0] : noun[1]}`}
            </span>
            <span className="ff-filtermenu__actions">
              <button
                type="button"
                className="ff-btn ff-btn--outline ff-btn--sm"
                onClick={clearAll}
                disabled={facetCount === 0}
              >
                Clear
              </button>
              <button
                type="button"
                className="ff-btn ff-btn--sm"
                onClick={() => {
                  setOpen(false);
                  toggleRef.current?.focus();
                }}
              >
                Done
              </button>
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function FilterSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="ff-filtersec" aria-labelledby={id}>
      <div className="ff-filtersec__head">
        <h4 className="ff-filtersec__title" id={id}>
          {title}
        </h4>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * A single-choice facet as head-bar pills: "Any" plus each value the view has
 * data for. Pressing the selected value again returns to Any. A value that
 * would empty the list is shown but disabled, so the facet keeps its shape
 * while the member narrows other facets. With nothing but "Any" left, the
 * facet isn't rendered at all.
 */
function PillFacet({
  title,
  value,
  options,
  counts,
  available,
  onChange,
}: {
  title: string;
  value: string;
  options: { value: string; label: string }[];
  counts: Record<string, number>;
  available: Record<string, number>;
  onChange: (v: string) => void;
}) {
  const shown = options.filter(
    (o) => (available[o.value] ?? 0) > 0 || o.value === value,
  );
  if (shown.length === 0) return null;
  return (
    <FilterSection title={title}>
      <div className="ff-ticket-views ff-filtermenu__pills" role="group" aria-label={title}>
        {[{ value: "", label: "Any" }, ...shown].map((o) => {
          const on = value === o.value;
          const n = counts[o.value] ?? 0;
          return (
            <button
              key={o.value || "any"}
              type="button"
              className="ff-ticket-view"
              aria-pressed={on}
              disabled={!on && n === 0}
              onClick={() => onChange(on ? "" : o.value)}
            >
              {o.label}
              <Count n={n} />
            </button>
          );
        })}
      </div>
    </FilterSection>
  );
}

/** Entries shown before "Show all". Selected entries always show. */
const CHECKLIST_LIMIT = 8;

/**
 * A multi-select facet as a bordered checklist (Games, Region). An entry with a
 * `family` is a franchise folded into one expandable row (see `groupGames`).
 * Long lists show the first `CHECKLIST_LIMIT` entries plus anything selected,
 * then "Show all" — in place, so the popover never nests a second scroll area.
 */
function Checklist({
  title,
  noun,
  entries,
  choices,
  labelFor,
  counts,
  selected,
  onChange,
}: {
  title: string;
  noun: string;
  entries: { family: string | null; games: string[] }[];
  /** How many choices the selection makes (a family counts once). */
  choices: number;
  labelFor: (value: string) => string;
  counts: Record<string, number>;
  selected: ReadonlySet<string>;
  onChange: (next: string[]) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible =
    showAll || entries.length <= CHECKLIST_LIMIT
      ? entries
      : entries.filter(
          (e, i) => i < CHECKLIST_LIMIT || e.games.some((g) => selected.has(g)),
        );

  function toggle(value: string) {
    onChange(
      selected.has(value)
        ? [...selected].filter((v) => v !== value)
        : [...selected, value],
    );
  }

  return (
    <FilterSection
      title={title}
      action={
        selected.size > 0 ? (
          <button
            type="button"
            className="ff-filtersec__clear"
            onClick={() => onChange([])}
          >
            Clear {choices}
          </button>
        ) : null
      }
    >
      <ul className="ff-fopts" aria-label={title}>
        {visible.map((entry) =>
          entry.family ? (
            <FamilyOption
              key={`family:${entry.family}`}
              family={entry.family}
              members={entry.games}
              count={counts[gameFamilyKey(entry.family)] ?? 0}
              counts={counts}
              selected={selected}
              onToggle={toggle}
              onChange={onChange}
            />
          ) : (
            <Option
              key={entry.games[0]}
              label={labelFor(entry.games[0])}
              count={counts[entry.games[0]] ?? 0}
              checked={selected.has(entry.games[0])}
              onToggle={() => toggle(entry.games[0])}
            />
          ),
        )}
      </ul>
      {entries.length > CHECKLIST_LIMIT ? (
        <button
          type="button"
          className="ff-link-btn ff-fopts__more"
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? "Show fewer" : `Show all ${entries.length} ${noun}`}
        </button>
      ) : null}
    </FilterSection>
  );
}

function Option({
  label,
  count,
  checked,
  onToggle,
}: {
  label: string;
  count: number;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="ff-fopt" data-empty={count === 0 ? "" : undefined}>
      <label className="ff-fopt__row">
        <input
          type="checkbox"
          checked={checked}
          disabled={!checked && count === 0}
          onChange={onToggle}
        />
        <span className="ff-fopt__name">{label}</span>
        <Count n={count} />
        <span className="ff-fopt__slot" aria-hidden="true" />
      </label>
    </li>
  );
}

/**
 * A franchise row: its checkbox selects or clears every title in it (mixed when
 * only some are chosen), the rest of the row opens the titles beneath. It opens
 * already expanded when the member picked some but not all titles, so their
 * choice is visible on reopening the popover.
 */
function FamilyOption({
  family,
  members,
  count,
  counts,
  selected,
  onToggle,
  onChange,
}: {
  family: string;
  members: string[];
  count: number;
  counts: Record<string, number>;
  selected: ReadonlySet<string>;
  onToggle: (value: string) => void;
  onChange: (next: string[]) => void;
}) {
  const chosen = members.filter((m) => selected.has(m)).length;
  const all = chosen === members.length;
  const some = chosen > 0 && !all;
  const [open, setOpen] = useState(some);
  const listId = useId();
  const checkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (checkRef.current) checkRef.current.indeterminate = some;
  }, [some]);

  function toggleAll() {
    onChange(
      all
        ? [...selected].filter((v) => !members.includes(v))
        : [...new Set([...selected, ...members])],
    );
  }

  return (
    <li
      className="ff-fopt ff-fopt--family"
      data-empty={count === 0 ? "" : undefined}
    >
      <div className="ff-fopt__row">
        <input
          ref={checkRef}
          type="checkbox"
          checked={all}
          aria-checked={some ? "mixed" : all}
          aria-label={`All ${family} games`}
          disabled={chosen === 0 && count === 0}
          onChange={toggleAll}
        />
        <button
          type="button"
          className="ff-fopt__expand"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="ff-fopt__name">
            {family}
            <span className="ff-fopt__sub">
              {chosen > 0 && !all
                ? `${chosen} of ${members.length} games`
                : `${members.length} games`}
            </span>
          </span>
          <Count n={count} />
          <span className="ff-fopt__slot">
            <Chevron open={open} />
          </span>
        </button>
      </div>
      {open ? (
        <ul className="ff-fopts ff-fopts--nested" id={listId} aria-label={family}>
          {members.map((member) => (
            <Option
              key={member}
              label={gameTitleInFamily(family, member)}
              count={counts[member] ?? 0}
              checked={selected.has(member)}
              onToggle={() => onToggle(member)}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

// A fixed locale: view-pill counts render on the server too, and a
// browser-locale separator ("2.329") would mismatch the server's HTML.
const NUMBER = new Intl.NumberFormat("en-US");

export function formatCount(n: number): string {
  return NUMBER.format(n);
}

/** The dim number beside a filter option or view pill. */
export function Count({ n }: { n: number }) {
  return <span className="ff-fcount">{formatCount(n)}</span>;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      width="14"
      height="14"
      style={{
        transform: open ? "rotate(90deg)" : undefined,
        transition: "transform .15s",
      }}
    >
      <path
        d="M6 4l4 4-4 4"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
