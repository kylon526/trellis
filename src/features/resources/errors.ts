import type { ResourceLink } from "./references";

export class ResourceDeletionError extends Error {
  constructor(public status: number, message: string, public consumers: ResourceLink[] = []) {
    super(message);
    this.name = "ResourceDeletionError";
  }
}
