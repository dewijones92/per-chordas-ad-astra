const MIN_TITLE = 10;
const MIN_DESCRIPTION = 40;

const title = (process.env['PR_TITLE'] ?? '').trim();
const body = process.env['PR_BODY'] ?? '';

const described = body
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^(```|~~~)[\s\S]*?^\1/gm, '')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#') && !/^[-*]\s*(\[[ xX]\].*)?$/.test(line))
  .join(' ');

const failures = [];
if (title.length < MIN_TITLE)
  failures.push(`the title "${title}" is under ${String(MIN_TITLE)} characters; say what changes`);
if (described.length < MIN_DESCRIPTION)
  failures.push(
    `the description has ${String(described.length)} characters of its own (headings, comments and checklist lines do not count); write at least ${String(MIN_DESCRIPTION)} on what changed and why`,
  );

console.info('dewidebug pr-quality', {
  titleLength: title.length,
  describedLength: described.length,
  failures: failures.length,
});
if (failures.length > 0) {
  for (const f of failures) console.error(`::error::${f}`);
  process.exit(1);
}
console.info(
  `pr-quality: ok (title ${String(title.length)}, description ${String(described.length)} characters)`,
);
