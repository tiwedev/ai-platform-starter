export function parseUserGroups(
  header: string | undefined,
): string[] | undefined {
  if (!header) return [];
  const groups = header.split(",").map((group) => group.trim());
  if (
    groups.length > 100 ||
    groups.some((group) => !/^[a-z][a-z0-9_-]{0,63}$/.test(group))
  ) {
    return undefined;
  }
  return [...new Set(groups)];
}
