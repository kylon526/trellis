# Infrastructure Layer

Owns transport and persistence details such as Supabase clients, MCP transport, checkpointing, and file export plumbing.

Infrastructure should not import business logic from features.
