export interface SearchableResource {
  name: string;
  description?: string | null;
  tags?: string[];
}

export function filterResources<T extends SearchableResource>(resources: T[], query: string, tag: string): T[] {
  const search = query.trim().toLowerCase();
  const selectedTag = tag.trim().toLowerCase();
  return resources.filter(resource =>
    (!selectedTag || resource.tags?.includes(selectedTag)) &&
    (!search || [resource.name, resource.description || "", ...(resource.tags || [])].some(value => value.toLowerCase().includes(search)))
  );
}

export function getResourceTags(resources: SearchableResource[]): string[] {
  return [...new Set(resources.flatMap(resource => resource.tags || []))].sort();
}
