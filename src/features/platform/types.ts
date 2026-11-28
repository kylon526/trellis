export interface Project {
  id: string;
  organization_id: string;
  name: string;
  description?: string;
  created_at?: string;
}

export interface Organization {
  id: string;
  name: string;
  description?: string;
  created_at?: string;
}
