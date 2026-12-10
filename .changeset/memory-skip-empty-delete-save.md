---
"@modelcontextprotocol/server-memory": patch
---

`delete_observations` and `delete_relations` no longer write the memory file when nothing they were asked to delete is stored: a zero-match call creates no `memory.jsonl` and does not replace an existing one (#5865).
