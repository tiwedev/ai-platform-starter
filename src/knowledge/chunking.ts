import matter from "gray-matter";

export interface ParsedDocument {
  title: string;
  groups: string[];
  chunks: string[];
}

export function parseDocument(
  text: string,
  path: string,
  size: number,
  overlap: number,
): ParsedDocument {
  const parsed = matter(text);
  const groups: unknown = parsed.data.allowed_groups;
  if (
    !Array.isArray(groups) ||
    groups.length === 0 ||
    groups.some(
      (group) =>
        typeof group !== "string" || !/^[a-z][a-z0-9_-]{0,63}$/.test(group),
    )
  ) {
    throw new Error(
      `${path}: allowed_groups must be a nonempty array of group names`,
    );
  }
  const titleValue: unknown = parsed.data.title;
  if (
    titleValue !== undefined &&
    (typeof titleValue !== "string" || !titleValue.trim())
  ) {
    throw new Error(`${path}: title must be a nonempty string`);
  }
  const title =
    typeof titleValue === "string"
      ? titleValue.trim()
      : (parsed.content.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? path);
  const sections: string[] = [];
  let section: string[] = [];
  let fence: string | undefined;
  for (const line of parsed.content.split("\n")) {
    const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/)?.[1];
    if (
      marker &&
      (!fence || (marker[0] === fence[0] && marker.length >= fence.length))
    ) {
      fence = fence ? undefined : marker;
    } else if (
      !fence &&
      /^#{1,6}\s+/.test(line) &&
      section.some((part) => part.trim())
    ) {
      sections.push(section.join("\n").trim());
      section = [];
    }
    section.push(line);
  }
  if (section.some((part) => part.trim()))
    sections.push(section.join("\n").trim());
  const chunks: string[] = [];
  for (const part of sections) {
    for (let start = 0; start < part.length; start += size - overlap) {
      const chunk = part.slice(start, start + size).trim();
      if (chunk) chunks.push(chunk);
      if (start + size >= part.length) break;
    }
  }
  if (chunks.length === 0) throw new Error(`${path}: document has no content`);
  return { title, groups: [...new Set(groups as string[])], chunks };
}
