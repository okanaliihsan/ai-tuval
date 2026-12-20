// Testler için küçük yardımcılar
export function get(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : k === 'length' ? o.length : o[k]), obj);
}

export function checkFields(obj, check) {
  const fails = [];
  for (const [path, expected] of Object.entries(check || {})) {
    const actual = get(obj, path);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) fails.push(`${path}: beklenen ${JSON.stringify(expected)}, gelen ${JSON.stringify(actual)}`);
  }
  return fails;
}
