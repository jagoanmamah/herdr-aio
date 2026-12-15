// Names of agent tabs: "<session topic> · <account>". Pure, so tests/ can run it.
// A tab is ours when it is called "claude · X" / "login · <account>" (how this mod opens them) or still has a
// name we gave it. Anything else was typed by the person and stays.
const PREFIX = /^(?:\[ [!.] \] |[✋⏳]️?(?=\s)|(?!(?:\p{Emoji}️|[#*]⃣))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u;
const clean = (s) => (s ?? "").replace(PREFIX, "").trim();

// rec: {suffix, names} kept for this tab, or undefined. adopt: no records exist yet (first run of this version),
// so "<anything> · <known account>" is taken as ours once.
function suffixOf(name, rec, accounts, adopt) {
  const own = name.match(/^claude · (.+)$/);
  if (own) return own[1].trim();
  if (rec?.names.includes(name)) return rec.suffix;
  const tail = name.match(/^(.+) · ([^·]+)$/);
  return tail && accounts.has(tail[2].trim()) && (adopt || tail[1] === "login") ? tail[2].trim() : null;
}

// -> null (not ours) or {want, rec}: the name the tab should have and what to remember about it
export function planTab({ name, title, program, terminal, rec, accounts, adopt }) {
  const suffix = suffixOf(name, rec, accounts, adopt);
  if (!suffix) return null;
  const topic = clean(title);
  const boring = !topic || /^claude( code)?$/i.test(topic) || topic === program || topic === terminal
    || /^\s*[~/]/.test(title) || topic.includes("@");
  const want = `${boring ? "claude" : topic.slice(0, 60)} · ${suffix}`;
  // a rename shows up a moment later, so the last few names count as ours too
  const same = rec && rec.suffix === suffix && rec.names[0] === want;
  return { want, rec: same ? rec : { suffix, names: [...new Set([want, name, ...(rec?.names ?? [])])].slice(0, 5) } };
}
