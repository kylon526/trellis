import { redirect } from "next/navigation";
import { buildProjectHref } from "@/src/features/platform";

export default async function ProjectPage({ params, searchParams }: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId } = await params;
  const remaining = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(remaining)) {
    if (Array.isArray(value)) value.forEach(item => query.append(key, item));
    else if (value !== undefined) query.set(key, value);
  }
  const href = buildProjectHref(projectId);
  redirect(`${href}${query.size ? `?${query}` : ""}`);
}
