// failure-cause: redact paths, URLs, emails and secrets from text that may leave the machine (used by jev-request). Pure: no IO, no Jev.
export function redact(s) {
  return String(s)
    .replace(/\w+:\/\/\S+/g, '<url>')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
    .replace(/[A-Za-z]:\\(?:[\w.-]+(?: [\w.-]+)*\\)*[\w.-]*/g, '<path>') // drive path, segments may contain spaces
    .replace(/[A-Za-z]:\/\S*/g, '<path>')
    .replace(/\\\\\S+/g, '<path>')
    .replace(/~\/\S*/g, '<path>')
    .replace(/(^|[\s("'`=])\/[\w.-]+(?:\/[\w.-]*)*/g, '$1<path>')
    .replace(/[\w.-]+(?:\/[\w.-]+)+/g, '<path>')
    .replace(/[\w.-]+(?:\\[\w.-]+(?: [\w.-]+)*(?=\\))*\\[\w.-]+/g, '<path>') // relative backslash path
    .replace(/(?<![A-Za-z])(authorization|token|key)\b(?:\s*[:=]\s*|\s+(?=\S*\d))(?:bearer\s+)?\S+/gi, '$1 <redacted>')
    .replace(/(?<![A-Za-z])(password|passwd|secret|bearer)\b(?:\s*[:=]\s*|\s+)\S+/gi, '$1 <redacted>')
    .replace(/\b[0-9a-f]{8,}\b/gi, '<hex>')
    .replace(/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20,}\b/g, '<token>')
    .replace(/\d{4,}/g, '<n>')
    .replace(/\s+/g, ' ').trim();
}
