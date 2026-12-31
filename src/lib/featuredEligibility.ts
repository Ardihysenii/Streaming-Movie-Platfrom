export function canFeature({ id, title }: { id: number | string; title: string }) {
  const name = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return String(id) !== "337372" && !/^esref[ -]+(?:tek|ruya)\b/.test(name.trim());
}
