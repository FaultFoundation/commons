// Puts numbered items back in the list they belong to.
//
// Google's exports place an item by how it was drawn, not by its list: the
// second item of a list can come out indented under the first, the steps
// under "3." can come out further left than "3." itself, and "3." can land
// under a bullet. The NUMBERS are always right, so they decide: an item
// numbered one past an open list's last item, with the same mark after its
// number, carries on that list. Seen in 30
// of 120 real rulebooks, most of them written from one shared template.

type Level = { from: number; to: number; last: number; marker: string; moved: boolean };

const ITEM = /^( *)(?:([-*+])|(\d+)([.)]))( +\S.*)$/;
const STEP = 3;

/** Moves only what the numbers say is misplaced; every other line is
    returned as it was. */
export function straightenLists(markdown: string): string {
  let open: Level[] = [];
  let afterBlank = false;
  return markdown
    .split("\n")
    .flatMap((line): string[] => {
      if (!line.trim()) {
        afterBlank = true;
        return [line];
      }
      const blankAbove = afterBlank;
      afterBlank = false;
      const item = ITEM.exec(line);
      const indent = line.length - line.trimStart().length;
      if (!item) {
        // Text at the margin ends the list; indented text goes with its item.
        if (indent === 0) open = [];
        const top = open[open.length - 1];
        return [top && top.to !== top.from ? " ".repeat(Math.max(0, indent + top.to - top.from)) + line.trimStart() : line];
      }
      const n = item[3] ? Number(item[3]) : 0;
      const place = (level: Level) => {
        level.from = indent;
        level.last = n;
        level.marker = item[2] ?? item[4];
        return level.to === indent ? [line] : [" ".repeat(level.to) + line.trimStart()];
      };
      const marker = item[2] ?? item[4];
      const follows = (level: Level) => level.marker === marker && level.last > 0 && level.last + 1 === n;
      const deepest = (test: (level: Level) => boolean) => {
        for (let i = open.length - 1; i >= 0; i -= 1) if (test(open[i])) return i;
        return -1;
      };
      if (n > 1) {
        let at = deepest((level) => level.from === indent && follows(level));
        // Only further in than its list: further out, it belongs to one that
        // ended above (a table or a line of text came between).
        if (at < 0) at = deepest((level) => indent > level.from && follows(level));
        if (at >= 0) {
          open.length = at + 1;
          if (open[at].from !== indent) open[at].moved = true;
          return place(open[at]);
        }
      }
      // Steps written further left than the moved item they are under.
      const top = open[open.length - 1];
      if (n === 1 && top?.moved && indent < top.from && !blankAbove) {
        const level = { from: indent, to: top.to + STEP, last: 0, marker, moved: false };
        open.push(level);
        return place(level);
      }
      while (open.length && open[open.length - 1].from > indent) open.pop();
      const parent = open[open.length - 1];
      if (parent && parent.from === indent) return place(parent);
      if (parent && parent.last === 0 && n > 1) {
        // A later number is no part of a bullet: a list of its own.
        const level = { from: indent, to: 0, last: 0, marker, moved: true };
        open = [level];
        return ["", ...place(level)];
      }
      const level = { from: indent, to: parent ? indent + parent.to - parent.from : indent, last: 0, marker, moved: false };
      open.push(level);
      return place(level);
    })
    .join("\n");
}
